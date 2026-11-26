// Lucian UX/UI Prompt #462 & #407 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import './SlideToSignIn.css';

interface Props {
  onConfirm: () => void;
  status: 'idle' | 'busy' | 'success';
  disabled?: boolean;
  method: 'password' | 'code';
}

const ridges = [
  'M28 37v-6a4 4 0 0 1 8 0v3.5c0 3-.6 5.8-1.8 8.3',
  'M22 46V31a10 10 0 0 1 20 0v2.5c0 5.6-1.1 10.6-3.2 15',
  'M16 41V31a16 16 0 0 1 32 0v1.5',
  'M47.8 38.5c-.4 4.6-1.5 8.8-3.2 12.6',
  'M10 36v-5a22 22 0 0 1 36.6-16.4',
  'M51.2 20.4A22 22 0 0 1 54 31v5',
];

function FingerScan() {
  const id = useId().replace(/:/g, '');
  const paths = ridges.map((d, index) => <path key={d} d={d} pathLength="1" style={{ animationDelay: `${150 + index * 70}ms` }} />);
  return <svg className="sign-slide__finger" viewBox="0 0 64 64" aria-hidden="true">
    <defs>
      <clipPath id={id + '-clip'}><rect className="sign-slide__scan-mask" width="64" height="66" /></clipPath>
      <linearGradient id={id + '-light'} x1="0" x2="0" y1="0" y2="1"><stop stopColor="currentColor" stopOpacity="0" /><stop offset="1" stopColor="currentColor" stopOpacity=".24" /></linearGradient>
    </defs>
    <g className="sign-slide__ridges">{paths}</g>
    <g className="sign-slide__ridges sign-slide__lit" clipPath={`url(#${id}-clip)`}>{paths}</g>
    <g className="sign-slide__beam"><rect x="4" y="-14" width="56" height="14" fill={`url(#${id}-light)`} /><rect x="4" y="-1" width="56" height="2" rx="1" fill="currentColor" /></g>
  </svg>;
}

interface Drag {
  id: number;
  origin: number;
  travel: number;
  latestX: number;
  latestTime: number;
  velocity: number;
}

export default function SlideToSignIn({ onConfirm, status, disabled = false, method }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const keyboardReset = useRef<number>();
  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);
  const hintId = useId();
  const locked = disabled || status !== 'idle';
  const percentage = status === 'idle' ? Math.round(progress * 100) : 100;
  const message = status === 'busy' ? (method === 'password' ? '正在验证密码' : '正在验证邮箱验证码') : status === 'success' ? '登录成功' : '';

  useEffect(() => () => window.clearTimeout(keyboardReset.current), []);

  function resetPosition() {
    window.clearTimeout(keyboardReset.current);
    drag.current = null;
    setDragging(false);
    setProgress(0);
  }

  function finish() {
    resetPosition();
    if (!locked) onConfirm();
  }

  function startDrag(event: PointerEvent<HTMLButtonElement>) {
    if (locked || !event.isPrimary || event.button !== 0 || !track.current || drag.current) return;
    const travel = track.current.clientWidth - event.currentTarget.offsetWidth - 8;
    if (travel <= 0) return;
    window.clearTimeout(keyboardReset.current);
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      id: event.pointerId, origin: event.clientX - progress * travel,
      travel, latestX: event.clientX, latestTime: event.timeStamp, velocity: 0,
    };
    setDragging(true);
  }

  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const gesture = drag.current;
    if (!gesture || event.pointerId !== gesture.id) return;
    if (locked) { resetPosition(); return; }
    const elapsed = Math.max(1, event.timeStamp - gesture.latestTime);
    gesture.velocity = gesture.velocity * 0.6 + (event.clientX - gesture.latestX) / elapsed * 0.4;
    gesture.latestX = event.clientX;
    gesture.latestTime = event.timeStamp;
    const fraction = (event.clientX - gesture.origin) / gesture.travel;
    if (fraction >= 1) finish();
    else setProgress(Math.max(0, fraction));
  }

  function endDrag(event: PointerEvent<HTMLButtonElement>) {
    const gesture = drag.current;
    if (!gesture || event.pointerId !== gesture.id) return;
    const distance = event.clientX - gesture.origin;
    const flick = event.timeStamp - gesture.latestTime < 100 ? gesture.velocity * 160 : 0;
    if (distance >= gesture.travel * 0.55 && distance + flick >= gesture.travel * 0.9) finish();
    else resetPosition();
  }

  function handleKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (locked) return;
    let next = progress;
    switch (event.key) {
      case 'Enter': case ' ': case 'End': next = 1; break;
      case 'ArrowRight': case 'ArrowUp': next += 0.25; break;
      case 'ArrowLeft': case 'ArrowDown': next = Math.max(0, next - 0.25); break;
      case 'Home': next = 0; break;
      default: return;
    }
    event.preventDefault();
    if (event.repeat) return;
    if (next >= 1) finish();
    else {
      setProgress(next);
      window.clearTimeout(keyboardReset.current);
      keyboardReset.current = window.setTimeout(resetPosition, 1600);
    }
  }

  return <div className="sign-slide" data-status={status} data-method={method} data-dragging={dragging} data-disabled={disabled && status === 'idle'} style={{ '--slide-progress': percentage / 100 } as CSSProperties}>
    <div ref={track} className="sign-slide__track">
      <span className="sign-slide__fill" aria-hidden="true" />
      <span className="sign-slide__label" aria-hidden="true">向右滑动登录</span>
      <span className="sign-slide__result" aria-hidden="true">{message}</span>
      <button type="button" role="slider" className="sign-slide__thumb" aria-label="滑动登录" aria-describedby={hintId}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentage} aria-valuetext={message || `${percentage}%`} aria-disabled={locked}
        onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag}
        onPointerCancel={resetPosition} onLostPointerCapture={() => { if (drag.current) resetPosition(); }}
        onKeyDown={handleKey} onClick={(event) => { if (event.detail === 0) finish(); }}>
        <svg className="sign-slide__arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /><path d="m3 7 5 5-5 5" opacity=".45" /></svg>
        {method === 'password' && <FingerScan />}
        <span className="sign-slide__spinner" aria-hidden="true" />
        <svg className="sign-slide__check" viewBox="0 0 24 24" aria-hidden="true"><path d="m5.5 12.5 4.5 4.5 8.5-9.5" /></svg>
      </button>
      <span className="sign-slide__ring" aria-hidden="true" />
    </div>
    <span id={hintId} className="sign-slide__sr">向右拖动，或按回车键确认登录。</span>
    <span role="status" className="sign-slide__sr">{message}</span>
  </div>;
}
