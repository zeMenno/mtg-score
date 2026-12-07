/**
 * Changes made in a seat's panel wait here until they are applied (closing the panel applies
 * them too), so tapping + seven times becomes one event of 7 instead of seven events.
 */
import { commanderDamageDraft, counterDraft } from '../../../core/game/drafts';
import type { EventDraft } from '../../../core/game/log';
import type { CounterKey, SeatId } from '../../../core/game/types';
import { TABLE_ACTOR } from '../../../core/game/types';

/** key → pending delta. Keys: `dmg:<target>:<from>:<idx>` and `ctr:<seat>:<counter key>`. */
export type PanelPending = Readonly<Record<string, number>>;

export function damageKey(target: SeatId, fromSeat: SeatId, commanderIdx: number): string {
  return `dmg:${target}:${fromSeat}:${commanderIdx}`;
}

export function counterKey(seat: SeatId, counter: CounterKey): string {
  return `ctr:${seat}:${counter}`;
}

/** Adds to a pending change; a change that nets to 0 disappears. */
export function addPending(pending: PanelPending, key: string, delta: number): PanelPending {
  const { [key]: current = 0, ...rest } = pending;
  const value = current + delta;
  return value === 0 ? rest : { ...rest, [key]: value };
}

/** Drops pending changes of a counter (e.g. when it is removed). */
export function dropPending(pending: PanelPending, key: string): PanelPending {
  const { [key]: _dropped, ...rest } = pending;
  return rest;
}

/** Pending commander damage to `target`, summed (for the life preview). */
export function pendingDamageTo(pending: PanelPending, target: SeatId): number {
  return Object.entries(pending)
    .filter(([key]) => key.startsWith(`dmg:${target}:`))
    .reduce((sum, [, delta]) => sum + delta, 0);
}

/** The events for every pending change, in a stable order. */
export function pendingDrafts(pending: PanelPending): EventDraft[] {
  return Object.entries(pending)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, delta]) => {
      const [kind, seat, ...rest] = key.split(':');
      if (kind === 'dmg') {
        const [from, idx] = rest;
        return commanderDamageDraft(Number(seat), Number(from), Number(idx), delta, TABLE_ACTOR);
      }
      return counterDraft(Number(seat), rest.join(':') as CounterKey, delta, TABLE_ACTOR);
    });
}
