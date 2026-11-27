import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const endpoint = '/api/wechat-auth';
const siteOrigin = process.env.WECHAT_SITE_ORIGIN || 'https://www.sugarv.mom';
const authRoot = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '') + '/auth/v1';
const appId = process.env.WECHAT_APP_ID;
const appSecret = process.env.WECHAT_APP_SECRET;
const challengePattern = /^[A-Za-z0-9_-]{43}$/;

class Failure extends Error {
  constructor(status, code) { super(code); this.status = status; }
}

function equal(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

// Separate audiences prevent reusing a cookie or a userinfo token as an authorization code.
function cipherKey() {
  return createHash('sha256').update('Sugar WeChat OAuth v1\0').update(appSecret).digest();
}
function seal(kind, data, seconds) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', cipherKey(), iv);
  cipher.setAAD(Buffer.from(kind));
  const plain = JSON.stringify({ ...data, exp: Date.now() + seconds * 1000 });
  return Buffer.concat([iv, cipher.update(plain, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64url');
}
function unseal(kind, value) {
  try {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{40,3500}$/.test(value)) throw Error();
    const buf = Buffer.from(value, 'base64url');
    const cipher = createDecipheriv('aes-256-gcm', cipherKey(), buf.subarray(0, 12));
    cipher.setAAD(Buffer.from(kind));
    cipher.setAuthTag(buf.subarray(-16));
    const item = JSON.parse(Buffer.concat([cipher.update(buf.subarray(12, -16)), cipher.final()]).toString());
    if (!(item.exp > Date.now())) throw Error();
    return item;
  } catch { throw new Failure(400, 'invalid_grant'); }
}

function redirect(res, location) {
  res.setHeader('Location', String(location));
  return res.status(302).end();
}
function body(req) {
  if (typeof req.body === 'string') return Object.fromEntries(new URLSearchParams(req.body));
  return req.body || {};
}
function actionUrl(action) {
  return siteOrigin + endpoint + '?action=' + action;
}
function setStateCookie(res, tab, value, ttl) {
  res.setHeader('Set-Cookie', `__Host-wx-${tab}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${ttl}`);
}
function prepareWidget(url, tab, res) {
  const expected = new URL(actionUrl('authorize'));
  const p = url.searchParams;
  if (url.origin !== expected.origin || url.pathname !== expected.pathname || p.get('action') !== 'authorize' ||
      p.get('client_id') !== appId || p.get('redirect_uri') !== authRoot + '/callback' ||
      p.get('response_type') !== 'code' || !p.get('state') || p.get('state').length > 1000 ||
      p.get('code_challenge_method')?.toUpperCase() !== 'S256' || !challengePattern.test(p.get('code_challenge') || '')) {
    throw new Failure(503, 'provider_unavailable');
  }
  const state = tab + '.' + randomBytes(24).toString('base64url');
  const cookie = seal('browser', { state, providerState: p.get('state'), challenge: p.get('code_challenge') }, 300);
  setStateCookie(res, tab, cookie, 300);
  return { appId, state, redirectUri: actionUrl('callback') };
}

async function start(req, res) {
  if (req.headers.origin !== siteOrigin) throw new Failure(403, 'origin_mismatch');
  const { challenge, tab } = body(req);
  if (!challengePattern.test(challenge || '') || !/^[A-Za-z0-9_-]{16}$/.test(tab || '')) throw new Failure(400, 'invalid_request');
  const url = new URL(authRoot + '/authorize');
  url.search = new URLSearchParams({
    provider: 'custom:wechat', redirect_to: siteOrigin + '/?login=wechat',
    code_challenge: challenge, code_challenge_method: 's256',
  }).toString();
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
  const location = response.headers.get('location');
  if (![302, 303, 307].includes(response.status) || !location) throw new Failure(503, 'provider_unavailable');
  return res.status(200).json(prepareWidget(new URL(location, authRoot), tab, res));
}

function authorize(url, res) {
  const widget = prepareWidget(url, randomBytes(12).toString('base64url'), res);
  const dest = new URL('https://open.weixin.qq.com/connect/qrconnect');
  dest.search = new URLSearchParams({ appid: appId, redirect_uri: widget.redirectUri, response_type: 'code',
    scope: 'snsapi_login', state: widget.state }).toString();
  dest.hash = 'wechat_redirect';
  return redirect(res, dest);
}

function callback(req, res, p) {
  const state = p.get('state') || '';
  const match = /^([A-Za-z0-9_-]{16})\.[A-Za-z0-9_-]{32}$/.exec(state);
  const failed = reason => redirect(res, siteOrigin + '/?login=wechat&wechat_error=' + reason);
  if (!match) return failed('expired');
  const prefix = '__Host-wx-' + match[1] + '=';
  const raw = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(prefix))?.slice(prefix.length);
  let session;
  try { session = unseal('browser', raw); } catch { return failed('expired'); }
  if (!equal(state, session.state)) return failed('expired');
  setStateCookie(res, match[1], '', 0);
  const code = p.get('code');
  if (!code || code === 'authdeny') return failed('denied');
  if (code.length > 512) return failed('expired');
  const dest = new URL(authRoot + '/callback');
  dest.searchParams.set('state', session.providerState);
  dest.searchParams.set('code', seal('grant', { code, challenge: session.challenge }, 90));
  return redirect(res, dest);
}

async function token(req, res) {
  const params = body(req);
  let { client_id: id, client_secret: secret } = params;
  const header = req.headers.authorization || '';
  if (header.startsWith('Basic ')) {
    const pair = Buffer.from(header.slice(6), 'base64').toString();
    const colon = pair.indexOf(':');
    if (colon < 0) throw new Failure(401, 'invalid_client');
    id = decodeURIComponent(pair.slice(0, colon)); secret = decodeURIComponent(pair.slice(colon + 1));
  }
  if (!equal(id, appId) || !equal(secret, appSecret)) throw new Failure(401, 'invalid_client');
  if (params.grant_type !== 'authorization_code' || params.redirect_uri !== authRoot + '/callback') throw new Failure(400, 'invalid_grant');
  const grant = unseal('grant', params.code);
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(params.code_verifier || '') ||
      !equal(grant.challenge, createHash('sha256').update(params.code_verifier).digest('base64url'))) throw new Failure(400, 'invalid_grant');
  const url = new URL('https://api.weixin.qq.com/sns/oauth2/access_token');
  url.search = new URLSearchParams({ appid: appId, secret: appSecret, code: grant.code, grant_type: 'authorization_code' }).toString();
  const result = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (!result.ok) throw new Failure(502, 'temporarily_unavailable');
  const wx = await result.json();
  if (wx.errcode || !wx.access_token || typeof wx.openid !== 'string' || !wx.openid || wx.openid.length > 128) throw new Failure(400, 'invalid_grant');
  // WeChat codes are single-use. The upstream access token is never forwarded.
  const subject = appId + ':' + wx.openid;
  return res.status(200).json({ access_token: seal('userinfo', { subject }, 120), token_type: 'Bearer', expires_in: 120 });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  const url = new URL(req.url || '/', siteOrigin);
  const action = url.searchParams.get('action');
  const methods = { start: 'POST', authorize: 'GET', callback: 'GET', token: 'POST', userinfo: 'GET' };
  if (!Object.prototype.hasOwnProperty.call(methods, action)) return res.status(404).end();
  if (req.method !== methods[action]) { res.setHeader('Allow', methods[action]); return res.status(405).end(); }
  try {
    if (!appId || !appSecret || !authRoot.startsWith('https://')) throw new Failure(503, 'provider_unavailable');
    if (action === 'start') return await start(req, res);
    if (action === 'authorize') return authorize(url, res);
    if (action === 'callback') return callback(req, res, url.searchParams);
    if (action === 'token') return await token(req, res);
    const header = req.headers.authorization || '';
    let claims;
    try { claims = unseal('userinfo', /^Bearer (\S+)$/i.exec(header)?.[1]); }
    catch { throw new Failure(401, 'invalid_token'); }
    return res.status(200).json({ sub: claims.subject });
  } catch (error) {
    return res.status(error instanceof Failure ? error.status : 502)
      .json({ error: error instanceof Failure ? error.message : 'temporarily_unavailable' });
  }
}
