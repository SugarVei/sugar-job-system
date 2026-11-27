// Lucian UX/UI Prompt #428 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#428
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, MessageSquare, X } from 'lucide-react';
import FeedbackAttachments, { type FeedbackImage } from './FeedbackAttachments';
import './FeedbackDialog.css';

type Stage = 'edit' | 'sending' | 'fold' | 'fly' | 'sent';

function Envelope() {
  return <div className="feedback-envelope" aria-hidden="true">
    <svg className="feedback-pocket" viewBox="0 0 132 90" preserveAspectRatio="none">
      <path d="M0 0 60 48 0 90z M132 0 72 48 132 90z" fill="#F7E6C8"/>
      <path d="M0 90 66 42 132 90z" fill="#FBEDD5"/><path d="M0 90 66 42 132 90" fill="none" stroke="#E2C595"/>
    </svg>
    <svg className="feedback-flap" viewBox="0 0 132 56" preserveAspectRatio="none">
      <path d="M0 0 66 54 132 0z" fill="#F1D9AE"/><path d="M0 0 66 54 132 0" fill="none" stroke="#DDBB84"/>
    </svg>
    <svg className="feedback-seal" viewBox="0 0 20 20">
      <circle cx="10" cy="10" r="9" fill="#E5484D"/><path d="M10 14.2c-2.7-1.7-4-3-4-4.5 0-1 .8-1.8 1.8-1.8.9 0 1.7.5 2.2 1.3.5-.8 1.3-1.3 2.2-1.3 1 0 1.8.8 1.8 1.8 0 1.5-1.3 2.8-4 4.5z" fill="#fff"/>
    </svg>
  </div>;
}

export function GuestFeedback() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="guest-feedback-trigger" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <MessageSquare size={15} aria-hidden="true"/>给作者反馈
    </button>
    {open && <FeedbackDialog onClose={() => setOpen(false)}/>}
  </>;
}

