import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { handleRecruitmentWrite } from '../../server/_lib/feishu-recruitment-edge.ts';

const keys = generateKeyPairSync('ed25519');
const key = keys.publicKey.export({ format: 'jwk' }).x;
const url = 'https://db.invalid';
const kinds = ['campus', 'internship', 'directory'];
const baseline = { action: 'workbook_baseline', kind: 'campus', offset: 0 };
const health = {
  status: 'error', revision: 2, last_success_at: null,
  source_export_date: '2026-12-01', source_export_sha256: 'b'.repeat(64),
};
const commit = {
  action: 'workbook_commit', exportedOn: '2026-12-12', workbookSha256: 'c'.repeat(64),
  manifest: Object.fromEntries(kinds.map(kind => [kind, {
    run: randomUUID(), expected: 501, beforeCount: 500, beforeRevision: 2, missingIds: [],
  }])),
};

function signed(payload, age = 0) {
  const body = JSON.stringify(payload);
  const timestamp = String(Date.now() - age);
  const signature = sign(null, Buffer.from(timestamp + '\n' + body), keys.privateKey).toString('base64url');
  return new Request(url, { method: 'POST', body, headers: {
    'x-catalog-timestamp': timestamp, 'x-catalog-signature': signature,
  } });
}
function send(request, fetcher) {
  return handleRecruitmentWrite(request, url, 'fake-service-key', fetcher, key);
}
const row = (n, kind = 'campus') => ({ id: 'archive:20261201:' + kind + ':' + n, kind, fields: { company: '示例公司' } });
const page = (rows, range) => Response.json(rows, { status: 206, headers: { 'content-range': range } });

test('both actions require a fresh valid signature before any database access', async () => {
  let calls = 0;
  const db = async () => { calls++; return Response.json([]); };
  for (const payload of [baseline, commit]) {
    const unsigned = new Request(url, { method: 'POST', body: JSON.stringify(payload) });
    const altered = new Request(url, { method: 'POST', headers: signed(payload).headers, body: JSON.stringify({ ...payload, offset: 500 }) });
    for (const request of [unsigned, signed(payload, 125000), altered]) {
      assert.equal((await send(request, db)).status, 401);
    }
  }
  assert.equal(calls, 0);
});

test('reads all 500-row pages of the requested active archive with exact totals and provenance', async () => {
  for (const kind of kinds) {
    const records = Array.from({ length: 501 }, (_, i) => row(String(i).padStart(3, '0'), kind));
    for (const offset of [0, 500]) {
      const rows = records.slice(offset, offset + 500);
      const response = await send(signed({ ...baseline, kind, offset }), async (path, init) => {
        const { pathname, searchParams } = new URL(path);
        assert.equal(init.method || 'GET', 'GET');
        assert.equal(searchParams.get('kind'), 'eq.' + kind);
        assert.equal(init.headers.authorization, 'Bearer fake-service-key');
        if (pathname.endsWith('/feishu_recruitment_status')) return Response.json([health]);
        assert.equal(pathname, '/rest/v1/feishu_recruitment_records');
        assert.deepEqual(Object.fromEntries(searchParams), {
          kind: 'eq.' + kind, archived: 'eq.false', select: 'id,kind,fields', order: 'id.asc', limit: '500', offset: String(offset),
        });
        assert.equal(init.headers.prefer, 'count=exact');
        return page(rows, offset + '-' + (offset + rows.length - 1) + '/501');
      });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.deepEqual(await response.json(), {
        rows, total: 501, revision: 2, status: 'error', sourceExportDate: health.source_export_date, workbookSha256: health.source_export_sha256,
      });
    }
  }
});

test('blocks unrelated tables, invalid offsets, live feeds and partial or inconsistent pages', async () => {
  let reads = 0;
  const live = async () => { reads++; return Response.json([{ ...health, last_success_at: '2026-12-11T00:00:00Z' }]); };
  for (const patch of [{ kind: 'other' }, { kind: 'campus&select=*' }, { offset: -500 }, { offset: '500' }, { offset: 1 }]) {
    assert.equal((await send(signed({ ...baseline, ...patch }), live)).status, 400);
  }
  assert.equal(reads, 0);
  assert.equal((await send(signed(baseline), live)).status, 409);
  assert.equal(reads, 1);
  for (const invalid of [
    page([row(0)], '0-0/2'), page([row(0)], '1-1/2'), page([row(0)], '0-0/*'),
    page([row(0), row(0)], '0-1/2'), page([row(0, 'directory')], '0-0/1'),
    page([{ ...row(0), id: 'feishu:tblX:recY' }], '0-0/1'),
  ]) {
    const response = await send(signed(baseline), async path => path.includes('_status?') ? Response.json([health]) : invalid);
    assert.equal(response.status, 409);
  }
});

