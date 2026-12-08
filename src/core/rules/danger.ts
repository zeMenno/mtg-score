/**
 * How close a seat is to being knocked out (docs/SPEC.md → Animations → Danger levels). Life
 * thresholds are relative to the starting life, so they work for 20 and 40; all thresholds can
 * be adjusted in Settings (`normalizeThresholds` turns whatever is stored into valid ones).
 */
import { counterValue, type SeatState } from '../game/state';
import { LETHAL_COMMANDER_DAMAGE, LETHAL_POISON } from './knockout';

export type DangerLevel = 'normal' | 'warning' | 'critical' | 'lethal';

export type Threshold = {
  /** Life at or below this share of the starting life (0–1). */
  lifeShare: number;
  /** Commander damage from one commander at or above this. */
  commander: number;
  /** Poison at or above this. */
  poison: number;
};

export type DangerThresholds = { warning: Threshold; critical: Threshold };

export const DEFAULT_THRESHOLDS: DangerThresholds = {
  warning: { lifeShare: 0.25, commander: 15, poison: 7 },
  critical: { lifeShare: 0.125, commander: 18, poison: 9 },
};

/** Heartbeat period at the warning level and the slowest/fastest critical one (ms). */
export const HEARTBEAT = { warning: 1500, criticalSlow: 1000, criticalFast: 500 } as const;

export type DangerOptions = {
  thresholds?: DangerThresholds;
  /** A rules check suggests knocking this seat out (and nobody said "Not yet"). */
  lethal?: boolean;
};

function worstCommander(seat: SeatState): number {
  return Math.max(0, ...Object.values(seat.commanderDamage));
}

function reaches(seat: SeatState, startingLife: number, t: Threshold): boolean {
  return (
    seat.life <= startingLife * t.lifeShare ||
    worstCommander(seat) >= t.commander ||
    counterValue(seat, 'poison') >= t.poison
  );
}

/** The worst level any threshold reaches; a knocked-out seat is 'normal' (it is out). */
export function dangerLevel(
  seat: SeatState,
  startingLife: number,
  options: DangerOptions = {},
): DangerLevel {
  if (seat.out !== null) return 'normal';
  if (options.lethal === true) return 'lethal';
  const t = options.thresholds ?? DEFAULT_THRESHOLDS;
  if (reaches(seat, startingLife, t.critical)) return 'critical';
  return reaches(seat, startingLife, t.warning) ? 'warning' : 'normal';
}

/** What puts the seat in danger: 'life', 'poison' or a commander key ("2:0"); the chips glow. */
export function dangerSources(
  seat: SeatState,
  startingLife: number,
  thresholds: DangerThresholds = DEFAULT_THRESHOLDS,
): string[] {
  if (seat.out !== null) return [];
  const w = thresholds.warning;
  const sources: string[] = [];
  if (seat.life <= startingLife * w.lifeShare) sources.push('life');
  if (counterValue(seat, 'poison') >= w.poison) sources.push('poison');
  for (const [key, value] of Object.entries(seat.commanderDamage))
    if (value >= w.commander) sources.push(key);
  return sources;
}

/** 0 at the critical threshold → 1 at lethal, for the closest of life, commander and poison. */
export function severity(
  seat: SeatState,
  startingLife: number,
  thresholds: DangerThresholds = DEFAULT_THRESHOLDS,
): number {
  const c = thresholds.critical;
  const critLife = startingLife * c.lifeShare;
  const parts = [
    critLife > 0 ? (critLife - seat.life) / critLife : 0,
    (worstCommander(seat) - c.commander) / Math.max(1, LETHAL_COMMANDER_DAMAGE - c.commander),
    (counterValue(seat, 'poison') - c.poison) / Math.max(1, LETHAL_POISON - c.poison),
  ];
  return Math.min(1, Math.max(0, ...parts));
}

/** Heartbeat period in ms (faster as the seat gets closer to lethal); null = no heartbeat. */
export function heartbeatMs(
  seat: SeatState,
  startingLife: number,
  options: DangerOptions = {},
): number | null {
  const level = dangerLevel(seat, startingLife, options);
  if (level === 'normal') return null;
  if (level === 'warning') return HEARTBEAT.warning;
  if (level === 'lethal') return HEARTBEAT.criticalFast;
  const s = severity(seat, startingLife, options.thresholds);
  return Math.round(HEARTBEAT.criticalSlow - (HEARTBEAT.criticalSlow - HEARTBEAT.criticalFast) * s);
}

function num(value: unknown, fallback: number, min: number, max: number, int: boolean): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const v = int ? Math.round(value) : value;
  return Math.min(max, Math.max(min, v));
}

function threshold(value: unknown, fallback: Threshold): Threshold {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  return {
    lifeShare: num(v.lifeShare, fallback.lifeShare, 0.01, 1, false),
    commander: num(v.commander, fallback.commander, 1, LETHAL_COMMANDER_DAMAGE, true),
    poison: num(v.poison, fallback.poison, 1, LETHAL_POISON, true),
  };
}

/**
 * Valid thresholds from anything (stored JSON, a settings form): missing or invalid values fall
 * back to the defaults, values are clamped, and critical is never looser than warning.
 */
export function normalizeThresholds(input: unknown): DangerThresholds {
  const v = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const warning = threshold(v.warning, DEFAULT_THRESHOLDS.warning);
  const critical = threshold(v.critical, DEFAULT_THRESHOLDS.critical);
  return {
    warning,
    critical: {
      lifeShare: Math.min(critical.lifeShare, warning.lifeShare),
      commander: Math.max(critical.commander, warning.commander),
      poison: Math.max(critical.poison, warning.poison),
    },
  };
}
