import { describe, expect, it, vi } from 'vitest';
import { MAX_PARTICLES, ParticleField, alphaOf, drawField } from './particles';

/** A repeatable random source. */
function seeded(seed = 1) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

describe('ParticleField', () => {
  it('bursts inside the area and tells listeners about every burst', () => {
    const field = new ParticleField(seeded());
    const listener = vi.fn();
    const stop = field.onBurst(listener);
    field.burst('ember', { x: 10, y: 20, width: 100, height: 50 }, 5, 'red');
    field.burst('mote', { x: 0, y: 0 }, 2, 'green');
    expect(listener).toHaveBeenCalledTimes(2);
    expect(field.particles).toHaveLength(7);
    expect(field.emitted).toBe(7);
    for (const p of field.particles.slice(0, 5)) {
      expect(p.x).toBeGreaterThanOrEqual(10);
      expect(p.x).toBeLessThanOrEqual(110);
      expect(p.y).toBeGreaterThanOrEqual(20);
      expect(p.y).toBeLessThanOrEqual(70);
    }
    stop();
    field.burst('spark', { x: 0, y: 0 }, 1, 'white');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it(`never holds more than ${String(MAX_PARTICLES)}: the oldest make room`, () => {
    const field = new ParticleField(seeded(7));
    field.burst('shard', { x: 0, y: 0 }, 200, 'a');
    field.burst('spark', { x: 0, y: 0 }, 200, 'b');
    expect(field.particles).toHaveLength(MAX_PARTICLES);
    expect(field.particles.filter((p) => p.color === 'b')).toHaveLength(200);
    field.burst('ember', { x: 0, y: 0 }, 5000, 'c');
    expect(field.particles).toHaveLength(MAX_PARTICLES);
    expect(field.emitted).toBe(400 + MAX_PARTICLES);
  });

  it('a burst of nothing does nothing', () => {
    const field = new ParticleField(seeded());
    const listener = vi.fn();
    field.onBurst(listener);
    field.burst('ember', { x: 0, y: 0 }, 0, 'red');
    expect(listener).not.toHaveBeenCalled();
    expect(field.active).toBe(false);
  });

  it('moves particles (shards fall, embers rise) and removes them when their time is up', () => {
    const field = new ParticleField(seeded(3));
    field.burst('shard', { x: 100, y: 100 }, 1, 'x');
    field.burst('ember', { x: 100, y: 100 }, 1, 'x');
    field.step(400);
    const [shard, ember] = field.particles;
    expect(ember?.y).toBeLessThan(100);
    expect(shard?.vy).toBeGreaterThan(-0.3 + 0.0012 * 400 - 1e-9);
    expect(field.active).toBe(true);
    field.step(5000);
    expect(field.particles).toEqual([]);
    expect(field.active).toBe(false);
  });

  it('clear empties the field', () => {
    const field = new ParticleField(seeded());
    field.burst('spark', { x: 0, y: 0 }, 3, 'x');
    field.clear();
    expect(field.active).toBe(false);
  });

  it('fades out towards the end; embers flicker but stay within 0–1', () => {
    const field = new ParticleField(seeded(5));
    field.burst('mote', { x: 0, y: 0 }, 1, 'x');
    field.burst('ember', { x: 0, y: 0 }, 1, 'x');
    const [mote, ember] = field.particles;
    if (mote === undefined || ember === undefined) throw new Error('no particles');
    expect(alphaOf(mote)).toBe(1);
    expect(alphaOf({ ...mote, age: mote.ttl * 0.9 })).toBeCloseTo(0.25);
    for (let age = 0; age < ember.ttl; age += 37) {
      const a = alphaOf({ ...ember, age });
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
    }
  });

  it('draws shards as paths and the rest as dots', () => {
    const field = new ParticleField(seeded());
    field.burst('shard', { x: 0, y: 0 }, 1, 'x');
    field.burst('spark', { x: 0, y: 0 }, 2, 'y');
    const ctx = {
      globalAlpha: 1,
      fillStyle: '',
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      arc: vi.fn(),
    };
    drawField(ctx as unknown as CanvasRenderingContext2D, field);
    expect(ctx.lineTo).toHaveBeenCalledTimes(2);
    expect(ctx.arc).toHaveBeenCalledTimes(2);
    expect(ctx.fill).toHaveBeenCalledTimes(3);
    expect(ctx.globalAlpha).toBe(1);
  });
});
