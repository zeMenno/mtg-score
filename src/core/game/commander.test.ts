import { describe, expect, it } from 'vitest';
import { commanderDamageDraft as cmdr, eliminateDraft } from './drafts';
import { stampEvent, type EventDraft } from './log';
import { checkEvent } from './reducer';
import {
  cmdrKey,
  commanderCount,
  commanderDamageFrom,
  parseCmdrKey,
  type GameState,
} from './state';
import { PARTNERS, lastId, play, revert, seatOf, startedGame, visible } from './testkit';
import { MAX_COUNTER_VALUE, TABLE_ACTOR } from './types';
import { undoDraft } from './undo';

function rejection(state: GameState, draft: EventDraft) {
  return checkEvent(state, stampEvent(state, draft, { id: 'probe', at: 0 }));
}

const T = TABLE_ACTOR;

describe('commander slots', () => {
  it('a seat without named commanders still has one slot; partners have two', () => {
    const { state } = startedGame(3, 40, [[], [{ name: 'Krenko' }], PARTNERS]);
    expect(seatOf(state, 1).commanders).toEqual([]);
    expect(commanderCount(seatOf(state, 1))).toBe(1);
    expect(commanderCount(seatOf(state, 2))).toBe(1);
    expect(commanderCount(seatOf(state, 3))).toBe(2);
    expect(seatOf(state, 3).commanders).toEqual(PARTNERS);
  });

  it('cmdrKey and parseCmdrKey round-trip', () => {
    expect(cmdrKey(3, 1)).toBe('3:1');
    expect(parseCmdrKey('3:1')).toEqual({ fromSeat: 3, commanderIdx: 1 });
  });
});

describe('cmdr/damage', () => {
  it('adds commander damage and lowers life in the same event', () => {
    const game = play([cmdr(1, 2, 0, 7, T)], startedGame(2));
    expect(game.events).toHaveLength(startedGame(2).events.length + 1);
    expect(seatOf(game.state, 1)).toMatchObject({ life: 33, commanderDamage: { '2:0': 7 } });
    expect(commanderDamageFrom(seatOf(game.state, 1), 2, 0)).toBe(7);
    expect(seatOf(game.state, 2).life).toBe(40);
  });

  it('accumulates per source commander and keeps partners separate', () => {
    const { state } = play(
      [cmdr(1, 2, 0, 5, T), cmdr(1, 2, 1, 4, T), cmdr(1, 2, 0, 6, T), cmdr(1, 3, 0, 2, T)],
      startedGame(3, 40, [[], PARTNERS]),
    );
    expect(seatOf(state, 1).commanderDamage).toEqual({ '2:0': 11, '2:1': 4, '3:0': 2 });
    expect(seatOf(state, 1).life).toBe(40 - 17);
  });

  it('a negative amount corrects it and gives the life back', () => {
    const { state } = play([cmdr(1, 2, 0, 7, T), cmdr(1, 2, 0, -3, T)], startedGame(2));
    expect(seatOf(state, 1)).toMatchObject({ life: 36, commanderDamage: { '2:0': 4 } });
  });

  it('a correction back to 0 removes the entry', () => {
    const { state } = play([cmdr(1, 2, 0, 7, T), cmdr(1, 2, 0, -7, T)], startedGame(2));
    expect(seatOf(state, 1)).toMatchObject({ life: 40, commanderDamage: {} });
  });

  it('never goes below 0 accumulated', () => {
    const game = play([cmdr(1, 2, 0, 3, T)], startedGame(2));
    expect(rejection(game.state, cmdr(1, 2, 0, -4, T))).toBe('range');
    expect(rejection(startedGame(2).state, cmdr(1, 2, 0, -1, T))).toBe('range');
    expect(rejection(game.state, cmdr(1, 2, 0, -3, T))).toBeNull();
  });

  it('is capped at the maximum', () => {
    const game = play([cmdr(1, 2, 0, 9999, T)], startedGame(2));
    expect(seatOf(game.state, 1).commanderDamage['2:0']).toBe(MAX_COUNTER_VALUE);
    expect(rejection(game.state, cmdr(1, 2, 0, 1, T))).toBe('range');
  });

  it.each([
    ['unknown target', cmdr(5, 2, 0, 1, T), 'seat'],
    ['unknown source', cmdr(1, 5, 0, 1, T), 'seat'],
    ['own commander', cmdr(1, 1, 0, 1, T), 'payload'],
    ['second commander without a partner', cmdr(1, 2, 1, 1, T), 'payload'],
    ['negative index', cmdr(1, 2, -1, 1, T), 'payload'],
    ['fractional index', cmdr(1, 2, 0.5, 1, T), 'payload'],
    ['zero amount', cmdr(1, 2, 0, 0, T), 'payload'],
    ['fractional amount', cmdr(1, 2, 0, 1.5, T), 'payload'],
    ['huge amount', cmdr(1, 2, 0, 10000, T), 'payload'],
  ] as const)('rejects %s', (_name, draft, code) => {
    expect(rejection(startedGame(2).state, draft)).toBe(code);
  });

  it('accepts the partner index only for a seat with two commanders', () => {
    const { state } = startedGame(2, 40, [[], PARTNERS]);
    expect(rejection(state, cmdr(1, 2, 1, 1, T))).toBeNull();
    expect(rejection(state, cmdr(1, 2, 2, 1, T))).toBe('payload');
    expect(rejection(state, cmdr(2, 1, 1, 1, T))).toBe('payload');
  });

  it('is rejected for a knocked-out target but allowed from a knocked-out source', () => {
    const game = play([eliminateDraft(2, 'concede', null, T)], startedGame(3));
    expect(rejection(game.state, cmdr(2, 1, 0, 1, T))).toBe('eliminated');
    expect(rejection(game.state, cmdr(1, 2, 0, 1, T))).toBeNull();
  });

  it('is only allowed while playing', () => {
    const ended = play(
      [{ type: 'game/ended', actor: T, payload: { reason: 'manual' } }],
      startedGame(2),
    );
    expect(rejection(ended.state, cmdr(1, 2, 0, 1, T))).toBe('phase');
  });

  it('undo restores both the damage and the life', () => {
    const before = play([cmdr(1, 2, 0, 4, T)], startedGame(2));
    const after = play([cmdr(1, 2, 0, 6, T)], before);
    const undone = play([revert(lastId(after))], after);
    expect(visible(undone.state)).toEqual(visible(before.state));
    const redone = play([revert(lastId(undone))], undone);
    expect(visible(redone.state)).toEqual(visible(after.state));
  });

  it('refuses to undo an old hit when a later correction would go below 0', () => {
    let game = play([cmdr(1, 2, 0, 5, T)], startedGame(2));
    const hit = lastId(game);
    game = play([cmdr(1, 2, 0, -5, T)], game);
    expect(rejection(game.state, revert(hit))).toBe('range');
    // Undo walks back newest first, so it never gets stuck.
    const undo = undoDraft(game.state, T);
    expect(undo?.payload.eventId).toBe(lastId(game));
  });
});
