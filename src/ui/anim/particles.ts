/**
 * The shared particle field (docs/SPEC.md → Animations → Implementation rules): one full-screen
 * canvas for every effect, at most MAX_PARTICLES at once (the oldest make room), and the canvas
 * loop only runs while something moves. The simulation is plain code (tested without a canvas);
 * `ParticleCanvas` draws it.
 */
export const MAX_PARTICLES = 300;

/**
 * - shard: falls with gravity and spins (life-loss defeat)
 * - mote: drifts up slowly and fades (poison dissolve)
 * - ember: small, rises and flickers (critical seats)
 * - spark: bursts outwards (victory light burst)
 */
export type ParticleKind = 'shard' | 'mote' | 'ember' | 'spark';

export type Particle = {
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Age and lifetime in ms. */
  age: number;
  ttl: number;
  size: number;
  rotation: number;
  spin: number;
  color: string;
};

/** Where to emit: a point, or anywhere inside a rectangle. */
export type Area = { x: number; y: number; width?: number; height?: number };

const GRAVITY = 0.0012; // px per ms²
const TTL: Record<ParticleKind, [number, number]> = {
  shard: [900, 1500],
  mote: [1200, 2000],
  ember: [900, 1600],
  spark: [700, 1300],
};

export class ParticleField {
  particles: Particle[] = [];
  /** Total ever emitted (a test seam: Calm mode must keep it at 0). */
  emitted = 0;
  private readonly listeners = new Set<() => void>();

  private readonly random: () => number;

  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  get active(): boolean {
    return this.particles.length > 0;
  }

  /** Called after every burst (the canvas starts its loop if it is idle). */
  onBurst(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private between([min, max]: readonly [number, number]): number {
    return min + (max - min) * this.random();
  }

  private make(kind: ParticleKind, area: Area, color: string): Particle {
    const x = area.x + (area.width ?? 0) * this.random();
    const y = area.y + (area.height ?? 0) * this.random();
    const angle = this.random() * Math.PI * 2;
    const speed = kind === 'spark' ? this.between([0.25, 0.7]) : this.between([0.02, 0.15]);
    const vx = Math.cos(angle) * speed;
    const vy =
      kind === 'shard'
        ? -this.between([0.05, 0.3])
        : kind === 'spark'
          ? Math.sin(angle) * speed
          : -this.between([0.03, 0.09]);
    return {
      kind,
      x,
      y,
      vx,
      vy,
      age: 0,
      ttl: this.between(TTL[kind]),
      size:
        kind === 'shard'
          ? this.between([6, 16])
          : kind === 'ember'
            ? this.between([1.5, 3])
            : this.between([2, 5]),
      rotation: this.random() * Math.PI * 2,
      spin: kind === 'shard' ? this.between([-0.01, 0.01]) : 0,
      color,
    };
  }

  /** Adds `count` particles; beyond MAX_PARTICLES the oldest are dropped. */
  burst(kind: ParticleKind, area: Area, count: number, color: string): void {
    if (count <= 0) return;
    const n = Math.min(count, MAX_PARTICLES);
    for (let i = 0; i < n; i++) this.particles.push(this.make(kind, area, color));
    this.emitted += n;
    if (this.particles.length > MAX_PARTICLES)
      this.particles.splice(0, this.particles.length - MAX_PARTICLES);
    for (const listener of [...this.listeners]) listener();
  }

  /** Advances by `dt` ms; finished particles are removed. */
  step(dt: number): void {
    const next: Particle[] = [];
    for (const p of this.particles) {
      const age = p.age + dt;
      if (age >= p.ttl) continue;
      const vy = p.kind === 'shard' || p.kind === 'spark' ? p.vy + GRAVITY * dt : p.vy;
      next.push({
        ...p,
        age,
        vy,
        x: p.x + p.vx * dt,
        y: p.y + vy * dt,
        rotation: p.rotation + p.spin * dt,
      });
    }
    this.particles = next;
  }

  clear(): void {
    this.particles = [];
  }
}

/** Opacity over a particle's life: embers flicker, everything fades out at the end. */
export function alphaOf(p: Particle): number {
  const left = 1 - p.age / p.ttl;
  const fade = Math.min(1, left * 2.5);
  return p.kind === 'ember' ? fade * (0.6 + 0.4 * Math.sin(p.age / 60)) : fade;
}

/** Draws the field (shards as spinning triangles, the rest as dots). */
export function drawField(ctx: CanvasRenderingContext2D, field: ParticleField): void {
  for (const p of field.particles) {
    ctx.globalAlpha = Math.max(0, alphaOf(p));
    ctx.fillStyle = p.color;
    if (p.kind === 'shard') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.beginPath();
      ctx.moveTo(0, -p.size / 2);
      ctx.lineTo(p.size / 2, p.size / 2);
      ctx.lineTo(-p.size / 2, p.size / 3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

/** The app's one field. */
export const particles = new ParticleField();
