import { useEffect, type RefObject } from 'react';
import { useStore } from 'zustand';
import { shakePx } from '../../core/anim/schedule';
import type { SeatId } from '../../core/game/types';
import { useAnimContext, useRunning } from './context';
import { isCalmNow } from './useCalm';

/** Shakes `ref` when its seat takes damage, scaled to the amount (not in Calm mode). */
export function useShake(ref: RefObject<HTMLElement | null>, seat: SeatId): void {
  const hits = useRunning((a) => a.kind === 'life' && a.seat === seat && a.delta < 0);
  const latest = hits.at(-1);
  const id = latest?.id;
  const delta = latest?.kind === 'life' ? latest.delta : 0;
  useEffect(() => {
    const el = ref.current;
    if (id === undefined || el === null || isCalmNow()) return;
    const px = shakePx(delta);
    el.dataset.shake = String(px);
    const frames = [0, -px, px * 0.8, -px * 0.6, px * 0.4, -px * 0.2, 0].map((x) => ({
      transform: `translateX(${String(x)}px)`,
    }));
    const anim = typeof el.animate === 'function' ? el.animate(frames, 420) : null;
    return () => {
      anim?.cancel();
      delete el.dataset.shake;
    };
  }, [ref, id, delta]);
}

/** The seat's defeat animation is playing (views wait with greying out and reflowing). */
export function useDefeating(seat: SeatId): boolean {
  return useRunning((a) => a.kind === 'defeat' && a.seat === seat).length > 0;
}

/**
 * The seat is out in the confirmed log and its defeat has finished playing: a phone switches to
 * spectator mode only then (not on its own unconfirmed concede, not in the middle of the defeat).
 */
export function useSettledOut(seat: SeatId | null): boolean {
  const { store } = useAnimContext();
  return useStore(
    store,
    (s) =>
      seat !== null &&
      s.out.includes(seat) &&
      !s.running.some((a) => a.kind === 'defeat' && a.seat === seat),
  );
}
