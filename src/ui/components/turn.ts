import type { CSSProperties } from 'react';

/** Quarter turn closest to `rotation`, in [0, 360). */
export function quarterTurn(rotation: number): number {
  return (((Math.round(rotation / 90) * 90) % 360) + 360) % 360;
}

/** A full-screen layer turned by a quarter turn (width and height swap for 90° and 270°). */
export function turnedLayerStyle(rotation: number): CSSProperties {
  const turn = quarterTurn(rotation);
  if (turn === 0) return { inset: 0 };
  if (turn === 180) return { inset: 0, transform: 'rotate(180deg)' };
  return {
    left: '50%',
    top: '50%',
    width: '100dvh',
    height: '100dvw',
    transform: `translate(-50%, -50%) rotate(${turn}deg)`,
  };
}