test('only complete non-shrinking three-sheet manifests with zero removals reach the RPC', async () => {
  let calls = 0;
  const db = async () => { calls++; return Response.json({}); };
  const { manifest } = commit;
  for (const patch of [
    { exportedOn: '2026-02-29' }, { workbookSha256: 'missing' },
    { manifest: { ...manifest, extra: {} } }, { manifest: { campus: manifest.campus } },
    ...[{ expected: 499 }, { beforeCount: 0 }, { beforeRevision: null }, { run: manifest.directory.run },
      { missingIds: ['archive:20261201:campus:1'] }, { historical: false }, { missingIds: null }]
      .map(values => ({ manifest: { ...manifest, campus: { ...manifest.campus, ...values } } })),
  ]) assert.equal((await send(signed({ ...commit, ...patch }), db)).status, 400);
  assert.equal(calls, 0);
});

test('one atomic RPC per attempt reuses run IDs on retries and returns the unmodified receipts', async () => {
  const receipts = Object.fromEntries(kinds.map(kind => [kind, { id: commit.manifest[kind].run, status: 'success', archived: 0 }]));
  const calls = [];
  const db = async (path, init) => {
    assert.equal(path, url + '/rest/v1/rpc/feishu_apply_workbook');
    assert.equal(init.method, 'POST');
    calls.push(JSON.parse(init.body));
    return Response.json(receipts);
  };
  for (let i = 0; i < 2; i++) assert.deepEqual(await (await send(signed(commit), db)).json(), receipts);
  const params = { exported_on: commit.exportedOn, workbook_sha: commit.workbookSha256, manifest: commit.manifest };
  assert.deepEqual(calls, [params, params]);
});

test('database rejections preserve actionable codes without leaking internal details', async () => {
  for (const message of ['WORKBOOK_BASE_CHANGED', 'INVALID_WORKBOOK_RUN', 'WORKBOOK_ARCHIVE_DIFF_CHANGED', 'OFFICIAL_FEED_PRESENT']) {
    const response = await send(signed(commit), async () => Response.json({ message, details: 'private data' }, { status: 400 }));
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: message });
  }
  for (const payload of [baseline, commit]) {
    const response = await send(signed(payload), async () => { throw new Error('private data'); });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'WORKBOOK_DATABASE_UNAVAILABLE' });
  }
});

test('existing stage operations keep the original writer and payload', async () => {
  const payload = { action: 'stage', kind: 'campus', run: randomUUID(), rows: [row(1)] };
  const response = await send(signed(payload), async (path, init) => {
    assert.equal(path, url + '/rest/v1/rpc/feishu_recruitment_write');
    assert.deepEqual(JSON.parse(init.body), { p: payload });
    return Response.json({ ok: true });
  });
  assert.deepEqual(await response.json(), { ok: true });
});

