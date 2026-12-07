import { describe, expect, it } from 'vitest';
import { eliminateDraft } from './drafts';
import { newestActive, type RegisterEvent } from './registers';
import {
  aliveSeats,
  commanderDamageFrom,
  counterValue,
  initialState,
  isAlive,
  koOrder,
  newSeat,
} from './state';
import { play, seatOf, startedGame } from './testkit';
import { TABLE_ACTOR } from './types';

describe('state helpers', () => {
  it('read counters and commander damage with 0 for missing entries', () => {
    const seat = { ...newSeat(1, 40), counters: { poison: 3 }, commanderDamage: { '2:1': 5 } };
    expect(counterValue(seat, 'poison')).toBe(3);
    expect(counterValue(seat, 'energy')).toBe(0);
    expect(commanderDamageFrom(seat, 2, 1)).toBe(5);
    expect(commanderDamageFrom(seat, 2, 0)).toBe(0);
  });

  it('alive seats and KO order', () => {
    const game = play([eliminateDraft(2, 'life', null, TABLE_ACTOR)], startedGame(3));
    expect(aliveSeats(game.state).map((s) => s.id)).toEqual([1, 3]);
    expect(isAlive(seatOf(game.state, 2))).toBe(false);
    expect(koOrder(game.state, 2)).toBe(1);
    expect(koOrder(initialState(), 1)).toBeNull();
  });

  it('seatOf throws for an unknown seat (test helper)', () => {
    expect(() => seatOf(startedGame(2).state, 5)).toThrow('no seat 5');
  });

  it('newestActive picks the highest seq whatever the key order', () => {
    const move = (id: string, seq: number, to: number): RegisterEvent => ({
      id,
      seq,
      turn: 1,
      actor: TABLE_ACTOR,
      at: 0,
      type: 'token/moved',
      payload: { token: 'monarch', from: null, to },
    });
    const newer = move('b', 9, 2);
    const older = move('a', 4, 1);
    const entries = {
      b: { event: newer, blockers: 0 },
      a: { event: older, blockers: 0 },
      c: { event: move('c', 12, 3), blockers: 1 },
    };
    expect(newestActive(entries, older)).toBe(newer);
  });
});
