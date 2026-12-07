import { describe, expect, it } from 'vitest';
import {
  cleanCounterName,
  customKey,
  isCustomKey,
  manaKey,
  parseCounterKey,
  seatHasCounter,
  taxKey,
} from './counters';
import { counterDraft, counterNameDraft, eliminateDraft, taxDraft } from './drafts';
import { stampEvent, type EventDraft } from './log';
import { checkEvent } from './reducer';
import { counterValue, type GameState } from './state';
import { PARTNERS, lastId, play, revert, seatOf, startedGame, visible } from './testkit';
import {
  BASIC_COUNTERS,
  MANA_COLORS,
  MAX_COUNTER_NAME_LENGTH,
  MAX_CUSTOM_COUNTERS,
  TABLE_ACTOR,
  type CounterKey,
} from './types';

const T = TABLE_ACTOR;

function rejection(state: GameState, draft: EventDraft) {
  return checkEvent(state, stampEvent(state, draft, { id: 'probe', at: 0 }));
}

describe('counter keys', () => {
  it.each([
    ['poison', { kind: 'basic', counter: 'poison' }],
    ['storm', { kind: 'basic', counter: 'storm' }],
    ['mana:W', { kind: 'mana', color: 'W' }],
    ['mana:C', { kind: 'mana', color: 'C' }],
    ['tax:0', { kind: 'tax', commanderIdx: 0 }],
    ['tax:1', { kind: 'tax', commanderIdx: 1 }],
    ['custom:abc-1_X', { kind: 'custom', id: 'abc-1_X' }],
  ])('parses %s', (key, parsed) => {
    expect(parseCounterKey(key)).toEqual(parsed);
  });

  it.each([7, null, 'mana:X', 'mana', 'tax:', 'tax:10', 'tax:a', 'custom:', 'custom:a b', 'xp'])(
    'refuses %j',
    (key) => {
      expect(parseCounterKey(key)).toBeNull();
    },
  );

  it('builds keys', () => {
    expect(taxKey(1)).toBe('tax:1');
    expect(manaKey('G')).toBe('mana:G');
    expect(customKey('x1')).toBe('custom:x1');
    expect(isCustomKey('custom:x1')).toBe(true);
    expect(isCustomKey('poison')).toBe(false);
  });

  it('knows which counters a seat has', () => {
    const { state } = startedGame(2, 40, [[], PARTNERS]);
    const plain = seatOf(state, 1);
    const partners = seatOf(state, 2);
    for (const c of BASIC_COUNTERS) expect(seatHasCounter(plain, c)).toBe(true);
    for (const c of MANA_COLORS) expect(seatHasCounter(plain, manaKey(c))).toBe(true);
    expect(seatHasCounter(plain, 'tax:0')).toBe(true);
    expect(seatHasCounter(plain, 'tax:1')).toBe(false);
    expect(seatHasCounter(partners, 'tax:1')).toBe(true);
    expect(seatHasCounter(plain, 'custom:a')).toBe(false);
    expect(seatHasCounter(plain, 'nope')).toBe(false);
  });

  it('cleans counter names', () => {
    expect(cleanCounterName('  Clue ')).toBe('Clue');
    expect(cleanCounterName('   ')).toBeNull();
    expect(cleanCounterName(3)).toBeNull();
    expect(cleanCounterName('x'.repeat(MAX_COUNTER_NAME_LENGTH))).toHaveLength(
      MAX_COUNTER_NAME_LENGTH,
    );
    expect(cleanCounterName('x'.repeat(MAX_COUNTER_NAME_LENGTH + 1))).toBeNull();
  });
});

describe('counter/changed', () => {
  const all: CounterKey[] = [...BASIC_COUNTERS, ...MANA_COLORS.map(manaKey), 'tax:0'];

  it.each(all)('changes %s up and down, dropping it at 0', (counter) => {
    let game = play(
      [counterDraft(1, counter, 3, T), counterDraft(1, counter, -1, T)],
      startedGame(2),
    );
    expect(counterValue(seatOf(game.state, 1), counter)).toBe(2);
    expect(seatOf(game.state, 2).counters).toEqual({});
    game = play([counterDraft(1, counter, -2, T)], game);
    expect(seatOf(game.state, 1).counters).toEqual({});
  });

  it('commander tax is +2 per cast, per commander', () => {
    const { state } = play(
      [taxDraft(2, 0, 1, T), taxDraft(2, 1, 1, T), taxDraft(2, 1, 1, T), taxDraft(2, 1, -1, T)],
      startedGame(2, 40, [[], PARTNERS]),
    );
    expect(seatOf(state, 2).counters).toEqual({ 'tax:0': 2, 'tax:1': 2 });
  });

  it.each([
    ['unknown seat', counterDraft(3, 'poison', 1, T), 'seat'],
    ['unknown counter', counterDraft(1, 'bogus' as CounterKey, 1, T), 'payload'],
    ['tax of a missing partner', counterDraft(1, 'tax:1', 2, T), 'payload'],
    ['a custom counter that does not exist', counterDraft(1, 'custom:x', 1, T), 'payload'],
    ['zero', counterDraft(1, 'poison', 0, T), 'payload'],
    ['fraction', counterDraft(1, 'poison', 0.5, T), 'payload'],
    ['too big', counterDraft(1, 'poison', 10000, T), 'payload'],
    ['below zero', counterDraft(1, 'poison', -1, T), 'range'],
  ] as const)('rejects %s', (_name, draft, code) => {
    expect(rejection(startedGame(2).state, draft)).toBe(code);
  });

  it('caps at the maximum', () => {
    const game = play([counterDraft(1, 'energy', 9999, T)], startedGame(2));
    expect(rejection(game.state, counterDraft(1, 'energy', 1, T))).toBe('range');
  });

  it('is rejected for a knocked-out seat and outside play', () => {
    const out = play([eliminateDraft(1, 'concede', null, T)], startedGame(2));
    expect(rejection(out.state, counterDraft(1, 'poison', 1, T))).toBe('eliminated');
    const ended = play(
      [{ type: 'game/ended', actor: T, payload: { reason: 'manual' } }],
      startedGame(2),
    );
    expect(rejection(ended.state, counterDraft(1, 'poison', 1, T))).toBe('phase');
  });

  it('undo and redo', () => {
    const before = play([counterDraft(1, 'poison', 2, T)], startedGame(2));
    const after = play([counterDraft(1, 'poison', 3, T)], before);
    const undone = play([revert(lastId(after))], after);
    expect(visible(undone.state)).toEqual(visible(before.state));
  });

  it('refuses to undo an old increase that a later decrease used up', () => {
    let game = play([counterDraft(1, 'poison', 2, T)], startedGame(2));
    const up = lastId(game);
    game = play([counterDraft(1, 'poison', -2, T)], game);
    expect(rejection(game.state, revert(up))).toBe('range');
  });
});

