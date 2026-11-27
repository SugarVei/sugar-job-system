// Lucian UX/UI Prompt #478 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#478
import { useEffect, useId, useRef, useState } from 'react';
import { Smartphone } from 'lucide-react';
import { completeWeChatLogin, startWeChatLogin, WeChatLoginUnavailable } from '../../lib/wechatLogin';
import './WeChatLoginCard.css';

type WeChatWidget = new (options: {
  id: string; appid: string; scope: 'snsapi_login'; redirect_uri: string; state: string;
  self_redirect: false; href: string; fast_login: 0;
}) => unknown;
type Stage = 'loading' | 'ready' | 'unavailable' | 'error' | 'confirmed';

let widgetLoader: Promise<WeChatWidget> | undefined;

function loadWidget(): Promise<WeChatWidget> {
  const current = () => (window as typeof window & { WxLogin?: WeChatWidget }).WxLogin;
  const available = current();
  if (available) return Promise.resolve(available);
  if (!widgetLoader) {
    widgetLoader = new Promise<WeChatWidget>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://res.wx.qq.com/connect/zh_CN/htmledition/js/wxLogin.js';
      script.async = true;
      script.referrerPolicy = 'no-referrer';
      const fail = () => {
        window.clearTimeout(timeout);
        script.onload = script.onerror = null;
        script.remove();
        reject(new Error('微信扫码组件暂时无法加载。'));
      };
      const timeout = window.setTimeout(fail, 12000);
      script.onerror = fail;
      script.onload = () => {
        const widget = current();
        if (!widget) { fail(); return; }
        window.clearTimeout(timeout);
        script.onload = script.onerror = null;
        resolve(widget);
      };
      document.head.appendChild(script);
    }).catch(error => { widgetLoader = undefined; throw error; });
  }
  return widgetLoader;
}

export default function WeChatLoginCard({ onEmail }: { onEmail: () => void }) {
  const mountId = useId();
  const mount = useRef<HTMLDivElement>(null);
  const completion = useRef<Promise<boolean> | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const [stage, setStage] = useState<Stage>('loading');
  const [message, setMessage] = useState('正在连接微信…');
  const [authorizeUrl, setAuthorizeUrl] = useState('');

  useEffect(() => {
    const target = mount.current;
    if (!target) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timeout: number | undefined;
    setStage('loading');
    setMessage('正在连接微信…');
    setAuthorizeUrl('');

    async function load(container: HTMLDivElement) {
      try {
        completion.current ??= completeWeChatLogin();
        const signedIn = await completion.current;
        if (signal.aborted) return;
        if (signedIn) {
          setStage('confirmed');
          setMessage('微信已确认，正在进入工作台…');
          return;
        }
        const { appId, state, redirectUri } = await startWeChatLogin(signal);
        if (signal.aborted) return;
        const official = new URL('https://open.weixin.qq.com/connect/qrconnect');
        official.search = new URLSearchParams({
          appid: appId, redirect_uri: redirectUri, response_type: 'code', scope: 'snsapi_login', state,
        }).toString();
        official.hash = 'wechat_redirect';
        setAuthorizeUrl(official.href);
        const Widget = await loadWidget();
        if (signal.aborted) return;
        new Widget({
          id: mountId, appid: appId, state, scope: 'snsapi_login', self_redirect: false, fast_login: 0,
          redirect_uri: encodeURIComponent(redirectUri),
          href: new URL('/wechat-login-frame.css', location.origin).href,
        });
        const frame = container.querySelector('iframe');
        if (!frame) throw new Error('微信二维码暂时无法显示。');
        frame.title = '微信官方登录二维码';
        frame.addEventListener('load', () => {
          if (signal.aborted) return;
          window.clearTimeout(timeout);
          setStage('ready');
          setMessage('打开微信扫一扫，并在手机上确认登录。');
        }, { once: true });
        timeout = window.setTimeout(() => {
          if (signal.aborted) return;
          setStage('error'); setMessage('微信二维码加载超时。');
        }, 12000);
      } catch (error) {
        if (signal.aborted) return;
        completion.current = undefined;
        setStage(error instanceof WeChatLoginUnavailable ? 'unavailable' : 'error');
        const detail = error instanceof Error ? error.message : '';
        setMessage(error instanceof WeChatLoginUnavailable ? '本站暂未开通微信登录，可先使用邮箱登录。' :
          /[\u4e00-\u9fff]/u.test(detail) ? detail : '微信登录未完成，请重试。');
      }
    }
    void load(target);
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
      target.replaceChildren();
    };
  }, [attempt, mountId]);

  return <div className="wechat-login-card" data-stage={stage}>
    <div className="wechat-code-well">
      {stage !== 'ready' && <Smartphone className="wechat-code-placeholder" aria-hidden="true"/>}
      <div className="wechat-widget" id={mountId} ref={mount} hidden={stage !== 'ready'}/>
      {(stage === 'ready' || stage === 'unavailable') &&
        <span className="wechat-brackets" aria-hidden="true"><i/><i/><i/><i/></span>}
      {stage === 'ready' && <span className="wechat-sweep" aria-hidden="true"/>}
    </div>
    <p className="wechat-status" role="status">{message}</p>
    {stage === 'unavailable' && <button type="button" className="wechat-retry" onClick={onEmail}>使用邮箱登录</button>}
    {(stage === 'ready' || stage === 'error') && <button type="button" className="wechat-retry"
      onClick={() => setAttempt(count => count + 1)}>{stage === 'ready' ? '刷新二维码' : '重新尝试'}</button>}
    {stage === 'error' && authorizeUrl && <a className="wechat-retry" href={authorizeUrl}>在微信授权页继续</a>}
  </div>;
}
