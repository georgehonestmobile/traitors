/**
 * Canvas smoke for the end-game screen: wisps of tinted smoke that billow out from a point and fill the
 * screen, then thin away. Also a slow fog for the background.
 *
 * Each puff is a stretched, rotated wisp (not a round cloud), drawn from one of several random textures,
 * and drifts with a slow curl, so the smoke reads as smoke rather than as rounded blobs.
 */

type Puff = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  grow: number;
  /** Stretch: wisps are wider than they are tall. */
  sx: number;
  sy: number;
  rot: number;
  vr: number;
  /** Curl: a slow sideways sway. */
  phase: number;
  sway: number;
  alpha: number;
  peak: number;
  born: number;
  life: number;
  tex: HTMLCanvasElement;
};

const VARIANTS = 5;
const textures = new Map<string, HTMLCanvasElement[]>();

/** A wisp: many small soft blobs scattered along a wavy band, with a ragged, uneven edge. */
function makeWisp(color: string) {
  const w = 256;
  const h = 160;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const bend = (Math.random() - 0.5) * 0.6;
  const wave = 1 + Math.random() * 2;
  for (let i = 0; i < 140; i++) {
    const t = Math.random();
    // Thicker in the middle, tapering at the ends.
    const thick = Math.sin(Math.PI * t) * (0.18 + Math.random() * 0.2);
    const x = w * (0.08 + t * 0.84);
    const y = h * (0.5 + bend * (t - 0.5) + Math.sin(t * Math.PI * wave) * 0.12 + (Math.random() - 0.5) * thick);
    const r = h * (0.05 + Math.random() * 0.16) * (0.4 + Math.sin(Math.PI * t));
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    const a = 0.05 + Math.random() * 0.12;
    grad.addColorStop(0, `rgba(255,255,255,${a})`);
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  g.globalCompositeOperation = "source-atop";
  g.fillStyle = color;
  g.fillRect(0, 0, w, h);
  return c;
}

function wisp(color: string) {
  let list = textures.get(color);
  if (!list) {
    list = Array.from({ length: VARIANTS }, () => makeWisp(color));
    textures.set(color, list);
  }
  return list[Math.floor(Math.random() * list.length)];
}

export class SmokeLayer {
  private ctx: CanvasRenderingContext2D;
  private puffs: Puff[] = [];
  private raf = 0;
  private running = false;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d")!;
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(window.innerWidth * dpr);
    this.canvas.height = Math.floor(window.innerHeight * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** Billow from (x, y) until the screen is full; `duration` ms of emitting. */
  burst(x: number, y: number, colors: string[], opts: { duration?: number; count?: number; speed?: number; life?: number } = {}) {
    const now = performance.now();
    const duration = opts.duration ?? 1800;
    const count = opts.count ?? 320;
    const speed = opts.speed ?? 1;
    const diag = Math.hypot(window.innerWidth, window.innerHeight);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.25 + Math.random() * 0.9) * speed * (diag / 1400);
      this.puffs.push({
        x: x + (Math.random() - 0.5) * 60,
        y: y + (Math.random() - 0.5) * 60,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - 0.1,
        size: 120 + Math.random() * 180,
        grow: 0.4 + Math.random() * 0.7,
        sx: 1.3 + Math.random() * 1.3,
        sy: 0.55 + Math.random() * 0.45,
        // Roughly along the direction of travel, so wisps stream outwards.
        rot: a + (Math.random() - 0.5) * 1.2,
        vr: (Math.random() - 0.5) * 0.003,
        phase: Math.random() * Math.PI * 2,
        sway: 0.15 + Math.random() * 0.35,
        alpha: 0,
        peak: 0.45 + Math.random() * 0.45,
        born: now + (i / count) * duration,
        life: (opts.life ?? 4600) + Math.random() * 2000,
        tex: wisp(colors[i % colors.length]),
      });
    }
    this.start();
  }

  /** A slow drifting fog across the whole screen (background). */
  fog(color: string, count = 30) {
    const now = performance.now();
    for (let i = 0; i < count; i++) {
      this.puffs.push({
        x: Math.random() * window.innerWidth,
        y: window.innerHeight * (0.35 + Math.random() * 0.75),
        vx: (Math.random() - 0.5) * 0.12,
        vy: -0.02 - Math.random() * 0.04,
        size: 360 + Math.random() * 420,
        grow: 0.04,
        sx: 1.6 + Math.random(),
        sy: 0.6 + Math.random() * 0.3,
        rot: (Math.random() - 0.5) * 0.5,
        vr: (Math.random() - 0.5) * 0.0004,
        phase: Math.random() * Math.PI * 2,
        sway: 0.1,
        alpha: 0,
        peak: 0.4 + Math.random() * 0.3,
        born: now - Math.random() * 20000,
        life: 40000 + Math.random() * 30000,
        tex: wisp(color),
      });
    }
    this.start();
  }

  private start() {
    if (this.running) return;
    this.running = true;
    const tick = () => {
      this.draw();
      if (this.puffs.length) this.raf = requestAnimationFrame(tick);
      else {
        this.running = false;
        this.ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      }
    };
    this.raf = requestAnimationFrame(tick);
  }

  private draw() {
    const now = performance.now();
    const { ctx } = this;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    const keep: Puff[] = [];
    for (const p of this.puffs) {
      const age = now - p.born;
      if (age < 0) {
        keep.push(p);
        continue;
      }
      if (age > p.life) continue;
      keep.push(p);
      const t = age / p.life;
      // Fade in fast, hang, fade out slowly.
      p.alpha = p.peak * (t < 0.15 ? t / 0.15 : t > 0.55 ? Math.max(0, 1 - (t - 0.55) / 0.45) : 1);
      const curl = Math.sin(age / 900 + p.phase) * p.sway;
      p.x += (p.vx + Math.cos(p.rot + Math.PI / 2) * curl * 0.3) * 16;
      p.y += (p.vy + Math.sin(p.rot + Math.PI / 2) * curl * 0.3) * 16;
      p.vx *= 0.985;
      p.vy *= 0.985;
      p.size += p.grow * 16 * 0.6;
      p.rot += p.vr * 16;
      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      const w = p.size * p.sx;
      const h = p.size * p.sy;
      ctx.drawImage(p.tex, -w / 2, -h / 2, w, h);
      ctx.restore();
    }
    this.puffs = keep;
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.running = false;
    this.puffs = [];
  }
}
