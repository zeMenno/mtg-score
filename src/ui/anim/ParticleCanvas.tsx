import { useEffect, useRef } from 'react';
import { drawField, particles as shared, type ParticleField } from './particles';

/**
 * The one full-screen particle canvas. Its animation loop runs only while particles are alive:
 * it starts when the field wakes up and stops on the first empty frame.
 */
export function ParticleCanvas({ field = shared }: { field?: ParticleField }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d') ?? null;
    if (canvas === null || ctx === null) return;
    let frame: number | null = null;
    let last = 0;

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const tick = (time: number) => {
      const dt = last === 0 ? 16 : Math.min(64, time - last);
      last = time;
      field.step(dt);
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      drawField(ctx, field);
      if (field.active) frame = requestAnimationFrame(tick);
      else {
        frame = null;
        last = 0;
        canvas.dataset.running = 'false';
      }
    };

    const wake = () => {
      canvas.dataset.emitted = String(field.emitted);
      if (frame !== null) return;
      canvas.dataset.running = 'true';
      frame = requestAnimationFrame(tick);
    };

    resize();
    window.addEventListener('resize', resize);
    const stop = field.onBurst(wake);
    if (field.active) wake();
    return () => {
      stop();
      window.removeEventListener('resize', resize);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [field]);

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[60] h-full w-full"
      data-testid="particles"
      data-running="false"
      data-emitted="0"
    />
  );
}
