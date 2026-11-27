import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const site = 'https://www.sugarv.mom';
const auth = 'https://example.supabase.co/auth/v1';
const appId = 'wx-test', appSecret = 'fixture-only';
const verifier = 'v'.repeat(50);
const challenge = createHash('sha256').update(verifier).digest('base64url');
Object.assign(process.env, { WECHAT_APP_ID: appId, WECHAT_APP_SECRET: appSecret, SUPABASE_URL: 'https://example.supabase.co', WECHAT_SITE_ORIGIN: site });
const { default: handler } = await import('../api/wechat-auth.js');

async function call(action, method, headers = {}, body, query = {}) {
  const response = {
    headers: {}, setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(data) { this.data = data; return this; }, end() { return this; },
  };
  const url = '/api/wechat-auth?' + new URLSearchParams({ action, ...query });
  await handler({ url, method, headers, body }, response);
  return response;
}

test('website widget authenticates the scanning desktop through the two OAuth code exchanges', async t => {
  let used = false;
  let providerOrigin = site;
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input);
    if (url.href.startsWith(auth + '/authorize?')) {
      assert.equal(options.redirect, 'manual');
      assert.equal(url.searchParams.get('provider'), 'custom:wechat');
      assert.equal(url.searchParams.get('redirect_to'), site + '/?login=wechat');
      assert.equal(url.searchParams.get('code_challenge'), 'Q'.repeat(43));
      const dest = new URL(providerOrigin + '/api/wechat-auth?action=authorize');
      for (const [k, v] of Object.entries({ response_type: 'code', client_id: appId, redirect_uri: auth + '/callback',
        state: 'supabase-state', code_challenge_method: 'S256', code_challenge: challenge })) dest.searchParams.set(k, v);
      return new Response(null, { status: 303, headers: { Location: dest.href } });
    }
    assert.equal(url.origin + url.pathname, 'https://api.weixin.qq.com/sns/oauth2/access_token');
    assert.equal(url.searchParams.get('secret'), appSecret);
    assert.equal(url.searchParams.get('code'), 'phone-confirmed');
    const result = used ? { errcode: 40163 } : { openid: 'stable-id', access_token: 'upstream-private' };
    used = true;
    return Response.json(result);
  });

  const form = { challenge: 'Q'.repeat(43), tab: 't'.repeat(16) };
  assert.equal((await call('start', 'POST', { origin: 'https://other.test' }, form)).statusCode, 403);
  const begin = await call('start', 'POST', { origin: site }, form);
  assert.equal(begin.statusCode, 200);
  assert.equal(begin.data.appId, appId);
  assert.equal(begin.data.redirectUri, site + '/api/wechat-auth?action=callback');
  assert.match(begin.headers['Set-Cookie'], /; HttpOnly; Secure; SameSite=Lax/);
  const cookie = begin.headers['Set-Cookie'].split(';')[0];
  const params = { code: 'phone-confirmed', state: begin.data.state };
  assert.match((await call('callback', 'GET', {}, null, params)).headers.Location, /wechat_error=expired/);
  const back = await call('callback', 'GET', { cookie }, null, params);
  assert.match(back.headers['Set-Cookie'], /Max-Age=0/);
  const next = new URL(back.headers.Location);
  assert.equal(next.origin + next.pathname, auth + '/callback');
  assert.equal(next.searchParams.get('state'), 'supabase-state');
  const grant = next.searchParams.get('code');
  assert.ok(grant && !grant.includes('phone-confirmed'));
  const tokenForm = { grant_type: 'authorization_code', redirect_uri: auth + '/callback', code: grant, code_verifier: verifier };
  const headers = { authorization: 'Basic ' + Buffer.from(appId + ':' + appSecret).toString('base64') };
  assert.equal((await call('token', 'POST', {}, tokenForm)).statusCode, 401);
  assert.equal((await call('token', 'POST', headers, { ...tokenForm, code_verifier: 'X'.repeat(50) })).statusCode, 400);
  const token = await call('token', 'POST', headers, tokenForm);
  assert.equal(token.statusCode, 200);
  assert.notEqual(token.data.access_token, 'upstream-private');
  const who = await call('userinfo', 'GET', { authorization: 'Bearer ' + token.data.access_token });
  assert.deepEqual(who.data, { sub: appId + ':stable-id' });
  assert.equal((await call('userinfo', 'GET', { authorization: 'Bearer ' + grant })).statusCode, 401);
  assert.equal((await call('token', 'POST', headers, tokenForm)).statusCode, 400);
  providerOrigin = 'https://other.test';
  assert.equal((await call('start', 'POST', { origin: site }, form)).statusCode, 503);
});
