import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import LoginParticleArt from '../components/auth/LoginParticleArt';
import { SugarMark } from '../components/icons';
import LoginChoices, { type LoginRoute } from '../components/auth/LoginChoices';
import WeChatLoginCard from '../components/auth/WeChatLoginCard';
import { EmailField, VerificationCode } from '../components/auth/LoginFields';
import SlideToSignIn from '../components/auth/SlideToSignIn';
import { GuestFeedback } from '../components/FeedbackDialog';
import './Login.css';

type Screen = LoginRoute | 'choose' | 'signup' | 'forgot';
type Status = 'idle' | 'busy' | 'success';
const titles = { choose: '欢迎回来', qq: 'QQ 邮箱登录', gmail: 'Gmail 邮箱登录', '163': '163 邮箱登录', wechat: '微信扫码登录', email: '邮箱登录', signup: '创建账号', forgot: '找回密码' };

function currentScreen(): Screen {
  const value = new URLSearchParams(location.search).get('login');
  if (value === 'icloud') return 'email';
  return value && Object.prototype.hasOwnProperty.call(titles, value) ? value as Screen : 'choose';
}
function writeScreen(screen: Screen, replace = false) {
  const url = new URL(location.href);
  if (url.searchParams.get('login') === 'wechat' && screen !== 'wechat') {
    for (const key of ['code', 'state', 'wechat_error', 'error', 'error_code', 'error_description']) url.searchParams.delete(key);
  }
  if (screen === 'choose') url.searchParams.delete('login');
  else url.searchParams.set('login', screen);
  if (url.href !== location.href) history[replace ? 'replaceState' : 'pushState'](history.state, '', url);
}
function errorMessage(caught: unknown) {
  const err = caught as { code?: string; message?: string; status?: number };
  const details = (err?.code + ' ' + err?.message).toLowerCase();
  if (err?.status === 429 || /rate.limit|too many/.test(details)) return '操作过于频繁，请稍后再试。';
  if (/otp_expired|invalid.*otp|token has expired/.test(details)) return '验证码有误或已过期，请使用最新邮件中的验证码。';
  if (/invalid.credentials|invalid login/.test(details)) return '邮箱或密码不正确，请重新输入，或找回密码。';
  if (/email.not.confirmed/.test(details)) return '请先打开注册确认邮件，完成邮箱验证。';
  if (/weak.password|password should be/.test(details)) return '密码强度不足，请使用更长的密码。';
  if (/already.registered/.test(details)) return '请查看注册确认邮件。已有账号也可以直接登录或找回密码。';
  if (/fetch|network/.test(details)) return '暂时无法连接登录服务，请检查网络后重试。';
  return '操作未完成，请稍后重试。';
}

function PasswordField({ label, value, onChange, newPassword, disabled }: {
  label: string; value: string; onChange: (v: string) => void; newPassword?: boolean; disabled: boolean;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return <div className="auth-password">
    <label htmlFor={id}>{label}</label>
    <div><input id={id} name={label === '确认新密码' ? 'password-confirmation' : 'password'} value={value}
      onChange={e => onChange(e.target.value)} disabled={disabled} type={visible ? 'text' : 'password'}
      autoComplete={newPassword ? 'new-password' : 'current-password'} placeholder={newPassword ? '至少 6 位字符' : '输入账号密码'} />
      <button type="button" aria-label={visible ? '隐藏密码' : '显示密码'} aria-pressed={visible}
        onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18}/> : <Eye size={18}/>}</button></div>
  </div>;
}

const wait = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms));
type LoginProps = { passwordRecovery?: boolean; onVerifying: (hold: boolean) => void };

