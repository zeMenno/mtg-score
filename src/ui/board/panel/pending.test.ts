import { describe, expect, it } from 'vitest';
import {
  addPending,
  counterKey,
  damageKey,
  dropPending,
  pendingDamageTo,
  pendingDrafts,
} from './pending';

describe('panel pending changes', () => {
  it('adds up per key and drops keys that net to 0', () => {
    let p = addPending({}, damageKey(1, 2, 0), 3);
    p = addPending(p, damageKey(1, 2, 0), 2);
    p = addPending(p, counterKey(1, 'mana:W'), 1);
    expect(p).toEqual({ 'dmg:1:2:0': 5, 'ctr:1:mana:W': 1 });
    p = addPending(p, counterKey(1, 'mana:W'), -1);
    expect(p).toEqual({ 'dmg:1:2:0': 5 });
    expect(dropPending(p, 'dmg:1:2:0')).toEqual({});
  });

  it('sums pending commander damage per target', () => {
    const p = { 'dmg:1:2:0': 5, 'dmg:1:3:1': 2, 'dmg:2:1:0': 7, 'ctr:1:poison': 1 };
    expect(pendingDamageTo(p, 1)).toBe(7);
    expect(pendingDamageTo(p, 2)).toBe(7);
    expect(pendingDamageTo(p, 3)).toBe(0);
  });

  it('turns pending changes into events', () => {
    expect(pendingDrafts({ 'dmg:1:2:1': -2, 'ctr:3:custom:abc': 4, 'ctr:3:tax:0': 2 })).toEqual([
      {
        type: 'counter/changed',
        actor: 'table',
        payload: { seat: 3, counter: 'custom:abc', delta: 4 },
      },
      { type: 'counter/changed', actor: 'table', payload: { seat: 3, counter: 'tax:0', delta: 2 } },
      {
        type: 'cmdr/damage',
        actor: 'table',
        payload: { target: 1, fromSeat: 2, commanderIdx: 1, amount: -2 },
      },
    ]);
  });
});
