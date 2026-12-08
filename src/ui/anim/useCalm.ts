import { useSyncExternalStore } from 'react';
import { useSettings } from '../../store/settings';

const QUERY = '(prefers-reduced-motion: reduce)';

function media(): MediaQueryList | null {
  return typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null;
}

function subscribe(onChange: () => void): () => void {
  const list = media();
  list?.addEventListener('change', onChange);
  return () => list?.removeEventListener('change', onChange);
}

/** The device asks for reduced motion (OS setting). */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, () => media()?.matches ?? false);
}

/** Calm: the in-app Calm mode or the OS reduced-motion setting. No shake, particles or pulsing. */
export function useCalm(): boolean {
  const calm = useSettings((s) => s.calm);
  const reduced = useReducedMotion();
  return calm || reduced;
}

/** Calm, read outside React (at the moment an animation starts). */
export function isCalmNow(): boolean {
  return useSettings.getState().calm || (media()?.matches ?? false);
}
