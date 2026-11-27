import { useEffect, useRef, type ReactNode } from 'react';
import './LoginParticleArt.css';

// Adapted from Bencho's Particles by Lorenzo Cabra, MIT. See public/licenses/bencho-particles.txt.
type Point = { x: number; y: number };
type Dot = Point & { home: Point; vx: number; vy: number };
type Shape = 'circle' | 'square' | 'flower';
const shapes: Shape[] = ['circle', 'square', 'flower'];
const count = 720;
const tau = Math.PI * 2;
const layouts = new Map<Shape, Point[]>();

function layout(shape: Shape) {
  const cached = layouts.get(shape);
  if (cached) return cached;

  const path = new Path2D();
  let area: number;
  if (shape === 'circle') {
    path.arc(0, 0, 150, 0, tau);
    area = Math.PI * 150 ** 2;
  } else if (shape === 'square') {
    path.roundRect(-140, -140, 280, 280, 36);
    area = 280 ** 2 - (4 - Math.PI) * 36 ** 2;
  } else {
    for (let petal = 0; petal < 5; petal++) {
      const angle = petal * tau / 5 - Math.PI / 2;
      const x = Math.cos(angle) * 104;
      const y = Math.sin(angle) * 104 + 8;
      path.moveTo(x + 60, y);
      path.arc(x, y, 60, 0, tau);
    }
    path.moveTo(58, 8);
    path.arc(0, 8, 58, 0, tau);
    area = 65_000;
  }
  const context = document.createElement('canvas').getContext('2d')!;
  const points: Point[] = [];
  const spacing = Math.sqrt(2 * area / (Math.sqrt(3) * count));
  const rowHeight = spacing * Math.sqrt(3) / 2;
  for (let row = 0, y = -180; y <= 180; row++, y += rowHeight) {
    for (let x = -180 + (row % 2) * spacing / 2; x <= 180; x += spacing) {
      if (context.isPointInPath(path, x, y)) points.push({ x, y });
    }
  }
  const ordered = Array.from({ length: count }, (_, i) => points[Math.floor(i * points.length / count)])
    .sort((a, b) => Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x));
  layouts.set(shape, ordered);
  return ordered;
}

