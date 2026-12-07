/**
 * Table actions expand into individual life changes inside the reducer, so one event (and one
 * undo) covers the whole action.
 *
 * Eliminated or unknown targets: a target that is out of the game when the action happens loses
 * nothing, and for drain and lifelink it adds nothing to what the caster gains ("the total
 * actually lost"). Life can go below 0, so every target still in the game loses the full amount.
 */
import { getSeat, isAlive, type GameState, type LifeChange } from './state';
import type { EventPayloads, SeatId, TableActionKind } from './types';

export type TableActionPayload = EventPayloads['table/action'];

/** Whether the caster gains life from this kind of action. */
export function casterGains(kind: TableActionKind): boolean {
  return kind === 'drain' || kind === 'lifelink';
}

/** Whether the caster may be one of the targets (damage to each player, including you). */
export function casterMayBeTarget(kind: TableActionKind): boolean {
  return kind === 'group' || kind === 'lifelink';
}

/** Targets still in the game, in the order given. */
export function liveTargets(state: GameState, targets: readonly SeatId[]): SeatId[] {
  return targets.filter((t) => {
    const seat = getSeat(state, t);
    return seat !== undefined && isAlive(seat);
  });
}

/**
 * The life changes of an action in seat order, one per seat (the caster's gain is merged with
 * its own loss when it is a target too); seats whose net change is 0 are left out.
 */
export function expandTableAction(state: GameState, action: TableActionPayload): LifeChange[] {
  const hit = liveTargets(state, action.targets);
  const net = new Map<SeatId, number>();
  for (const seat of hit) net.set(seat, (net.get(seat) ?? 0) - action.amount);
  if (casterGains(action.kind)) {
    net.set(action.from, (net.get(action.from) ?? 0) + action.amount * hit.length);
  }
  return [...net.entries()]
    .filter(([, delta]) => delta !== 0)
    .sort(([a], [b]) => a - b)
    .map(([seat, delta]) => ({ seat, delta }));
}

/** Every opponent of `from` still in the game, in seat order. */
export function opponentsOf(state: GameState, from: SeatId): SeatId[] {
  return state.seats.filter((s) => s.id !== from && isAlive(s)).map((s) => s.id);
}
