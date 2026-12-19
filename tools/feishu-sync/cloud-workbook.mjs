import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kinds, publisher } from './recruitment-publish.mjs';
import { tables } from './recruitment-api.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const canonical = row => JSON.stringify(Object.entries(row.fields).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0));
const summary = async value => {
  console.log(JSON.stringify(value));
  if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY,
    '\n' + JSON.stringify(value) + '\n', {flag:'a'});
};

export async function baseline(send, kind) {
  const rows = [], seen = new Set();
  let meta;
  do {
    const page = await send({action:'workbook_baseline', kind, offset:rows.length});
    const {total, revision, sourceExportDate, workbookSha256, status} = page;
    if (!Number.isSafeInteger(total) || total < 1 || total > 200000 || !Number.isSafeInteger(revision)
        || (meta && (total !== meta.total || revision !== meta.revision || workbookSha256 !== meta.workbookSha256))
        || !Array.isArray(page.rows) || page.rows.length !== Math.min(500, total - rows.length)) {
      throw new Error('INCOMPLETE_OR_CHANGED_BASELINE');
    }
    meta = {total, revision, sourceExportDate, workbookSha256, status};
    for (const row of page.rows) {
      if (row.kind !== kind || !row.id?.startsWith('archive:') || !row.fields?.company || seen.has(row.id)) {
        throw new Error('INVALID_BASELINE');
      }
      seen.add(row.id);
      rows.push(row);
    }
  } while (rows.length < meta.total);
  return {...meta, rows};
}

function prepare(file, dir, date) {
  const script = fileURLToPath(new URL('./recruitment_workbook.py', import.meta.url));
  // Do not pass the signing key or the source login to the spreadsheet parser.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(PATH|HOME|TMP|TEMP|TMPDIR|LANG|SYSTEMROOT|USERPROFILE|LD_LIBRARY_PATH)$/iu.test(key)));
  const args = ['-B', '-X', 'utf8', script, file, dir, join(dir,'prepared'), '--export-date', date, '--automatic'];
  for (const kind of kinds) args.push('--' + kind + '-table', tables[kind].id);
  try {
    execFileSync('python', args, {env, stdio:['ignore','pipe','pipe']});
  } catch (error) {
    // The workbook and its raw values are private, even in public Actions logs.
    const reason = error.stderr?.toString().match(/(?:campus|internship|directory): (?:review required, ambiguous=\d+ missing=\d+|unexpected (?:loss of populated fields|volume of additions or changes), review required)/u);
    throw new Error(reason?.[0] || 'WORKBOOK_VALIDATION_FAILED');
  }
}

export async function synchronizeWorkbook({send, stateDir, mode}) {
  if (!['preview','apply'].includes(mode) || !stateDir) throw new Error('INVALID_WORKBOOK_MODE');
  const downloaded = JSON.parse(await readFile(join(stateDir,'output','last-success.json'),'utf8'));
  const file = downloaded.file;
  const hash = digest(await readFile(file));
  const stamp = Date.parse(downloaded.checkedAt);
  if (hash !== downloaded.sha256 || !Number.isFinite(stamp) || Math.abs(Date.now() - stamp) > 3600000) {
    throw new Error('STALE_OR_CHANGED_WORKBOOK');
  }
  const date = new Date(stamp + 8 * 3600000).toISOString().slice(0,10);
  const dir = await mkdtemp(join(stateDir,'workbook-'));
  const started = [], manifest = {}, before = {}, data = {};
  try {
    for (const kind of kinds) {
      const current = before[kind] = await baseline(send, kind);
      if (current.sourceExportDate && current.sourceExportDate > date) throw new Error('EXPORT_PREDATES_BASELINE');
      await writeFile(join(dir,kind+'.json'), JSON.stringify(current.rows), {mode:0o600});
    }
    prepare(file, dir, date);
    const report = JSON.parse(await readFile(join(dir,'prepared','report.json'),'utf8'));
    if (report.workbookSha256 !== hash || report.exportDate !== date) throw new Error('WORKBOOK_MISMATCH');
    for (const kind of kinds) {
      const current = before[kind], spec = report.byKind[kind];
      const buf = await readFile(join(dir,'prepared',kind+'.json'));
      const rows = data[kind] = JSON.parse(buf);
      const ids = new Set(rows.map(r => r.id));
      if (digest(buf) !== spec.fileSha256 || rows.length !== spec.count || spec.previous !== current.total ||
          ids.size !== rows.length || spec.missing || spec.ambiguous || current.rows.some(r => !ids.has(r.id)) ||
          rows.some(r => r.kind !== kind || r.fields.sourceExportDate !== date)) throw new Error('UNSAFE_WORKBOOK_DIFF');
      manifest[kind] = {run:randomUUID(), expected:rows.length, beforeCount:current.total,
        beforeRevision:current.revision, missingIds:[]};
      await summary({mode,kind,previous:spec.previous,count:spec.count,added:spec.added,changed:spec.changed,missing:0});
    }
    if (mode === 'preview') return;
    if (kinds.every(k => before[k].status === 'success' && before[k].sourceExportDate === date &&
        !report.byKind[k].added && !report.byKind[k].changed)) {
      await summary({unchanged:true,exportedOn:date});
      return;
    }
    for (const kind of kinds) {
      const run = manifest[kind].run;
      started.push({kind,run});
      await send({kind,run,action:'begin',historical:true});
      for (let i=0; i<data[kind].length; i+=250) {
        await send({kind,run,action:'stage',rows:data[kind].slice(i,i+250)});
      }
    }
    const receipts = await send({action:'workbook_commit',exportedOn:date,workbookSha256:hash,manifest});
    if (!kinds.every(k => receipts[k]?.status === 'success' && receipts[k]?.id === manifest[k].run &&
        receipts[k].archived === 0)) throw new Error('INCOMPLETE_COMMIT_RECEIPT');
    started.length = 0;
    for (const kind of kinds) {
      const stored = await baseline(send,kind);
      const expected = new Map(data[kind].map(row => [row.id,canonical(row)]));
      if (stored.status !== 'success' || stored.sourceExportDate !== date || stored.workbookSha256 !== hash ||
          stored.total !== expected.size || stored.rows.some(row => canonical(row) !== expected.get(row.id))) {
        throw new Error('WORKBOOK_VERIFICATION_FAILED');
      }
      await summary({kind,verified:stored.total,revision:stored.revision,exportedOn:date});
    }
  } catch (error) {
    for (const item of started) {
      await send({...item,action:'error',error:'WORKBOOK_IMPORT_FAILED'}).catch(()=>{});
    }
    throw error;
  } finally {
    await rm(dir,{recursive:true,force:true});
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await synchronizeWorkbook({send:await publisher(),stateDir:process.env.FEISHU_SYNC_STATE_DIR,mode:process.argv[2]});
}