export default function LoginParticleArt({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const stage = stageRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context || !stage) return;

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const colors = window.matchMedia('(prefers-color-scheme: dark)');
    const compact = window.matchMedia('(max-width: 740px)');
    let shape = 0;
    const dots: Dot[] = layout(shapes[shape]).map(home => ({ ...home, home, vx: 0, vy: 0 }));
    let pointer: Point | null = null;
    let frame = 0, lastTime = 0;
    let width = 0, height = 0, scale = 1, dpr = 1, cx = 0, cy = 0;

    function draw() {
      if (!context || !canvas) return;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      context.translate(cx, cy);
      context.scale(scale, scale);
      context.fillStyle = getComputedStyle(canvas).color;
      context.beginPath();
      for (const d of dots) {
        const speed = Math.hypot(d.vx, d.vy);
        const stretch = Math.min(2.6, 1 + speed * .12);
        const radius = 1.9;
        const angle = speed < .3 ? 0 : Math.atan2(d.vy, d.vx);
        context.moveTo(d.x + Math.cos(angle) * radius * stretch, d.y + Math.sin(angle) * radius * stretch);
        context.ellipse(d.x, d.y, radius * stretch, radius / Math.sqrt(stretch), angle, 0, tau);
      }
      context.fill();
    }
    function resize() {
      if (!canvas || !stage) return;
      const rect = canvas.getBoundingClientRect();
      const anchor = stage.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      scale = compact.matches
        ? Math.min(anchor.width / 400, anchor.height / 340)
        : Math.min(anchor.width / 455, anchor.height / 450);
      cx = anchor.left - rect.left + anchor.width * (compact.matches ? .75 : .5);
      cy = anchor.top - rect.top + anchor.height * (compact.matches ? .5 : .47);
      draw();
    }
    function stop() {
      cancelAnimationFrame(frame);
      frame = 0;
      lastTime = 0;
      pointer = null;
    }
    function tick(time: number) {
      frame = 0;
      if (document.hidden || motion.matches) return;
      const dt = lastTime ? Math.min((time - lastTime) / (1000 / 60), 2) : 1;
      lastTime = time;
      const damping = .84 ** dt;
      let moving = false;
      for (const d of dots) {
        const prevX = d.x, prevY = d.y;
        if (pointer) {
          const dx = d.x - pointer.x, dy = d.y - pointer.y;
          const distance = Math.hypot(dx, dy);
          if (distance < 80 && distance > .01) {
            const push = (1 - distance / 80) ** 2 * 6.6 * dt / distance;
            d.vx += dx * push;
            d.vy += dy * push;
          }
        }
        d.vx = (d.vx + (d.home.x - d.x) * .05 * dt) * damping;
        d.vy = (d.vy + (d.home.y - d.y) * .05 * dt) * damping;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        if (Math.abs(d.x - prevX) + Math.abs(d.y - prevY) > .015) moving = true;
      }
      draw();
      if (moving) frame = requestAnimationFrame(tick);
      else lastTime = 0;
    }
    function wake() {
      if (!frame && !motion.matches && !document.hidden) frame = requestAnimationFrame(tick);
    }
    function location(event: PointerEvent): Point {
      const rect = canvas!.getBoundingClientRect();
      return { x: (event.clientX - rect.left - cx) / scale, y: (event.clientY - rect.top - cy) / scale };
    }
    function move(event: PointerEvent) {
      if (event.pointerType === 'touch' || motion.matches) return;
      pointer = location(event);
      wake();
    }
    function leave() {
      if (!pointer) return;
      pointer = null;
      wake();
    }
    function press(event: PointerEvent) {
      if (!event.isPrimary || event.button !== 0 || motion.matches) return;
      const point = location(event);
      shape = (shape + 1) % shapes.length;
      const homes = layout(shapes[shape]);
      dots.forEach((d, i) => {
        d.home = homes[i];
        const dx = d.x - point.x, dy = d.y - point.y;
        const distance = Math.hypot(dx, dy);
        if (distance > .01 && distance < 200) {
          const impulse = (1 - distance / 200) * 33.6 / distance;
          d.vx += dx * impulse;
          d.vy += dy * impulse;
        }
      });
      wake();
    }
    function reset() {
      stop();
      for (const d of dots) {
        d.x = d.home.x; d.y = d.home.y; d.vx = 0; d.vy = 0;
      }
      if (!document.hidden) draw();
    }
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    observer.observe(stage);
    if (stage.parentElement) observer.observe(stage.parentElement);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerleave', leave);
    canvas.addEventListener('pointercancel', leave);
    canvas.addEventListener('pointerdown', press);
    document.addEventListener('visibilitychange', reset);
    motion.addEventListener('change', reset);
    colors.addEventListener('change', draw);
    compact.addEventListener('change', resize);
    return () => {
      stop();
      observer.disconnect();
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerleave', leave);
      canvas.removeEventListener('pointercancel', leave);
      canvas.removeEventListener('pointerdown', press);
      document.removeEventListener('visibilitychange', reset);
      motion.removeEventListener('change', reset);
      colors.removeEventListener('change', draw);
      compact.removeEventListener('change', resize);
    };
  }, []);
  return <>
    <canvas ref={ref} className="auth-particle-canvas" aria-hidden="true" />
    <div className="auth-shell auth-particle-shell">
      <aside ref={stageRef} className="auth-particle-stage" aria-hidden="true">
        <div className="auth-particle-signature">
          <strong>Sugar<span>.</span></strong>
          <span>让求职更有节奏</span>
        </div>
      </aside>
      {children}
    </div>
  </>;
}
