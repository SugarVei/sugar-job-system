// Lucian UX/UI Prompt #066 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#066
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ChevronRight, Mail } from 'lucide-react';
import { getLoginProviders, type LoginProvider } from '../../lib/loginProviders';
import { useAuth } from '../../contexts/AuthContext';
import qqMark from './tencent-qq.svg';

export type LoginRoute = 'email' | 'qq' | 'gmail' | '163';
type Choice = 'qq' | '163' | LoginProvider;

function BrandIcon({ brand }: { brand: Choice }) {
  if (brand === 'qq') return <img className="auth-qq-mark" src={qqMark} width="23" height="23" alt="" />;
  if (brand === '163') return <svg aria-hidden viewBox="0 0 24 24">
    <rect x="1" y="4" width="22" height="16" rx="4" fill="#D92828"/>
    <path d="m3 7 7.5 5.4a2.5 2.5 0 0 0 3 0L21 7" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round"/>
  </svg>;
  return <svg aria-hidden viewBox="0 0 24 24"><path d="M21.6 12.2c0-.7-.1-1.3-.2-1.9H12v3.7h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3z" fill="#4285F4"/><path d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z" fill="#34A853"/><path d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1A10 10 0 0 0 2 12c0 1.6.4 3.1 1.1 4.6z" fill="#FBBC05"/><path d="M12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.4L6.4 10C7.2 7.7 9.4 6 12 6z" fill="#EA4335"/></svg>;
}

export default function LoginChoices({ onRoute, onSignup }: { onRoute: (route: LoginRoute) => void; onSignup: () => void }) {
  const { signInWithProvider } = useAuth();
  const [enabled, setEnabled] = useState<Record<LoginProvider, boolean> | null>(null);
  const [selected, setSelected] = useState<Choice | null>(null);
  const [message, setMessage] = useState('');
  const active = useRef(true);
  const locked = useRef(false);
  useEffect(() => {
    active.current = true;
    const controller = new AbortController();
    void getLoginProviders(controller.signal).then(setEnabled).catch(() => {});
    function restore(event: PageTransitionEvent) {
      if (event.persisted) { locked.current = false; setSelected(null); }
    }
    window.addEventListener('pageshow', restore);
    return () => { active.current = false; controller.abort(); window.removeEventListener('pageshow', restore); };
  }, []);

  async function choose(provider: Choice) {
    if (locked.current) return;
    locked.current = true;
    setSelected(provider);
    setMessage('');
    try {
      const pause = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 360;
      const [settings] = await Promise.all([
        provider === 'google' && !enabled ? getLoginProviders(AbortSignal.timeout(6500)) : Promise.resolve(enabled),
        new Promise(resolve => setTimeout(resolve, pause)),
      ]);
      if (!active.current) return;
      if (provider === 'google' && settings?.google) {
        await signInWithProvider(provider);
      } else {
        onRoute(provider === 'google' ? 'gmail' : provider);
      }
    } catch {
      if (active.current) {
        locked.current = false;
        setSelected(null);
        setMessage('暂时无法连接账号服务。请重试，或选择下方的邮箱登录。');
      }
    }
  }

  const labels = {
    qq: '使用 QQ 邮箱登录',
    google: enabled?.google === false ? '使用 Gmail 邮箱登录' : '使用 Google 账号登录',
    '163': '使用 163 邮箱登录',
  };
  return <div className="u066">
    <div className="auth-providers">
      {(['qq', 'google', '163'] as const).map((brand, index) =>
        <div key={brand} className="auth-choice-row" data-gone={!!selected && selected !== brand} style={{ '--i': index } as CSSProperties}>
          <div><button className="auth-choice auth-provider" type="button" disabled={!!selected} onClick={() => void choose(brand)} aria-busy={selected === brand}>
            <BrandIcon brand={brand} /><span>{labels[brand]}</span>
            {selected === brand ? <i className="auth-spin" aria-hidden /> : <ChevronRight aria-hidden size={17}/>}
          </button></div>
        </div>)}
    </div>
    <div className="auth-or">或</div>
    <button type="button" className="auth-choice auth-mail" disabled={!!selected} onClick={() => onRoute('email')}><Mail aria-hidden size={21}/><span>输入邮箱登录</span><ChevronRight aria-hidden size={17}/></button>
    {message && <p className="auth-message" role="alert">{message}</p>}
    <p className="auth-signup">还没有账号？ <button disabled={!!selected} type="button" onClick={onSignup}>创建账号</button></p>
  </div>;
}
