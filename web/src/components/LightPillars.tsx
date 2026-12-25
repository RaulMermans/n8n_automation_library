'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { categoryHue } from '@/lib/labels';
import { libraryHref } from '@/lib/url-state';

export interface Sector { id: string; label: string; n: number }
interface Pillar extends Sector { x: number; z: number; h: number; hue: number; seed: number }
interface Box { i: number; x: number; top: number; base: number; w: number }

/** Floor positions [x, z], tallest pillars first: x / z is evenly spread, so beams do not stack up on screen. */
const SPOTS: [number, number][] = [
  [0.72, 7.2], [-1.52, 7.6], [2.7, 7.5], [-2.71, 8.2], [4.51, 8.2], [2.02, 8.8], [-0.63, 9],
  [6.26, 9.2], [-4.23, 9.4], [4.61, 9.6], [-2.6, 10], [-0.07, 6.9], [1.94, 6.7], [-2.69, 6.9],
  [4.22, 6.8], [1.63, 9.9], [-1.34, 9.9], [4.25, 10], [7.55, 10.2], [-5.2, 10.4], [0.42, 10.4],
];

/** A soft-edged column of light: bright in the middle, optionally fading towards the top. */
function columnSprite(color: (a: number) => string, fade: boolean) {
  const c = document.createElement('canvas');
  c.width = 96; c.height = 128;
  const g = c.getContext('2d')!;
  const across = g.createLinearGradient(0, 0, 96, 0);
  for (let i = 0; i <= 16; i++) { const d = (i / 16 - 0.5) * 2; across.addColorStop(i / 16, color(Math.max(0, Math.exp(-d * d * 5) - 0.0067))); }
  g.fillStyle = across; g.fillRect(0, 0, 96, 128);
  if (fade) {
    g.globalCompositeOperation = 'destination-in';
    const up = g.createLinearGradient(0, 0, 0, 128);
    up.addColorStop(0, 'rgba(0,0,0,0)'); up.addColorStop(0.5, 'rgba(0,0,0,.3)'); up.addColorStop(1, '#000');
    g.fillStyle = up; g.fillRect(0, 0, 96, 128);
  }
  return c;
}

/**
 * The registry floor: one pillar of light per sector, taller for more workflows. Decorative for assistive technology:
 * the sector list right below carries the same names, numbers and links. Still image under reduced motion.
 */
