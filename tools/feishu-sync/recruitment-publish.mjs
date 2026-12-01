import { createPrivateKey, randomUUID, sign } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const kinds = ['campus', 'internship', 'directory'];
export const endpoint = 'https://evnnkfclhxmjprttcmal.supabase.co/functions/v1/feishu-recruitment-sync';

export async function publisher() {
  const state = process.env.FEISHU_SYNC_STATE_DIR || join(homedir(), '.sugar-job-system', 'feishu-sync');
  const key = createPrivateKey(process.env.FEISHU_SYNC_SIGNING_KEY || await readFile(join(state, 'sync-signing-private.pem'), 'utf8'));
  return async (payload) => {
    const body = JSON.stringify(payload);
    for (let attempt = 0; attempt < 3; attempt++) {
      const ts = String(Date.now());
      const signature = sign(null, Buffer.from(ts + '\n' + body), key).toString('base64url');
      let response;
      try {
        response = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json',
          'x-catalog-timestamp': ts, 'x-catalog-signature': signature }, body, signal: AbortSignal.timeout(80_000) });
      } catch { if (attempt === 2) throw new Error('PUBLISH_NETWORK'); }
      if (response?.ok) return response.json();
      if (response && response.status < 500 && response.status !== 429) {
        const error = await response.json().catch(() => ({})); throw new Error(error.error || 'PUBLISH_REJECTED');
      }
      if (attempt < 2) await new Promise(resolveDelay => setTimeout(resolveDelay, 1000 * 2 ** attempt));
    }
    throw new Error('PUBLISH_UNAVAILABLE');
  };
}

export async function publishKind({kind, historical = false, read, send, confirmDeleted = async () => []}) {
  const run = randomUUID(); const call = (action, extra) => send({action, kind, run, ...extra});
  await call('begin', {historical});
  try {
    const rows = await read();
    if (!rows.length || rows.some(r => r.kind !== kind) || new Set(rows.map(r => r.id)).size !== rows.length) throw new Error('INVALID_OR_EMPTY_FEED');
    for (let i = 0; i < rows.length; i += 250) await call('stage', {rows:rows.slice(i, i + 250)});
    const missing = historical ? [] : (await call('missing')).ids;
    const confirmedDeleted = missing.length ? await confirmDeleted(missing) : [];
    const result = await call('finish', {expected: rows.length, confirmedDeleted});
    if (result.status !== 'success') throw new Error('PUBLISH_INCOMPLETE');
    return {kind,count:rows.length,added:result.added,modified:result.modified,archived:result.archived,startedAt:result.started_at,finishedAt:result.finished_at};
  } catch (error) {
    await call('error', {error: /^[A-Z_0-9]{1,80}$/u.test(error.message) ? error.message : 'SYNC_FAILED'});
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  // Private, reviewed workbook archives can only be published explicitly from an administrator's machine.
  if (process.argv[2] !== 'historical' || !process.argv[3]) throw new Error('SUPPLY_HISTORICAL_DIRECTORY');
  const send = await publisher();
  for (const kind of kinds) {
    const read = async () => JSON.parse(await readFile(join(process.argv[3], kind + '.json'), 'utf8'));
    console.log(JSON.stringify(await publishKind({kind, historical:true, read, send})));
  }
}
