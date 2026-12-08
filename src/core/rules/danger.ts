/**
 * How close a seat is to being knocked out (docs/SPEC.md → Animations → Danger levels). Life
 * thresholds are relative to the starting life, so they work for 20 and 40. P3 uses it to tint
 * tiles; P4 adds the animations (and settings for the thresholds).
 */
import { counterValue, type SeatState } from '../game/state';

export type DangerLevel = 'normal' | 'warning' | 'critical';

export const DANGER = {
  warning: { lifeShare: 0.25, commander: 15, poison: 7 },
  critical: { lifeShare: 0.125, commander: 18, poison: 9 },
} as const;

function reaches(seat: SeatState, startingLife: number, level: keyof typeof DANGER): boolean {
  const t = DANGER[level];
  const worstCommander = Math.max(0, ...Object.values(seat.commanderDamage));
  return (
    seat.life <= startingLife * t.lifeShare ||
    worstCommander >= t.commander ||
    counterValue(seat, 'poison') >= t.poison
  );
}

/** The worst level any threshold reaches; a knocked-out seat is 'normal' (it is out). */
export function dangerLevel(seat: SeatState, startingLife: number): DangerLevel {
  if (seat.out !== null) return 'normal';
  if (reaches(seat, startingLife, 'critical')) return 'critical';
  return reaches(seat, startingLife, 'warning') ? 'warning' : 'normal';
}