export function LightPillars({ sectors }: { sectors: Sector[] }) {
  const router = useRouter();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxes = useRef<Box[]>([]);
  const active = useRef(-1);
  const pointer = useRef(0);
  const redraw = useRef<() => void>(() => {});
  const [tip, setTip] = useState<{ i: number; left: number; top: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const g = canvas?.getContext?.('2d');
    if (!canvas || !g || !sectors.length || typeof IntersectionObserver === 'undefined') return;
    const max = Math.max(...sectors.map((s) => s.n));
    const pillars: Pillar[] = [...sectors].sort((a, b) => b.n - a.n).slice(0, SPOTS.length).map((s, i) => ({
      ...s, x: SPOTS[i][0], z: SPOTS[i][1], h: 0.3 + 4.7 * (s.n / max) ** 0.75, hue: categoryHue(s.id), seed: (i * 0.618) % 1,
    }));
    const order = pillars.map((_, i) => i).sort((a, b) => pillars[b].z - pillars[a].z);
    const sprites = new Map<string, { beam: HTMLCanvasElement; haze: HTMLCanvasElement; core: HTMLCanvasElement }>();
    const spriteFor = (hue: number, day: boolean) => {
      const key = `${hue}${day}`;
      let s = sprites.get(key);
      if (!s) {
        const col = (l: number, sat: number) => (a: number) => `hsl(${hue} ${sat}% ${l}% / ${a})`;
        s = day
          ? { beam: columnSprite(col(52, 80), false), haze: columnSprite(col(60, 80), true), core: columnSprite(col(40, 85), false) }
          : { beam: columnSprite(col(60, 100), false), haze: columnSprite(col(58, 100), true), core: columnSprite(col(88, 100), false) };
        sprites.set(key, s);
      }
      return s;
    };
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    let start = 0, frame = 0, visible = false, sway = 0;

    const draw = (now: number) => {
      const W = canvas.clientWidth, H = canvas.clientHeight;
      if (!W || !H) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
      const day = document.documentElement.dataset.theme === 'day';
      const t = still.matches ? 9 : (now - start) / 1000;
      sway += (pointer.current - sway) * (still.matches ? 0 : 0.05);
      const f = Math.min(W * 0.72, H * 1.25), horizon = H * 0.56, cx = W * 0.47, eye = 1.55;
      const px = (x: number, z: number) => cx + ((x - sway * (1 + 6 / z) * 0.35) * f) / z;
      const py = (z: number) => horizon + (eye * f) / z;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      g.clearRect(0, 0, W, H);

      // floor grid, fading into the distance
      g.lineWidth = 1;
      const line = (x1: number, z1: number, x2: number, z2: number, a: number) => {
        g.strokeStyle = day ? `rgba(40,70,120,${a})` : `rgba(110,170,255,${a})`;
        g.beginPath(); g.moveTo(px(x1, z1), py(z1)); g.lineTo(px(x2, z2), py(z2)); g.stroke();
      };
      const near = 2.6, crawl = still.matches ? 0 : (t * 0.25) % 1;
      for (let z = near + 1 - crawl; z < 20; z += 1) line(-16, z, 16, z, Math.max(0, 0.34 - z * 0.016));
      for (let x = -16; x <= 16; x += 1) { line(x, near, x, 9, 0.17); line(x, 9, x, 20, 0.07); }

      g.globalCompositeOperation = day ? 'multiply' : 'lighter';
      const next: Box[] = [];
      for (const i of order) {
        const p = pillars[i], s = spriteFor(p.hue, day), k = f / p.z;
        const grow = 1 - Math.pow(1 - Math.min(1, Math.max(0, (t - 0.1 - i * 0.045) / 1.3)), 4);
        if (grow <= 0) continue;
        const x = px(p.x, p.z), y = py(p.z), tall = p.h * k * grow, w = 0.3 * k, top = y - tall;
        const lit = active.current === i ? 1 : active.current >= 0 ? 0.45 : 0.85;
        const pulse = 0.93 + 0.07 * Math.sin(t * 1.1 + p.seed * 9);
        const put = (sprite: HTMLCanvasElement, wide: number, y0: number, y1: number, a: number) => { g.globalAlpha = Math.min(1, a * lit * pulse); g.drawImage(sprite, x - wide / 2, y0, wide, y1 - y0); };
        put(s.haze, w * 5.5, y - tall * 1.25 - H * 0.2, y, 0.38);           // glow in the air
        put(s.haze, w * 1.1, y - tall - H * 0.55, y, 0.42);                 // the beam carries on into the dark
        put(s.beam, w * 1.5, top, y, 0.62);
        put(s.core, w * 0.42, top, y, 0.95);
        // pool of light and rings on the floor
        g.save(); g.translate(x, y); g.scale(1, 0.24);
        const pool = g.createRadialGradient(0, 0, 0, 0, 0, w * 3.6);
        pool.addColorStop(0, `hsl(${p.hue} 100% ${day ? 60 : 62}% / .6)`); pool.addColorStop(1, `hsl(${p.hue} 100% 60% / 0)`);
        g.globalAlpha = lit * grow; g.fillStyle = pool; g.fillRect(-w * 3.6, -w * 3.6, w * 7.2, w * 7.2);
        g.strokeStyle = `hsl(${p.hue} 100% ${day ? 38 : 72}% / .75)`; g.lineWidth = 1.4;
        g.beginPath(); g.arc(0, 0, w * 1.05, 0, 7); g.stroke();
        g.globalAlpha *= 0.4; g.beginPath(); g.arc(0, 0, w * 1.6, 0, 7); g.stroke();
        g.restore();
        // reflection
        g.save(); g.translate(0, y); g.scale(1, -1);
        g.globalAlpha = 0.24 * lit; g.drawImage(s.haze, x - w, -0, w * 2, Math.min(tall * 0.45, H * 0.3)); g.restore();
        // cap: marks the measured height
        g.globalAlpha = lit * grow; g.fillStyle = `hsl(${p.hue} 100% ${day ? 34 : 86}%)`;
        g.beginPath(); g.ellipse(x, top, w * 0.34, Math.max(1.2, w * 0.09), 0, 0, 7); g.fill();
        put(s.beam, w * 2.4, top - w * 0.12, top + w * 0.12, 0.8);
        g.fillStyle = `hsl(${p.hue} 100% ${day ? 34 : 86}%)`;
        // records rising through the beam
        for (let r = 0; r < 5; r++) {
          const u = (p.seed + r / 5 + t * (0.05 + 0.03 * ((p.seed * 7 + r) % 1))) % 1;
          g.globalAlpha = lit * grow * Math.sin(u * Math.PI) * 0.9;
          const side = ((r * 37 + i * 13) % 10) / 10 - 0.5;
          g.fillRect(x + side * w * 1.5 - w * 0.11, y - tall * u, w * 0.22, Math.max(1.5, w * 0.07));
        }
        next.push({ i, x, top, base: y, w });
      }
      boxes.current = next.reverse(); // nearest first, for pointing
    };
    const loop = (now: number) => { if (!start) start = now; draw(now); frame = visible && !still.matches ? requestAnimationFrame(loop) : 0; };
    const wake = () => { if (!frame) frame = requestAnimationFrame(loop); };
    redraw.current = wake;
    const seen = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) wake(); });
    seen.observe(canvas);
    const sized = new ResizeObserver(wake);
    sized.observe(canvas);
    window.addEventListener('archive-prefs', wake);
    still.addEventListener('change', wake);
    return () => { cancelAnimationFrame(frame); seen.disconnect(); sized.disconnect(); window.removeEventListener('archive-prefs', wake); still.removeEventListener('change', wake); };
  }, [sectors]);

  const ranked = [...sectors].sort((a, b) => b.n - a.n);
  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = e.currentTarget, r = c.getBoundingClientRect();
    const mx = ((e.clientX - r.left) / r.width) * c.clientWidth, my = ((e.clientY - r.top) / r.height) * c.clientHeight;
    pointer.current = (mx / c.clientWidth - 0.5) * 2;
    const hit = boxes.current.find((b) => Math.abs(mx - b.x) < Math.max(12, b.w * 0.7) && my > b.top - 14 && my < b.base + 12);
    if ((hit?.i ?? -1) !== active.current) { active.current = hit?.i ?? -1; redraw.current(); }
    setTip(hit ? { i: hit.i, left: Math.min(Math.max(hit.x, 90), c.clientWidth - 90), top: Math.max(hit.top, 64) } : null);
  };
  const leave = () => { pointer.current = 0; active.current = -1; setTip(null); redraw.current(); };
  const sector = tip ? ranked[tip.i] : undefined;

  return (
    <div className="pillars" aria-hidden="true">
      <canvas ref={canvasRef} style={{ cursor: sector ? 'pointer' : undefined }} onPointerMove={point} onPointerLeave={leave}
        onClick={() => { if (sector) router.push(libraryHref({ category: [sector.id] })); }} />
      {tip && sector && <div className="pillars__tip" style={{ left: tip.left, top: tip.top }}><b>{sector.label}</b><span>{sector.n.toLocaleString('en')} workflows</span></div>}
      <p className="pillars__key">Each pillar is a sector. Taller means more workflows.</p>
    </div>
  );
}
