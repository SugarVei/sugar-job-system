import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { handleResourceSync } from './feishu-resource-sync';
const keys = generateKeyPairSync('ed25519');
const env = { supabaseUrl: 'https://test.invalid', serviceRoleKey: 'test', publicKey: keys.publicKey.export({ format: 'jwk' }).x! };
const article = { id: 'feishu-recordOne', title: '测试公司运营一面', answer: '先自我介绍，再说明项目经历。' };
function request(extra: Record<string, unknown>, old = false) {
  const body = JSON.stringify({ resource_id: 'interview-experiences', action: 'apply', articles: [article], sourceHash: 'a'.repeat(64), ...extra });
  const timestamp = String(Date.now() - (old ? 130_000 : 0));
  return new Request('https://test.invalid', { method: 'POST', body, headers: { 'x-catalog-timestamp': timestamp, 'x-catalog-signature': sign(null, Buffer.from(`${timestamp}\n${body}`), keys.privateKey).toString('base64url') } });
}
test('rejects unsigned and expired resource writes without accessing the database', async () => {
  let reads = 0;
  const db = (async () => { reads++; return Response.json([]); }) as typeof fetch;
  assert.equal((await handleResourceSync(new Request('https://test.invalid', { method: 'POST', body: '{}' }), env, db)).status, 401);
  assert.equal((await handleResourceSync(request({}, true), env, db)).status, 401);
  assert.equal(reads, 0);
});
test('incomplete and invalid snapshots never replace successful content', async () => {
  const db = (async (_input, init) => { assert.notEqual(init?.method, 'POST'); return Response.json([{ data: { articles: Array(10).fill(article) } }]); }) as typeof fetch;
  assert.equal((await handleResourceSync(request({}), env, db)).status, 400);
  assert.equal((await handleResourceSync(request({ articles: [] }), env, db)).status, 400);
});
test('success writes one atomic snapshot, and failure preserves its data and success date', async () => {
  const writes: Record<string, unknown>[] = [];
  const db = (async (_input, init) => { if (init?.method) { writes.push(JSON.parse(String(init.body))); return new Response(null, { status: 204 }); } return Response.json([]); }) as typeof fetch;
  assert.equal((await handleResourceSync(request({}), env, db)).status, 200);
  assert.ok(writes[0].data);
  assert.ok(writes[0].last_success_at);
  assert.equal((await handleResourceSync(request({ action: 'failure' }), env, db)).status, 200);
  assert.equal(writes[1].status, 'error');
  assert.equal(writes[1].data, undefined);
  assert.equal(writes[1].last_success_at, undefined);
});
test('common questions publish by stable block ID, retain another document and survive a failed read', async () => {
  const store = new Map<string, Record<string, unknown>>();
  const db = (async (url, init) => {
    const query = new URL(String(url)).searchParams;
    const id = query.get('resource_id')?.replace(/^eq\./u, '');
    const record = JSON.parse(String(init?.body || '{}'));
    if (init?.method === 'POST') {
      const key = record.resource_id;
      const prefer = (init?.headers as Record<string, string>)?.prefer || '';
      if (!store.has(key) || !prefer.includes('ignore-duplicates')) store.set(key, record);
      return new Response(null, { status: 204 });
    }
    if (init?.method === 'PATCH' && id) {
      store.set(id, { ...store.get(id), ...record });
      return new Response(null, { status: 204 });
    }
    return Response.json(id && store.has(id) ? [store.get(id)] : []);
  }) as typeof fetch;
  const send = (overrides: Record<string, unknown>) => handleResourceSync(request(overrides), env, db);
  const first = { ...article, group: '基础信息类', title: '如何准备？', answer: '资料原文一', intent: '了解准备过程', keyPoints: ['结合项目'], source: '《通用问题》' };
  const common = { resource_id: 'interview-questions', sourceUrl: 'https://yal2at57cvq.feishu.cn/docx/demoDoc', articles: [first] };
  assert.equal((await send({})).status, 200);
  assert.equal((await send({ ...common, action: 'preview' })).status, 200);
  assert.equal(store.size, 1);
  assert.deepEqual((await (await send(common)).json()).changes, { added: 1, updated: 0, removedFromDocument: 0 });
  assert.deepEqual((await (await send(common)).json()).changes, { added: 0, updated: 0, removedFromDocument: 0 });
  assert.equal(store.size, 2);
  const updated = { ...first, answer: '资料原文二' };
  assert.deepEqual((await (await send({ ...common, articles: [updated] })).json()).changes, { added: 0, updated: 1, removedFromDocument: 0 });
  const snapshot = store.get('interview-questions')!;
  assert.deepEqual((snapshot.data as { articles: { answer: string; category: string; id: string }[] }).articles.map(x => [x.id, x.answer, x.category]), [[first.id, updated.answer, 'common']]);
  assert.equal((await send({ ...common, articles: [] })).status, 400);
  assert.equal((await send({ ...common, action: 'failure' })).status, 200);
  const failed = store.get('interview-questions')!;
  assert.equal(failed.status, 'error');
  assert.deepEqual(failed.data, snapshot.data);
  assert.equal(failed.last_success_at, snapshot.last_success_at);
  assert.equal(store.get('interview-experiences')?.status, 'success');
});
