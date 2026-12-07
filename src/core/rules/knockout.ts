/**
 * The rules engine: pure functions over the derived state that run after every event and return
 * suggestions, never automatic actions (docs/SPEC.md → Rules engine).
 *
 * - Life at or below 0 suggests a knockout with cause `life`.
 * - 21 or more damage from one commander suggests cause `commander`. Partners are separate
 *   sources, so 11 + 10 from two partners is not lethal.
 * - 10 or more poison suggests cause `poison`.
 * - Last player standing (or nobody left) suggests ending the game.
 *
 * "Not yet" dismisses a suggestion until its condition changes: a dismissal remembers the
 * condition's signature (which thresholds are met, with their values) and is dropped as soon as
 * the signature differs.
 */
import type { EventDraft } from '../game/log';
import { aliveSeats, parseCmdrKey, type GameState, type SeatState } from '../game/state';
import type { Actor, SeatId } from '../game/types';

export const LETHAL_COMMANDER_DAMAGE = 21;
export const LETHAL_POISON = 10;

export type KnockoutCause = 'commander' | 'poison' | 'life';

/** One threshold a seat has reached. */
export type LethalCondition =
  | { cause: 'commander'; fromSeat: SeatId; commanderIdx: number; value: number }
  | { cause: 'poison'; value: number }
  | { cause: 'life'; value: number };

export type KnockoutSuggestion = {
  kind: 'eliminate';
  /** Stable per seat: `ko:<seat>`. */
  key: string;
  /** Changes whenever the lethal conditions or their values change. */
  signature: string;
  seat: SeatId;
  /** The most specific cause: commander damage, then poison, then life. */
  cause: KnockoutCause;
  /** For commander damage: the attacking seat. */
  by: SeatId | null;
  conditions: readonly LethalCondition[];
};

export type EndSuggestion = {
  kind: 'end';
  key: 'end';
  signature: string;
  /** The last player standing; null when nobody is left. */
  winner: SeatId | null;
};

export type Suggestion = KnockoutSuggestion | EndSuggestion;

/** Dismissed suggestions ("Not yet"): key → signature at the time. Plain JSON. */
export type Dismissals = Readonly<Record<string, string>>;

/** Every lethal threshold the seat has reached, most specific cause first. */
export function lethalConditions(seat: SeatState): LethalCondition[] {
  const conditions: LethalCondition[] = [];
  const sources = Object.entries(seat.commanderDamage)
    .filter(([, damage]) => damage >= LETHAL_COMMANDER_DAMAGE)
    .map(([key, damage]) => ({ ...parseCmdrKey(key), damage }))
    .sort((a, b) => a.fromSeat - b.fromSeat || a.commanderIdx - b.commanderIdx);
  for (const s of sources) {
    conditions.push({
      cause: 'commander',
      fromSeat: s.fromSeat,
      commanderIdx: s.commanderIdx,
      value: s.damage,
    });
  }
  const poison = seat.counters.poison ?? 0;
  if (poison >= LETHAL_POISON) conditions.push({ cause: 'poison', value: poison });
  if (seat.life <= 0) conditions.push({ cause: 'life', value: seat.life });
  return conditions;
}

function signatureOf(conditions: readonly LethalCondition[]): string {
  return conditions
    .map((c) =>
      c.cause === 'commander'
        ? `commander:${c.fromSeat}.${c.commanderIdx}=${c.value}`
        : `${c.cause}=${c.value}`,
    )
    .join('|');
}

function knockoutFor(seat: SeatState): KnockoutSuggestion | null {
  const conditions = lethalConditions(seat);
  const first = conditions[0];
  if (first === undefined) return null;
  return {
    kind: 'eliminate',
    key: `ko:${seat.id}`,
    signature: signatureOf(conditions),
    seat: seat.id,
    cause: first.cause,
    by: first.cause === 'commander' ? first.fromSeat : null,
    conditions,
  };
}

/** The game-end suggestion, when the game is down to one player (or none). */
export function endSuggestion(state: GameState): EndSuggestion | null {
  const alive = aliveSeats(state);
  // A one-player game only ends by itself when that player is out.
  const over = state.seats.length === 1 ? alive.length === 0 : alive.length <= 1;
  if (!over) return null;
  const winner = alive[0]?.id ?? null;
  return { kind: 'end', key: 'end', signature: `alive:${winner ?? ''}`, winner };
}

/**
 * Every suggestion for the current state: a knockout per seat still in the game that reached a
 * threshold (in seat order), then the game end. Nothing while the game is not being played.
 */
export function suggestions(state: GameState): Suggestion[] {
  if (state.phase !== 'playing') return [];
  const knockouts = aliveSeats(state).flatMap((seat) => {
    const suggestion = knockoutFor(seat);
    return suggestion === null ? [] : [suggestion];
  });
  const end = endSuggestion(state);
  return end === null ? knockouts : [...knockouts, end];
}

function isDismissed(dismissals: Dismissals, suggestion: Suggestion): boolean {
  return dismissals[suggestion.key] === suggestion.signature;
}

/**
 * Suggestions to ask about now: those not dismissed. The game end is only offered once no
 * knockout is waiting for an answer (the last two players may both be at 0).
 */
export function pendingSuggestions(state: GameState, dismissals: Dismissals): Suggestion[] {
  const open = suggestions(state).filter((s) => !isDismissed(dismissals, s));
  const knockouts = open.filter((s) => s.kind === 'eliminate');
  return knockouts.length > 0 ? knockouts : open;
}

/** Drops dismissals whose condition changed (or no longer holds). */
export function pruneDismissals(state: GameState, dismissals: Dismissals): Dismissals {
  const current = new Map(suggestions(state).map((s) => [s.key, s.signature]));
  const kept: Record<string, string> = {};
  let changed = false;
  for (const [key, signature] of Object.entries(dismissals)) {
    if (current.get(key) === signature) kept[key] = signature;
    else changed = true;
  }
  return changed ? kept : dismissals;
}

export function dismiss(dismissals: Dismissals, suggestion: Suggestion): Dismissals {
  return { ...dismissals, [suggestion.key]: suggestion.signature };
}

/**
 * Dismisses the suggestions that `after` has and `before` did not. Used when a knockout or game
 * end is undone: the player was just brought back on purpose, so don't ask again right away.
 */
export function dismissNew(
  before: GameState,
  after: GameState,
  dismissals: Dismissals,
): Dismissals {
  const had = new Set(suggestions(before).map((s) => `${s.key}#${s.signature}`));
  return suggestions(after)
    .filter((s) => !had.has(`${s.key}#${s.signature}`))
    .reduce(dismiss, dismissals);
}

/** The event that confirms a suggestion. */
export function confirmDraft(suggestion: Suggestion, actor: Actor): EventDraft {
  if (suggestion.kind === 'end') {
    return {
      type: 'game/ended',
      actor,
      payload:
        suggestion.winner === null
          ? { reason: 'lastStanding' }
          : { reason: 'lastStanding', winner: suggestion.winner },
    };
  }
  return {
    type: 'player/eliminated',
    actor,
    payload:
      suggestion.by === null
        ? { seat: suggestion.seat, cause: suggestion.cause }
        : { seat: suggestion.seat, cause: suggestion.cause, by: suggestion.by },
  };
}