export default function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  const message = useRef<HTMLTextAreaElement>(null);
  const email = useRef<HTMLInputElement>(null);
  const lastSubmission = useRef<{ body: string; id?: string }>();
  const pending = useRef<AbortController | null>(null);
  const [stage, setStage] = useState<Stage>('edit');
  const [images, setImages] = useState<FeedbackImage[]>([]);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [emailFallback, setEmailFallback] = useState(false);
  const [invalid, setInvalid] = useState<'message' | 'email' | null>(null);
  const closedAllowed = stage === 'edit' || stage === 'sent';

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    title.current?.focus({ preventScroll: true });
    return () => { node.close(); pending.current?.abort(); };
  }, []);

  useEffect(() => {
    if (stage === 'sent') done.current?.focus();
    if (stage !== 'fold' && stage !== 'fly') return;
    const timer = window.setTimeout(() => setStage(stage === 'fold' ? 'fly' : 'sent'), stage === 'fold' ? 1400 : 800);
    return () => window.clearTimeout(timer);
  }, [stage]);

  function validationError(field: 'message' | 'email', text: string) {
    setInvalid(field);
    setError(text);
    (field === 'message' ? message : email).current?.focus();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      card.current?.animate([0, -5, 5, -5, 5, 0].map(x => ({ transform: 'translateX(' + x + 'px)' })), { duration: 420 });
    }
  }

  function openMailDraft() {
    const form = message.current?.form;
    if (!form) return;
    const fields = new FormData(form);
    const sender = String(fields.get('name') ?? '').trim();
    const replyTo = String(fields.get('email') ?? '').trim();
    const draft = [String(fields.get('message') ?? '').trim(), sender && '称呼：' + sender, replyTo && '回复邮箱：' + replyTo].filter(Boolean).join('\r\n\r\n');
    window.location.href = 'mailto:18190199757@163.com?subject=' + encodeURIComponent('Sugar 网站反馈') + '&body=' + encodeURIComponent(draft);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || stage !== 'edit' || reading) return;
    setEmailFallback(false);
    const fields = new FormData(event.currentTarget);
    const text = String(fields.get('message') ?? '').trim();
    const replyTo = String(fields.get('email') ?? '').trim();
    if (!text) return validationError('message', '请先写下你的建议。');
    if (replyTo && (!email.current?.validity.valid || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replyTo))) {
      return validationError('email', '请检查回复邮箱，或留空后发送。');
    }
    setInvalid(null);
    setError('');
    const payload = { name: String(fields.get('name') ?? '').trim(), email: replyTo, message: text,
      images: images.map(image => ({ name: image.name, contentType: image.contentType, content: image.dataUrl.slice(image.dataUrl.indexOf(',') + 1) })) };
    const body = JSON.stringify(payload);
    if (lastSubmission.current?.body !== body) lastSubmission.current = { body, id: globalThis.crypto?.randomUUID?.() };
    const controller = new AbortController();
    pending.current = controller;
    setStage('sending');
    const timeout = window.setTimeout(() => controller.abort(), 35_000);
    try {
      const response = await fetch('/api/feedback', {
        method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({ ...payload, submissionId: lastSubmission.current.id }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.ok !== true) {
        setEmailFallback(response.status >= 500 || response.status === 404 || response.status === 405 || (response.ok && !data));
        const fallback = response.status === 413 ? '图片太大，请移除部分图片后重试。' : '发送服务暂时不可用，请稍后重试。';
        throw new Error(typeof data?.error === 'string' ? data.error : fallback);
      }
      if (!dialog.current?.open) return;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) setStage('sent');
      else {
        const panel = card.current!;
        panel.style.height = panel.getBoundingClientRect().height + 'px';
        panel.getBoundingClientRect();
        setStage('fold');
      }
    } catch (cause) {
      if (!dialog.current?.open) return;
      if (cause instanceof TypeError || controller.signal.aborted) setEmailFallback(true);
      const detail = cause instanceof Error && cause.name === 'Error' ? cause.message : '未能确认发送结果，请检查网络后重试。';
      setError(detail); setStage('edit');
    } finally {
      window.clearTimeout(timeout);
      pending.current = null;
    }
  }

  return createPortal(<dialog className="feedback-dialog" ref={dialog} aria-label="给作者反馈"
    onCancel={event => { event.preventDefault(); if (closedAllowed) onClose(); }}
    onClick={event => { if (closedAllowed && event.target === event.currentTarget) onClose(); }}>
    {stage === 'sent' ? <section className="feedback-sent" role="status">
      <span className="feedback-sent-icon"><Check size={24}/></span>
      <h2>反馈已发送</h2><p>谢谢你花时间写下建议。</p>
      <button type="button" ref={done} className="feedback-submit" onClick={onClose}>完成</button>
    </section> : <div ref={card} className={'feedback-card feedback-' + stage}>
      <form noValidate onSubmit={submit} onChange={() => { if (invalid) { setInvalid(null); setError(''); } }}>
        <header><h2 ref={title} tabIndex={-1}>给作者反馈</h2>
          <button type="button" aria-label="关闭反馈" className="feedback-close" disabled={!closedAllowed} onClick={onClose}><X size={18}/></button></header>
        <fieldset disabled={stage !== 'edit'}>
          <label>你的建议<textarea name="message" ref={message} required maxLength={4000} aria-invalid={invalid === 'message'}
            placeholder="哪个页面或操作可以做得更好？"/></label>
          <div className="feedback-contact">
            <label><span>称呼 <small>选填</small></span><input name="name" autoComplete="name" maxLength={80} placeholder="怎么称呼你"/></label>
            <label><span>回复邮箱 <small>选填</small></span><input name="email" type="email" ref={email} aria-invalid={invalid === 'email'}
              autoComplete="email" maxLength={254} placeholder="you@example.com"/></label>
          </div>
          <FeedbackAttachments images={images} onChange={setImages} onReading={setReading} isReading={reading} disabled={stage !== 'edit'}/>
        </fieldset>
        {error && <p role="alert" className="feedback-error">{error}</p>}
        {emailFallback && <div className="feedback-mail-fallback">
          <button type="button" onClick={openMailDraft}>用自己的邮箱发送</button>
          <p>打开邮件草稿后，请在邮箱中点击发送。{images.length > 0 && '请在草稿中重新添加截图附件。'}</p>
          <p>使用网页版邮箱时，可复制收件地址 <span className="feedback-recipient">18190199757@163.com</span>。</p>
        </div>}
        <button className="feedback-submit" disabled={stage !== 'edit' || reading} aria-busy={stage === 'sending'} type="submit">
          {stage === 'sending' ? '正在发送…' : '发送反馈'}
        </button>
      </form>
      <Envelope/>
    </div>}
  </dialog>, document.body);
}
