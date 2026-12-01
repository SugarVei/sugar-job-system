import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';

const [mode, workbookPath, preparedPath] = process.argv.slice(2);
if (!['preview', 'apply', 'verify'].includes(mode) || !workbookPath || !preparedPath) {
  throw new Error('Usage: node apply-reviewed-workbook.mjs preview|apply|verify workbook.xlsx prepared-directory');
}
const kinds = ['campus', 'internship', 'directory'];
const prepared = resolve(preparedPath);
const report = JSON.parse(await readFile(join(prepared,'report.json'),'utf8'));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
if (digest(await readFile(workbookPath)) !== report.workbookSha256 || !/^\d{4}-\d{2}-\d{2}$/.test(report.exportDate)) {
  throw new Error('Workbook differs from the reviewed preparation');
}
const rowsByKind = {};
for (const kind of kinds) {
  const bytes = await readFile(join(prepared,kind+'.json'));
  const spec = report.byKind[kind];
  if (digest(bytes) !== spec.fileSha256) throw new Error('Prepared worksheet hash mismatch: '+kind);
  const rows = JSON.parse(bytes.toString('utf8'));
  if (rows.length !== spec.count || rows.length === 0 || new Set(rows.map(r=>r.id)).size !== rows.length ||
      rows.some(r=>r.kind!==kind || r.fields.sourceExportDate!==report.exportDate)) throw new Error('Invalid worksheet: '+kind);
  rowsByKind[kind]=rows;
}
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession:false, autoRefreshToken:false }
});
async function data(request) {
  const response = await request;
  if (response.error) throw new Error(response.error.code+' '+response.error.message);
  return response.data;
}
async function readStatuses() {
  const rows=await data(db.from('feishu_recruitment_status').select('kind,revision,last_success_at,source_export_date,source_export_sha256'));
  return Object.fromEntries(rows.map(s=>[s.kind,s]));
}
const canonical = fields => JSON.stringify(Object.entries(fields).sort(([a],[b])=>a<b?-1:a>b?1:0));
async function readActive(kind) {
  const rows=[];
  for (let from=0;;from+=500) {
    const part=await data(db.from('feishu_recruitment_records').select('id,fields').eq('kind',kind)
      .eq('archived',false).order('id').range(from,from+499));
    rows.push(...part);
    if (part.length<500) return rows;
  }
}
async function verify() {
  const status=await readStatuses(), counts={};
  for (const kind of kinds) {
    const stored=await readActive(kind), source=rowsByKind[kind];
    const byId=new Map(source.map(row=>[row.id,canonical(row.fields)]));
    if (stored.length!==byId.size || stored.some(row=>canonical(row.fields)!==byId.get(row.id)) ||
       status[kind].source_export_date!==report.exportDate || status[kind].source_export_sha256!==report.workbookSha256) {
      throw new Error('Published contents differ: '+kind);
    }
    counts[kind]={count:stored.length,revision:status[kind].revision,sourceExportDate:status[kind].source_export_date};
  }
  return counts;
}
async function run() {
  const status=await readStatuses();
  if (mode==='verify' || kinds.every(k=>status[k]?.source_export_sha256===report.workbookSha256)) {
    return {verified:await verify()};
  }
  const manifest={};
  for (const kind of kinds) {
    const baseline=await readActive(kind), spec=report.byKind[kind];
    const incoming=new Set(rowsByKind[kind].map(row=>row.id));
    const missing=baseline.filter(row=>!incoming.has(row.id)).map(r=>r.id).sort();
    if (!status[kind] || status[kind].last_success_at || status[kind].source_export_date>report.exportDate ||
        baseline.some(row=>!row.id.startsWith('archive:')) || baseline.length!==spec.previous ||
        JSON.stringify(missing)!==JSON.stringify([...spec.missingIds].sort())) {
      throw new Error('Published baseline differs from the reviewed difference: '+kind);
    }
    manifest[kind]={run:randomUUID(),expected:spec.count,beforeRevision:status[kind].revision,beforeCount:baseline.length,missingIds:missing};
  }
  const summary=Object.fromEntries(kinds.map(kind=>[kind,{
    previous:manifest[kind].beforeCount, incoming:manifest[kind].expected, archive:manifest[kind].missingIds.length
  }]));
  if (mode==='preview') return summary;
  const started=[];
  const step=async(kind,action,extra={})=>data(db.rpc('feishu_recruitment_write',{p:{kind,action,run:manifest[kind].run,...extra}}));
  try {
    for (const kind of kinds) {
      await step(kind,'begin',{historical:true}); started.push(kind);
      for(let i=0;i<rowsByKind[kind].length;i+=250) {
        await step(kind,'stage',{rows:rowsByKind[kind].slice(i,i+250)});
      }
      console.log(kind+' staged: '+rowsByKind[kind].length);
    }
    const committed=await data(db.rpc('feishu_apply_workbook',{exported_on:report.exportDate,workbook_sha:report.workbookSha256,manifest}));
    if (!kinds.every(k=>committed[k]?.status==='success')) throw new Error('Workbook commit did not return all three receipts');
    await writeFile(join(dirname(prepared),'publish-receipt.json'),JSON.stringify(committed,null,2)+'\n',{mode:0o600});
  } catch (error) {
    // The existing writer preserves successful runs if a response was lost after commit.
    for (const kind of started) await step(kind,'error',{error:'WORKBOOK_IMPORT_FAILED'}).catch(()=>{});
    throw error;
  }
  return {verified:await verify()};
}
console.log(JSON.stringify(await run(),null,2));
