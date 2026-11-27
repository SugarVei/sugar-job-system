// Lucian UX/UI Prompt #434 and #406 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import './LoginFields.css';

interface FieldProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
}

interface EmailFieldProps extends FieldProps {
  valid: boolean;
  qq?: boolean;
  netease?: boolean;
  onBlur?: (value: string) => void;
}

export function EmailField({ value, valid, onChange, disabled, autoFocus, qq, netease, onBlur }: EmailFieldProps) {
  const id = useId();
  const [checked, setChecked] = useState<string | null>(null);
  useEffect(() => {
    const quiet = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => setChecked(value), quiet ? 300 : 800);
    return () => window.clearTimeout(timer);
  }, [value]);

  const email = value.trim();
  const state = checked !== value || !email ? 'idle' : valid ? 'ok' : 'error';
  const message = state === 'ok' ? '邮箱格式正确' : state === 'error' ? (netease ? '请输入有效的 @163.com 邮箱' : '请输入完整的邮箱地址') : '';

  return (
    <div className="u434" data-state={state}>
      <label htmlFor={id}>{qq ? 'QQ 邮箱' : netease ? '163 邮箱' : '邮箱'}</label>
      <div className="u434-field">
        <input id={id} type="email" name="email" inputMode="email" autoComplete="email"
          autoCapitalize="none" spellCheck={false} value={value} disabled={disabled} autoFocus={autoFocus}
          placeholder={qq ? '123456789@qq.com' : netease ? 'you@163.com' : 'you@example.com'}
          aria-invalid={state === 'error'} aria-describedby={id + '-hint'}
          onChange={event => { setChecked(null); onChange(event.target.value); }}
          onBlur={event => { setChecked(event.target.value); onBlur?.(event.target.value); }} />
        <span className="u434-icons" aria-hidden="true">
          <svg className="u434-valid" viewBox="0 0 24 24"><path d="m5.5 12.5 4 4 9-9.5" /></svg>
          <svg className="u434-invalid" viewBox="0 0 24 24"><path d="M12 6.5v7m0 4h.01" /></svg>
        </span>
      </div>
      <p className="u434-hint" id={id + '-hint'} aria-live="polite"><span key={state}>{message}</span></p>
    </div>
  );
}

interface CodeProps extends FieldProps {
  status?: 'idle' | 'error' | 'success';
}

const codeLength = 6;
function digits(text: string) {
  return text.normalize('NFKC').replace(/\D/g, '');
}

export function VerificationCode({ value, onChange, disabled, autoFocus, status = 'idle' }: CodeProps) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [cursor, setCursor] = useState(0);
  const [focused, setFocused] = useState(false);

  return (
    <div className="u406" data-state={status} data-busy={disabled && status === 'idle' || undefined}>
      <label htmlFor={id}>六位验证码</label>
      <div className="u406-track">
        <div className="u406-boxes" aria-hidden="true">
          {Array.from({ length: codeLength }, (_, index) => (
            <div key={index} className="u406-box" data-filled={!!value[index]}
              data-current={focused && cursor === index}
              style={{ '--i': index, '--merge': 2.5 - index, '--delay': Math.abs(2.5 - index) * 2 } as CSSProperties}>
              <span key={value[index]}>{value[index]}</span>
            </div>
          ))}
        </div>
        <input id={id} ref={inputRef} name="otp" type="text" className="u406-native"
          inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" spellCheck={false}
          autoFocus={autoFocus} disabled={disabled || status === 'success'} value={value}
          aria-invalid={status === 'error'} aria-describedby={id + '-status'}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          onSelect={event => setCursor(Math.min(5, event.currentTarget.selectionStart ?? value.length))}
          onClick={event => {
            if (!event.detail) return;
            const input = event.currentTarget;
            const rect = input.getBoundingClientRect();
            const cell = Math.floor((event.clientX - rect.left) * codeLength / rect.width);
            const at = Math.max(0, Math.min(5, cell, value.length));
            input.setSelectionRange(at, Math.min(at + 1, value.length));
            setCursor(at);
          }}
          onChange={event => {
            const input = event.currentTarget;
            const next = digits(input.value).slice(0, codeLength);
            onChange(next);
            setCursor(Math.min(5, digits(input.value.slice(0, input.selectionStart ?? next.length)).length));
          }}
          onPaste={event => {
            const input = event.currentTarget;
            const pasted = digits(event.clipboardData.getData('text'));
            event.preventDefault();
            if (!pasted) return;
            const start = pasted.length >= codeLength ? 0 : input.selectionStart ?? value.length;
            const end = pasted.length >= codeLength ? value.length : input.selectionEnd ?? start;
            const next = (value.slice(0, start) + pasted + value.slice(end)).slice(0, codeLength);
            const caret = Math.min(next.length, start + pasted.length);
            onChange(next);
            requestAnimationFrame(() => inputRef.current?.setSelectionRange(caret, caret));
            setCursor(Math.min(5, caret));
          }}
        />
        <svg className="u406-check" viewBox="0 0 60 60" aria-hidden="true">
          <circle cx="30" cy="30" r="29"/><path d="M18 30.5l8 8L42.5 22"/>
        </svg>
      </div>
      <span className="u406-live" id={id + '-status'} role="status">{status === 'success' ? '验证码已验证' : ''}</span>
    </div>
  );
}
