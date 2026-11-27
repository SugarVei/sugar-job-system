import { isSupabaseConfigured, supabase, supabaseAnonKey, supabaseUrl } from './supabase';

export class WeChatLoginUnavailable extends Error {}
type Widget = { appId: string; state: string; redirectUri: string };
const verifierKey = 'sugar.wechat.pkce';

function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function startWeChatLogin(signal?: AbortSignal): Promise<Widget> {
  if (!isSupabaseConfigured) throw new WeChatLoginUnavailable('微信扫码登录尚未开通。');
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const response = await fetch('/api/wechat-auth?action=start', {
    method: 'POST', credentials: 'same-origin', cache: 'no-store', signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ challenge: base64url(new Uint8Array(digest)), tab: base64url(crypto.getRandomValues(new Uint8Array(12))) }),
  });
  const json = await response.json().catch(() => ({}));
  if (json.error === 'provider_unavailable' || response.status === 404) throw new WeChatLoginUnavailable('微信扫码登录尚未开通。');
  if (!response.ok || !json.appId || !json.state || !json.redirectUri) throw new Error('暂时无法获取微信登录二维码，请重试。');
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  try { sessionStorage.setItem(verifierKey, verifier); }
  catch { throw new Error('请允许此网站使用会话存储，然后重新扫码。'); }
  return { appId: json.appId, state: json.state, redirectUri: json.redirectUri };
}

let exchange: Promise<boolean> | undefined;
export function completeWeChatLogin(): Promise<boolean> {
  if (exchange) return exchange;
  const url = new URL(window.location.href);
  if (url.searchParams.get('login') !== 'wechat') return Promise.resolve(false);
  const code = url.searchParams.get('code');
  const hash = new URLSearchParams(url.hash.slice(1));
  const error = url.searchParams.get('wechat_error') || url.searchParams.get('error') || hash.get('error');
  if (!code && !error) return Promise.resolve(false);

  // Consume the callback once; redrawing the card or reloading cannot reuse the code.
  for (const key of ['code', 'wechat_error', 'error', 'error_code', 'error_description']) url.searchParams.delete(key);
  if (hash.has('error')) url.hash = '';
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  exchange = (async () => {
    const verifier = sessionStorage.getItem(verifierKey);
    sessionStorage.removeItem(verifierKey);
    if (error === 'denied' || error === 'access_denied') throw new Error('微信授权已取消，可以重新扫码。');
    if (error || !code || !verifier || !supabaseUrl || !supabaseAnonKey) throw new Error('本次微信登录已失效，请在原窗口重新扫码。');
    const response = await fetch(supabaseUrl.replace(/\/+$/, '') + '/auth/v1/token?grant_type=pkce', {
      method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error',
      headers: { apikey: supabaseAnonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
    });
    if (!response.ok) throw new Error('微信登录未完成，请重新扫码。');
    const { access_token, refresh_token } = await response.json();
    if (typeof access_token !== 'string' || typeof refresh_token !== 'string') throw new Error('微信登录未完成，请重新扫码。');
    const result = await supabase.auth.setSession({ access_token, refresh_token });
    if (result.error || !result.data.session) throw new Error('建立登录会话失败，请重新扫码。');
    url.searchParams.delete('login');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    return true;
  })().finally(() => { exchange = undefined; });
  return exchange;
}
