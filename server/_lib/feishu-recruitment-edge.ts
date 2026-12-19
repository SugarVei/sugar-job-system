import { verifyCatalogSignature } from './feishu-signature';

const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
const kinds = ['campus', 'internship', 'directory'];
const pageSize = 500;
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const count = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 2_147_483_647;

type Database = (path: string, init?: RequestInit) => Promise<Response>;

async function workbookBaseline({ kind, offset }: Record<string, unknown>, db: Database) {
  if (typeof kind !== 'string' || !kinds.includes(kind) || typeof offset !== 'number' ||
      !Number.isSafeInteger(offset) || offset < 0 || offset % pageSize !== 0) {
    return reply({ error: 'INVALID_WORKBOOK_PAGE' }, 400);
  }
  // A failed API attempt can leave a valid workbook with status "error".
  const health = await db('feishu_recruitment_status?kind=eq.' + kind +
    '&select=revision,status,last_success_at,source_export_date,source_export_sha256');
  if (!health.ok) return reply({ error: 'WORKBOOK_STATUS_UNAVAILABLE' }, 503);
  const statuses = await health.json();
  if (!Array.isArray(statuses) || statuses.length !== 1 || !object(statuses[0]) ||
      !Number.isSafeInteger(statuses[0].revision) || typeof statuses[0].status !== 'string') {
    return reply({ error: 'WORKBOOK_STATUS_MISSING' }, 409);
  }
  const state = statuses[0];
  if (state.last_success_at !== null) return reply({ error: 'OFFICIAL_FEED_PRESENT' }, 409);

  const page = await db('feishu_recruitment_records?kind=eq.' + kind +
    '&archived=eq.false&select=id,kind,fields&order=id.asc&limit=' + pageSize + '&offset=' + offset,
  { headers: { prefer: 'count=exact' } });
  if (!page.ok) return reply({ error: 'WORKBOOK_PAGE_UNAVAILABLE' }, page.status === 416 ? 409 : 503);
  const rows = await page.json();
  const range = /^(\d+)-(\d+)\/(\d+)$/u.exec(page.headers.get('content-range') ?? '');
  const total = Number(range?.[3]);
  if (!range || !count(total) || offset >= total || Number(range[1]) !== offset ||
      !Array.isArray(rows) || rows.length !== Math.min(pageSize, total - offset) ||
      Number(range[2]) !== offset + rows.length - 1 ||
      rows.some(row => !object(row) || row.kind !== kind || typeof row.id !== 'string' ||
        !row.id.startsWith('archive:') || !object(row.fields)) ||
      new Set(rows.map(row => row.id)).size !== rows.length) {
    return reply({ error: 'INCOMPLETE_WORKBOOK_PAGE' }, 409);
  }
  return reply({ rows, total, revision: state.revision, status: state.status,
    sourceExportDate: state.source_export_date, workbookSha256: state.source_export_sha256 });
}

async function workbookCommit({ exportedOn, workbookSha256, manifest }: Record<string, unknown>, db: Database) {
  const invalid = () => reply({ error: 'INVALID_WORKBOOK_MANIFEST' }, 400);
  if (typeof exportedOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(exportedOn) ||
      !Number.isFinite(Date.parse(exportedOn)) || new Date(exportedOn).toISOString().slice(0, 10) !== exportedOn ||
      typeof workbookSha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(workbookSha256) ||
      !object(manifest) || Object.keys(manifest).length !== kinds.length) return invalid();
  const runs = new Set<string>();
  for (const kind of kinds) {
    const spec = manifest[kind];
    if (!object(spec) || typeof spec.run !== 'string' ||
        !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/iu.test(spec.run) ||
        !count(spec.expected) || !count(spec.beforeCount) || spec.expected < spec.beforeCount ||
        typeof spec.beforeRevision !== 'number' || !Number.isSafeInteger(spec.beforeRevision) || spec.beforeRevision < 0 ||
        !Array.isArray(spec.missingIds) || spec.missingIds.length !== 0 ||
        ('historical' in spec && spec.historical !== true)) return invalid();
    runs.add(spec.run.toLowerCase());
  }
  if (runs.size !== kinds.length) return invalid();

  // The RPC locks all three kinds, checks historical run IDs, revisions and
  // exact missing IDs, then commits all sheets together. Never allow removals here.
  const response = await db('rpc/feishu_apply_workbook', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ exported_on: exportedOn, workbook_sha: workbookSha256, manifest }),
  });
  const result = await response.json();
  if (!response.ok) {
    const message = result?.message;
    return reply({ error: typeof message === 'string' && /^[A-Z_]{3,80}$/u.test(message) ? message : 'WORKBOOK_COMMIT_FAILED' },
      response.status >= 500 ? 503 : 409);
  }
  return reply(result);
}

export async function handleRecruitmentWrite(request: Request, url: string, serviceKey: string,
  fetcher: typeof fetch = fetch, publicKey?: string) {
  if (request.method !== 'POST') return reply({ error: 'METHOD' }, 405);
  if (Number(request.headers.get('content-length')) > 1_600_000) return reply({ error: 'PAYLOAD_TOO_LARGE' }, 413);
  const body = await request.text();
  if (new TextEncoder().encode(body).length > 1_600_000) return reply({ error: 'PAYLOAD_TOO_LARGE' }, 413);
  if (!(await verifyCatalogSignature(request, body, publicKey))) return reply({ error: 'SIGNATURE_REQUIRED' }, 401);
  let payload;
  try { payload = JSON.parse(body); } catch { return reply({ error: 'INVALID_JSON' }, 400); }
  if (payload?.action === 'workbook_baseline' || payload?.action === 'workbook_commit') {
    const database: Database = (path, init) => fetcher(url + '/rest/v1/' + path, {
      ...init, headers: { ...init?.headers, apikey: serviceKey, authorization: 'Bearer ' + serviceKey },
      signal: AbortSignal.timeout(55_000),
    });
    try {
      return await (payload.action === 'workbook_baseline' ? workbookBaseline(payload, database) : workbookCommit(payload, database));
    } catch {
      return reply({ error: 'WORKBOOK_DATABASE_UNAVAILABLE' }, 503);
    }
  }
  const db = await fetcher(url + '/rest/v1/rpc/feishu_recruitment_write', {
    method: 'POST', headers: { apikey: serviceKey, authorization: 'Bearer ' + serviceKey, 'content-type': 'application/json' },
    body: JSON.stringify({ p: payload }), signal: AbortSignal.timeout(55_000),
  });
  const result = await db.json();
  if (!db.ok) return reply({ error: /^[A-Z_]{3,80}$/u.test(result.message) ? result.message : 'PUBLISH_REJECTED' }, 409);
  return reply(result);
}
