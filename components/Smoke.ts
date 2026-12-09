/**
 * Canvas smoke for the end-game screen: soft, tinted puffs that billow out from a point and fill the
 * screen, then thin away. Also a slow grey fog for the background.
 */

type Puff = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  grow: number;
  rot: number;
  vr: number;
  alpha: number;
  peak: number;
  born: number;
  life: number;
  color: string;
};

const textures = new Map<string, HTMLCanvasElement>();

/** A cloudy puff: lots of soft blobs, tinted. */
function puffTexture(color: string) {
  const hit = textures.get(color);
  if (hit) return hit;
  const size = 256;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  for (let i = 0; i < 60; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * size * 0.22;
    const x = size / 2 + Math.cos(a) * r;
    const y = size / 2 + Math.sin(a) * r;
    const br = size * (0.12 + Math.random() * 0.2);
    const grad = g.createRadialGradient(x, y, 0, x, y, br);
    grad.addColorStop(0, "rgba(255,255,255,0.22)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, y, br, 0, Math.PI * 2);
    g.fill();
  }
  g.globalCompositeOperation = "source-atop";
  g.fillStyle = color;
  g.fillRect(0, 0, size, size);
  textures.set(color, c);
  return c;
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
    const count = opts.count ?? 260;
    const speed = opts.speed ?? 1;
    const diag = Math.hypot(window.innerWidth, window.innerHeight);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.25 + Math.random() * 0.9) * speed * (diag / 1400);
      this.puffs.push({
        x: x + (Math.random() - 0.5) * 60,
        y: y + (Math.random() - 0.5) * 60,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - 0.08,
        size: 80 + Math.random() * 140,
        grow: 0.35 + Math.random() * 0.6,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.004,
        alpha: 0,
        peak: 0.5 + Math.random() * 0.5,
        born: now + (i / count) * duration,
        life: (opts.life ?? 4200) + Math.random() * 1800,
        color: colors[i % colors.length],
      });
    }
    this.start();
  }

  /** A slow drifting fog across the whole screen (background). */
  fog(color: string, count = 26) {
    const now = performance.now();
    for (let i = 0; i < count; i++) {
      this.puffs.push({
        x: Math.random() * window.innerWidth,
        y: window.innerHeight * (0.35 + Math.random() * 0.75),
        vx: (Math.random() - 0.5) * 0.12,
        vy: -0.02 - Math.random() * 0.04,
        size: 300 + Math.random() * 400,
        grow: 0.04,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.0006,
        alpha: 0,
        peak: 0.35 + Math.random() * 0.3,
        born: now - Math.random() * 20000,
        life: 40000 + Math.random() * 30000,
        color,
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
    this.puffs.forEach((p) => {
      const age = now - p.born;
      if (age < 0) {
        keep.push(p);
        return;
      }
      if (age > p.life) return;
      keep.push(p);
      const t = age / p.life;
      // Fade in fast, hang, fade out slowly.
      p.alpha = p.peak * (t < 0.15 ? t / 0.15 : t > 0.55 ? Math.max(0, 1 - (t - 0.55) / 0.45) : 1);
      p.x += p.vx * 16;
      p.y += p.vy * 16;
      p.vx *= 0.985;
      p.vy *= 0.985;
      p.size += p.grow * 16 * 0.6;
      p.rot += p.vr * 16;
      const tex = puffTexture(p.color);
      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.drawImage(tex, -p.size / 2, -p.size / 2, p.size, p.size);
      ctx.restore();
    });
    this.puffs = keep;
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.running = false;
    this.puffs = [];
  }
}