export default function Login({ passwordRecovery = false, onVerifying }: LoginProps) {
  const auth = useAuth();
  const [screen, setScreen] = useState<Screen>(currentScreen);
  const [method, setMethod] = useState<'code' | 'password'>('code');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [availableAt, setAvailableAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [status, setStatus] = useState<Status>('idle');
  const [sending, setSending] = useState(false);
  const [badCode, setBadCode] = useState(false);
  const [error, setError] = useState(() => {
    const callback = new URLSearchParams(location.hash.slice(1));
    return callback.has('error') || new URLSearchParams(location.search).has('error') ? '账号授权未完成，请重新选择登录方式。' : '';
  });
  const [info, setInfo] = useState('');
  const lock = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const remaining = Math.max(0, Math.ceil((availableAt - now) / 1000));
  const isSignIn = !passwordRecovery && ['email', 'qq', 'gmail', '163'].includes(screen);
  const locked = sending || status !== 'idle';
  const selectedEmail = email.trim();
  const address = screen === 'qq' && /^\d+$/.test(selectedEmail) ? selectedEmail + '@qq.com' :
    screen === '163' && /^[a-z0-9][a-z0-9._+-]*$/i.test(selectedEmail) ? selectedEmail + '@163.com' : selectedEmail;
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) && (screen !== '163' || /@163\.com$/i.test(address));
  const sent = !!sentTo && sentTo === address.toLowerCase();
  const isCode = isSignIn && method === 'code';
  useEffect(() => {
    if (!availableAt) return;
    const timer = window.setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= availableAt) setAvailableAt(0);
    }, 500);
    return () => window.clearInterval(timer);
  }, [availableAt]);

  function clearEntry() {
    setPassword(''); setConfirmation(''); setCode(''); setSentTo(''); setBadCode(false); setError(''); setInfo('');
  }
  useEffect(() => {
    const normalizeLegacyLink = () => {
      if (new URLSearchParams(location.search).get('login') === 'icloud') writeScreen('email', true);
    };
    normalizeLegacyLink();
    const pop = () => {
      if (lock.current) { writeScreen(screen, true); return; }
      normalizeLegacyLink();
      clearEntry(); setMethod('code'); setScreen(currentScreen());
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, [screen]);
  function navigate(next: Screen) {
    clearEntry(); setMethod('code'); setScreen(next); writeScreen(next);
    if (screen === 'choose') setEmail('');
  }
  function updateEmail(value: string) {
    if (value.trim().toLowerCase() !== address.toLowerCase()) {
      setCode(''); setSentTo(''); setInfo(''); setBadCode(false);
    }
    setEmail(value); setError('');
  }
  function cooldown() {
    const time = Date.now();
    setNow(time); setAvailableAt(time + 60_000);
  }
  async function sendCode() {
    if (lock.current || remaining) return;
    if (!valid) { setError('请输入完整的注册邮箱。'); return; }
    lock.current = true; setSending(true); setError(''); setInfo('');
    try {
      await auth.sendEmailCode(address);
      setSentTo(address.toLowerCase()); setCode(''); setBadCode(false); cooldown();
      setInfo('请查看注册邮箱。若邮件中只有登录链接，也可以点击链接返回工作台。');
      requestAnimationFrame(() => form.current?.querySelector<HTMLInputElement>('[name="otp"]')?.focus());
    } catch (caught) {
      if ((caught as {status?: number})?.status === 429) cooldown();
      setError(errorMessage(caught));
    } finally { lock.current = false; setSending(false); }
  }
  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (lock.current) return;
    setError(''); setInfo('');
    if (!passwordRecovery && !valid) { setError('请输入完整的邮箱地址。'); return; }
    if (isCode && !sent) { await sendCode(); return; }
    if (isCode && !/^\d{6}$/.test(code)) { setError('请输入邮件中的六位验证码。'); return; }
    if (!isCode && screen !== 'forgot' && !password) { setError('请输入密码。'); return; }
    if ((passwordRecovery || screen === 'signup') && password.length < 6) { setError('密码至少需要 6 位。'); return; }
    if (passwordRecovery && password !== confirmation) { setError('两次输入的新密码不一致。'); return; }
    if (!passwordRecovery && (screen === 'signup' || screen === 'forgot') && remaining) return;
    lock.current = true; setStatus('busy');
    if (isSignIn) onVerifying(true);
    try {
      if (passwordRecovery) await auth.updatePassword(password);
      else if (screen === 'forgot') {
        await auth.resetPassword(address); cooldown();
        setInfo('如果此邮箱已注册，请查看重置邮件，按提示设置新密码。');
      } else if (screen === 'signup') {
        const { needsConfirm, existingHint } = await auth.signUp(address, password);
        if (needsConfirm || existingHint) {
          cooldown(); navigate('email'); setMethod('password');
          setInfo('请查看注册确认邮件。已确认的账号可以直接登录。');
        }
      } else {
        const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
        const start = performance.now();
        if (isCode) await auth.verifyEmailCode(address, code);
        else await auth.signIn(address, password);
        if (!reduced && !isCode) await wait(Math.max(0, 1580 - (performance.now() - start)));
        setStatus('success');
        await wait(reduced ? 170 : 720);
        writeScreen('choose', true);
      }
    } catch (caught) {
      if (isCode && /otp_expired|token has expired|invalid.*otp/i.test((caught as Error)?.message + ' ' + (caught as {code?:string})?.code)) {
        setBadCode(true); setCode('');
        requestAnimationFrame(() => form.current?.querySelector<HTMLInputElement>('[name="otp"]')?.focus());
      }
      if (screen === 'signup' && (caught as {status?:number})?.status === 429) cooldown();
      setError(errorMessage(caught));
    } finally { lock.current = false; setStatus('idle'); if (isSignIn) onVerifying(false); }
  }

  const choose = !passwordRecovery && screen === 'choose';
  const title = passwordRecovery ? '设置新密码' : titles[screen];
  const description = passwordRecovery ? '为你的求职账号设置新密码。' : choose ? '登录 Sugar，继续你的求职记录。' :
    screen === 'forgot' ? '输入注册邮箱，接收重置密码邮件。' : screen === 'signup' ? '使用邮箱和密码创建你的求职账号。' :
    screen === 'qq' ? '输入 QQ 号或完整的 QQ 邮箱地址。' :
    screen === 'wechat' ? '使用手机微信扫码，在电脑上登录 Sugar。' :
    screen === '163' ? '输入 163 邮箱账号，或完整的 @163.com 地址。' :
    screen === 'gmail' ? '使用在 Sugar 注册的 Gmail 邮箱登录。' : '使用注册邮箱接收验证码，或输入账号密码。';
  return <main className="sugar-auth">
    <LoginParticleArt>
      <section className="auth-panel" aria-label="账号登录">
        {!choose && !passwordRecovery && <button className="auth-back" type="button" disabled={locked}
          onClick={() => navigate(screen === 'forgot' ? 'email' : 'choose')}><ArrowLeft size={15} aria-hidden/> {screen === 'forgot' ? '返回邮箱登录' : '其他登录方式'}</button>}
        <div className="auth-stage" key={passwordRecovery ? 'recovery' : screen}>
          <header><SugarMark size={42}/><h1>{title}</h1><p>{description}</p></header>
          {choose ? <LoginChoices onRoute={navigate} onSignup={() => navigate('signup')}/> :
            !passwordRecovery && screen === 'wechat' ? <WeChatLoginCard onEmail={() => navigate('email')}/> :
            <form ref={form} onSubmit={submit} noValidate>
              {!passwordRecovery && <EmailField value={email} valid={valid} onChange={updateEmail} qq={screen === 'qq'} netease={screen === '163'} disabled={locked}
                onBlur={() => { if (address !== email) setEmail(address); }} />}
              {isSignIn && <div className="auth-methods" role="group" aria-label="邮箱登录方式">
                {(['code', 'password'] as const).map(m => <button type="button" key={m} disabled={locked} aria-pressed={method === m}
                  onClick={() => { setMethod(m); setError(''); setInfo(''); }}>{m === 'code' ? '邮箱验证码' : '账号密码'}</button>)}
              </div>}
              {isCode ? <>
                {sent && <VerificationCode value={code} onChange={v => { setCode(v); setError(''); setBadCode(false); }} disabled={locked} status={status === 'success' ? 'success' : badCode ? 'error' : 'idle'}/>}
                <button type="button" disabled={locked || remaining > 0 || !valid} className={sent ? 'auth-resend' : 'auth-primary'}
                  onClick={() => void sendCode()}>{sending ? '正在发送…' : remaining ? remaining + ' 秒后可重发' : sent ? '重新发送验证码' : '发送验证码'}</button>
              </> : (screen !== 'forgot' || passwordRecovery) && <>
                <PasswordField key={screen + String(passwordRecovery)} label={passwordRecovery ? '新密码' : '密码'} value={password} onChange={value => { setPassword(value); setError(''); }} disabled={locked} newPassword={passwordRecovery || screen === 'signup'}/>
                {passwordRecovery && <PasswordField label="确认新密码" value={confirmation} onChange={setConfirmation} newPassword disabled={locked}/>}
              </>}
              {error && <p className="auth-message" role="alert">{error}</p>}
              {info && <p className="auth-note" role="status">{info}</p>}
              {isSignIn ? <>
                {(!isCode || sent) && <SlideToSignIn method={method} status={status} disabled={sending || !valid || (isCode ? code.length !== 6 : !password)} onConfirm={() => void submit()}/>}
                <button className="auth-implicit" aria-hidden="true" tabIndex={-1} type="submit">登录</button>
              </> : <button type="submit" className="auth-primary" disabled={locked || (!passwordRecovery && remaining > 0)}>
                {locked ? '处理中…' : passwordRecovery ? '保存新密码' : remaining ? remaining + ' 秒后可重试' : screen === 'signup' ? '注册' : '发送重置邮件'}</button>}
              {isSignIn && method === 'password' && <button type="button" className="auth-forgot" disabled={locked} onClick={() => navigate('forgot')}>忘记密码？</button>}
            </form>}
          {choose && error && <p className="auth-message" role="alert">{error}</p>}
          <GuestFeedback/>
        </div>
      </section>
    </LoginParticleArt>
  </main>;
}
