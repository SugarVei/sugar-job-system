import { useEffect, useRef, type ReactNode } from 'react';
import EmojiRings from '../EmojiRings';
import './LoginParticleArt.css';

// Adapted from Bencho's Particles by Lorenzo Cabra, MIT. See public/licenses/bencho-particles.txt.
type Point = { x: number; y: number };
type Dot = Point & { homeX: number; homeY: number; vx: number; vy: number };
const tau = Math.PI * 2;

export default function LoginParticleArt({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const theme = window.matchMedia('(prefers-color-scheme: dark)');
    let dots: Dot[] = [];
    const active = new Set<Dot>();
    let pointer: Point | null = null;
    let width = 0, height = 0, dpr = 1;
    let frame = 0, lastTime = 0;

    function draw(left = 0, top = 0, right = width, bottom = height) {
      if (!context) return;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.save();
      context.beginPath();
      context.rect(left, top, right - left, bottom - top);
      context.clip();
      context.clearRect(left, top, right - left, bottom - top);
      context.beginPath();
      for (const d of dots) {
        if (d.x < left - 6 || d.x > right + 6 || d.y < top - 6 || d.y > bottom + 6) continue;
        const radius = 2.55;
        if (active.has(d)) {
          const angle = Math.atan2(d.vy, d.vx);
          const stretch = Math.min(2.2, 1 + Math.hypot(d.vx, d.vy) * .1);
          context.moveTo(d.x + Math.cos(angle) * radius * stretch, d.y + Math.sin(angle) * radius * stretch);
          context.ellipse(d.x, d.y, radius * stretch, radius / Math.sqrt(stretch), angle, 0, tau);
        } else {
          context.moveTo(d.x + radius, d.y);
          context.arc(d.x, d.y, radius, 0, tau);
        }
      }
      context.fill();
      context.restore();
    }

    function setColor() {
      if (!context || !canvas) return;
      context.fillStyle = getComputedStyle(canvas).color;
      draw();
    }

    function stop() {
      cancelAnimationFrame(frame);
      frame = 0;
      lastTime = 0;
      pointer = null;
      for (const d of active) {
        d.x = d.homeX; d.y = d.homeY;
        d.vx = 0; d.vy = 0;
      }
      active.clear();
    }

    function resize() {
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const pixelRatio = Math.min(2, window.devicePixelRatio || 1);
      if (!rect.width || !rect.height || (rect.width === width && rect.height === height && pixelRatio === dpr)) return;
      stop();
      width = rect.width;
      height = rect.height;
      dpr = pixelRatio;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      const step = Math.max(19, Math.sqrt(width * height / 5000));
      const rowStep = step * Math.sqrt(3) / 2;
      dots = [];
      for (let row = 0; row * rowStep < height + rowStep; row++) {
        const y = row * rowStep;
        for (let x = (row % 2) * step / 2; x < width + step; x += step) {
          dots.push({ x, y, homeX: x, homeY: y, vx: 0, vy: 0 });
        }
      }
      setColor();
    }

    function tick(time: number) {
      frame = 0;
      const dt = lastTime ? Math.min((time - lastTime) / (1000 / 60), 2) : 1;
      lastTime = time;
      const damping = .83 ** dt;
      let moving = false;
      // Repaint only the part of the grid touched by this interaction.
      let left = width, top = height, right = 0, bottom = 0;
      for (const d of active) {
        const prevX = d.x, prevY = d.y;
        if (pointer) {
          const dx = d.x - pointer.x, dy = d.y - pointer.y;
          const distance = Math.hypot(dx, dy);
          if (distance < 94 && distance > .01) {
            const push = (1 - distance / 94) ** 2 * 8 * dt / distance;
            d.vx += dx * push;
            d.vy += dy * push;
          }
        }
        d.vx = (d.vx + (d.homeX - d.x) * .055 * dt) * damping;
        d.vy = (d.vy + (d.homeY - d.y) * .055 * dt) * damping;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        if (Math.abs(d.x - prevX) + Math.abs(d.y - prevY) > .012) moving = true;
        if (Math.abs(d.x - d.homeX) + Math.abs(d.y - d.homeY) + Math.abs(d.vx) + Math.abs(d.vy) < .08) {
          d.x = d.homeX; d.y = d.homeY; d.vx = 0; d.vy = 0;
          active.delete(d);
        }
        left = Math.min(left, prevX, d.x); right = Math.max(right, prevX, d.x);
        top = Math.min(top, prevY, d.y); bottom = Math.max(bottom, prevY, d.y);
      }
      if (left <= right && top <= bottom) draw(Math.floor(left) - 7, Math.floor(top) - 7, Math.ceil(right) + 7, Math.ceil(bottom) + 7);
      if (moving || (!pointer && active.size)) frame = requestAnimationFrame(tick);
      else lastTime = 0;
    }

    function wake() {
      if (!frame && active.size && !motion.matches && !document.hidden) frame = requestAnimationFrame(tick);
    }

    function location(event: PointerEvent): Point {
      const rect = canvas!.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }

    function move(event: PointerEvent) {
      if (!event.isPrimary || motion.matches || document.hidden) return;
      pointer = location(event);
      const { x, y } = pointer;
      for (const d of dots) {
        if (Math.abs(d.x - x) <= 94 && Math.abs(d.y - y) <= 94) active.add(d);
      }
      wake();
    }

    function leave() {
      pointer = null;
      wake();
    }

    function release(event: PointerEvent) {
      if (event.pointerType !== 'mouse') leave();
    }

    function press(event: PointerEvent) {
      if (!event.isPrimary || event.button !== 0 || motion.matches || document.hidden) return;
      const point = location(event);
      for (const d of dots) {
        const dx = d.x - point.x, dy = d.y - point.y;
        const distance = Math.hypot(dx, dy);
        if (distance > .01 && distance < 158) {
          const impulse = (1 - distance / 158) * 27 / distance;
          d.vx += dx * impulse;
          d.vy += dy * impulse;
          active.add(d);
        }
      }
      wake();
    }

    function reset() {
      stop();
      if (!document.hidden) draw();
    }

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    canvas.addEventListener('pointermove', move, { passive: true });
    canvas.addEventListener('pointerleave', leave);
    canvas.addEventListener('pointercancel', leave);
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointerdown', press, { passive: true });
    document.addEventListener('visibilitychange', reset);
    motion.addEventListener('change', reset);
    theme.addEventListener('change', setColor);
    return () => {
      stop();
      observer.disconnect();
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerleave', leave);
      canvas.removeEventListener('pointercancel', leave);
      canvas.removeEventListener('pointerup', release);
      canvas.removeEventListener('pointerdown', press);
      document.removeEventListener('visibilitychange', reset);
      motion.removeEventListener('change', reset);
      theme.removeEventListener('change', setColor);
    };
  }, []);

  return <>
    <canvas ref={ref} className="auth-particle-canvas" aria-hidden="true" />
    <div className="auth-shell auth-particle-shell">
      <aside className="auth-art" aria-hidden="true"><EmojiRings /></aside>
      {children}
    </div>
  </>;
}