describe('counter/named (custom counters)', () => {
  it('creates, changes, renames and removes a custom counter', () => {
    let game = play([counterNameDraft(1, 'c1', '  Clue ', T)], startedGame(2));
    expect(seatOf(game.state, 1).customCounters).toEqual({ 'custom:c1': 'Clue' });
    game = play([counterDraft(1, 'custom:c1', 4, T)], game);
    game = play([counterNameDraft(1, 'c1', 'Food', T)], game);
    expect(seatOf(game.state, 1).customCounters).toEqual({ 'custom:c1': 'Food' });
    expect(counterValue(seatOf(game.state, 1), 'custom:c1')).toBe(4);
    game = play([counterNameDraft(1, 'c1', null, T)], game);
    expect(seatOf(game.state, 1).customCounters).toEqual({});
    expect(rejection(game.state, counterDraft(1, 'custom:c1', 1, T))).toBe('payload');
    // Undoing the removal brings it back with its value.
    game = play([revert(lastId(game))], game);
    expect(seatOf(game.state, 1).customCounters).toEqual({ 'custom:c1': 'Food' });
    expect(counterValue(seatOf(game.state, 1), 'custom:c1')).toBe(4);
  });

  it('undoing a rename restores the old name; undoing the creation removes it', () => {
    let game = play([counterNameDraft(1, 'c1', 'Clue', T)], startedGame(2));
    const created = lastId(game);
    game = play([counterNameDraft(1, 'c1', 'Food', T)], game);
    const renamed = lastId(game);
    game = play([revert(renamed)], game);
    expect(seatOf(game.state, 1).customCounters).toEqual({ 'custom:c1': 'Clue' });
    game = play([revert(created)], game);
    expect(seatOf(game.state, 1).customCounters).toEqual({});
    // Redoing the creation brings back its name; the rename stays undone.
    game = play([revert(lastId(game))], game);
    expect(seatOf(game.state, 1).customCounters).toEqual({ 'custom:c1': 'Clue' });
  });

  it.each([
    ['an empty name', counterNameDraft(1, 'c1', '  ', T), 'payload'],
    ['a long name', counterNameDraft(1, 'c1', 'x'.repeat(25), T), 'payload'],
    ['removing one that does not exist', counterNameDraft(1, 'c1', null, T), 'target'],
    ['a bad id', counterNameDraft(1, 'a b', 'X', T), 'payload'],
    ['an unknown seat', counterNameDraft(4, 'c1', 'X', T), 'seat'],
  ] as const)('rejects %s', (_name, draft, code) => {
    expect(rejection(startedGame(2).state, draft)).toBe(code);
  });

  it('rejects a rename to the same name', () => {
    const game = play([counterNameDraft(1, 'c1', 'Clue', T)], startedGame(2));
    expect(rejection(game.state, counterNameDraft(1, 'c1', ' Clue', T))).toBe('payload');
  });

  it('limits the number of custom counters per seat', () => {
    const drafts = Array.from({ length: MAX_CUSTOM_COUNTERS }, (_, i) =>
      counterNameDraft(1, `c${i}`, `C${i}`, T),
    );
    const game = play(drafts, startedGame(2));
    expect(rejection(game.state, counterNameDraft(1, 'extra', 'X', T))).toBe('range');
    expect(rejection(game.state, counterNameDraft(1, 'c0', 'Renamed', T))).toBeNull();
    expect(rejection(game.state, counterNameDraft(2, 'extra', 'X', T))).toBeNull();
  });

  it('is rejected for a knocked-out seat and outside play', () => {
    const out = play([eliminateDraft(1, 'concede', null, T)], startedGame(2));
    expect(rejection(out.state, counterNameDraft(1, 'c1', 'X', T))).toBe('eliminated');
    const ended = play(
      [{ type: 'game/ended', actor: T, payload: { reason: 'manual' } }],
      startedGame(2),
    );
    expect(rejection(ended.state, counterNameDraft(1, 'c1', 'X', T))).toBe('phase');
  });
});