test('signed three-sheet import rolls back every sheet on a final-sheet conflict or missing row, then commits once', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
  for (const migration of ['20261201031242_feishu_recruitment_records', '20261201054317_feishu_reviewed_workbook']) {
    await db.exec(await readFile(new URL('../../supabase/migrations/' + migration + '.sql', import.meta.url), 'utf8'));
  }
  await db.exec('set role service_role');
  const query = async (sql, params = []) => (await db.query(sql, params)).rows;
  const record = (kind, n, date) => ({
    id: 'archive:20241201:' + kind + ':' + n, kind, fields: { company: '模拟单位' + n, sourceExportDate: date },
  });
  for (const kind of kinds) {
    const old = record(kind, 1, '2024-12-01');
    await query('insert into feishu_recruitment_records(id,kind,fields) values ($1,$2,$3::jsonb)',
      [old.id, kind, JSON.stringify(old.fields)]);
    await query(`insert into feishu_recruitment_status(kind,status,checked_at,revision,source_export_date,source_export_sha256)
      values ($1,'error',now(),2,'2024-12-01',repeat('a',64))`, [kind]);
  }

  // Only the HTTP transport is simulated. Both RPCs and the rollback use the real migrations.
  const local = async (path, init) => {
    const { pathname, searchParams } = new URL(path);
    const kind = searchParams.get('kind')?.slice(3);
    if (pathname.endsWith('/feishu_recruitment_status')) {
      return Response.json(await query(`select status,revision,last_success_at,source_export_date::text,source_export_sha256
        from feishu_recruitment_status where kind=$1`, [kind]));
    }
    if (pathname.endsWith('/feishu_recruitment_records')) {
      const rows = await query('select id,kind,fields from feishu_recruitment_records where kind=$1 and not archived order by id', [kind]);
      return page(rows, '0-' + (rows.length - 1) + '/' + rows.length);
    }
    const args = JSON.parse(init.body);
    try {
      if (pathname.endsWith('/rpc/feishu_recruitment_write')) {
        return Response.json((await query('select feishu_recruitment_write($1::jsonb) as result', [JSON.stringify(args.p)]))[0].result);
      }
      assert.equal(pathname, '/rest/v1/rpc/feishu_apply_workbook');
      return Response.json((await query('select feishu_apply_workbook($1::date,$2,$3::jsonb) as result',
        [args.exported_on, args.workbook_sha, JSON.stringify(args.manifest)]))[0].result);
    } catch (error) {
      if (error.code !== 'P0001') throw error;
      return Response.json({ message: error.message }, { status: 400 });
    }
  };
  const call = async (payload, expectedStatus = 200) => {
    const response = await send(signed(payload), local);
    const result = await response.json();
    assert.equal(response.status, expectedStatus, JSON.stringify(result));
    return result;
  };
  const snapshot = () => query(`select
    (select jsonb_agg(r order by id) from feishu_recruitment_records r) as records,
    (select jsonb_agg(s order by kind) from feishu_recruitment_status s) as statuses,
    (select jsonb_agg(u order by kind) from feishu_recruitment_runs u) as runs,
    (select jsonb_agg(p order by id) from feishu_recruitment_stage p) as staged`);
  const workbook = { ...commit, exportedOn: '2024-12-12', manifest: {} };
  for (const kind of kinds) {
    const previous = await call({ ...baseline, kind });
    const run = randomUUID();
    workbook.manifest[kind] = { run, expected: 2, beforeRevision: previous.revision, beforeCount: previous.total, missingIds: [] };
    await call({ action: 'begin', historical: true, kind, run });
    // The RPC processes internship last. Deliberately omit its old row to test cross-sheet rollback.
    const rows = (kind === 'internship' ? [2] : [1, 2]).map(n => record(kind, n, workbook.exportedOn));
    await call({ action: 'stage', kind, run, rows });
    assert.deepEqual(await call({ ...baseline, kind }), previous);
  }
  const staged = await snapshot();
  for (const [patch, error] of [
    [{ beforeRevision: 1 }, 'WORKBOOK_BASE_CHANGED'],
    [{}, 'INCOMPLETE_WORKBOOK_SHEET'],
    [{ expected: 1 }, 'WORKBOOK_ARCHIVE_DIFF_CHANGED'],
  ]) {
    const candidate = structuredClone(workbook);
    Object.assign(candidate.manifest.internship, patch);
    assert.deepEqual(await call(candidate, 409), { error });
    assert.deepEqual(await snapshot(), staged);
  }
  await call({ action: 'stage', kind: 'internship', run: workbook.manifest.internship.run,
    rows: [record('internship', 1, workbook.exportedOn)] });
  const receipts = await call(workbook);
  const published = await snapshot();
  assert.equal(published[0].staged, null);
  for (const kind of kinds) {
    const { status, historical, added, modified, archived } = receipts[kind];
    assert.deepEqual([status, historical, added, modified, archived], ['success', true, 1, 1, 0]);
    assert.deepEqual(await call({ ...baseline, kind }), {
      rows: [1, 2].map(n => record(kind, n, workbook.exportedOn)), total: 2, revision: 3,
      status: 'success', sourceExportDate: workbook.exportedOn, workbookSha256: workbook.workbookSha256,
    });
  }
  assert.deepEqual(await call(workbook), receipts);
  assert.deepEqual(await snapshot(), published);
});
