import { describe, expect, it } from 'vitest';
import {
  commanderDamageDraft,
  eliminateDraft,
  passTurnDraft,
  reviveDraft,
  seatTokenDraft,
  tableActionDraft,
} from '../game/drafts';
import type { EventDraft } from '../game/log';
import { setupDrafts } from '../game/setup';
import { initialState } from '../game/state';
import {
  PARTNERS,
  lastId,
  lifeDraft,
  play,
  revert,
  setupFor,
  startedGame,
  type Played as Game,
} from '../game/testkit';
import { TABLE_ACTOR } from '../game/types';
import { moments, played } from './moments';

const T = TABLE_ACTOR;

/** The moments of the last draft applied to `game`. */
function after(game: Game, draft: EventDraft | ((g: Game) => EventDraft)) {
  const next = play([typeof draft === 'function' ? draft(game) : draft], game);
  return { game: next, moments: moments(game.state, next.state) };
}

describe('moments', () => {
  it('nothing before the game is playing', () => {
    const setup = setupDrafts(setupFor(2));
    const created = play(setup.slice(0, 1));
    expect(moments(initialState(), created.state)).toEqual([]);
  });

  it('the first turn starts with the game', () => {
    const drafts = setupDrafts(setupFor(2));
    const before = play(drafts.slice(0, -1));
    const started = play(drafts.slice(-1), before);
    expect(moments(before.state, started.state)).toEqual([
      { kind: 'turn', from: null, to: 1, turn: 1, extra: false, back: false },
    ]);
  });

  it('damage and healing', () => {
    const g = startedGame(2);
    expect(after(g, lifeDraft(2, -7)).moments).toEqual([{ kind: 'life', seat: 2, delta: -7 }]);
    expect(after(g, lifeDraft(1, 3)).moments).toEqual([{ kind: 'life', seat: 1, delta: 3 }]);
  });

  it('commander damage is a slash plus the life loss; partners are separate', () => {
    const g = startedGame(2, 40, [[], PARTNERS]);
    expect(after(g, commanderDamageDraft(1, 2, 1, 6, T)).moments).toEqual([
      { kind: 'commander', seat: 1, from: 2, commanderIdx: 1, amount: 6 },
      { kind: 'life', seat: 1, delta: -6 },
    ]);
  });

  it('a correction of commander damage only gives life back (no slash)', () => {
    const hit = play([commanderDamageDraft(1, 2, 0, 6, T)], startedGame(2));
    expect(after(hit, commanderDamageDraft(1, 2, 0, -2, T)).moments).toEqual([
      { kind: 'life', seat: 1, delta: 2 },
    ]);
  });

  it('a table action is a life moment per seat that changed', () => {
    const g = startedGame(3);
    expect(after(g, (x) => tableActionDraft(x.state, 'drain', 1, 2)).moments).toEqual([
      { kind: 'life', seat: 1, delta: 4 },
      { kind: 'life', seat: 2, delta: -2 },
      { kind: 'life', seat: 3, delta: -2 },
    ]);
  });

  it('defeat with cause and killer, and undo is a revive with the old cause', () => {
    const g = startedGame(3);
    const ko = after(g, eliminateDraft(2, 'commander', 3, T));
    expect(ko.moments).toEqual([{ kind: 'defeat', seat: 2, cause: 'commander', by: 3 }]);
    expect(after(ko.game, revert(lastId(ko.game))).moments).toEqual([
      { kind: 'revive', seat: 2, cause: 'commander' },
    ]);
    expect(after(ko.game, reviveDraft(2, T)).moments).toEqual([
      { kind: 'revive', seat: 2, cause: 'commander' },
    ]);
  });

  it('turn passes, extra turns and undoing a pass', () => {
    const g = startedGame(3);
    const passed = after(g, (x) => passTurnDraft(x.state, T) as EventDraft);
    expect(passed.moments).toEqual([
      { kind: 'turn', from: 1, to: 2, turn: 2, extra: false, back: false },
    ]);
    expect(
      after(passed.game, (x) => passTurnDraft(x.state, T, true) as EventDraft).moments,
    ).toEqual([{ kind: 'turn', from: 2, to: 2, turn: 3, extra: true, back: false }]);
    expect(after(passed.game, revert(lastId(passed.game))).moments).toEqual([
      { kind: 'turn', from: 2, to: 1, turn: 1, extra: false, back: true },
    ]);
  });

  it('Monarch and Initiative fly between seats', () => {
    const g = startedGame(3);
    const taken = after(g, (x) => seatTokenDraft(x.state, 'monarch', 1, T));
    expect(taken.moments).toEqual([{ kind: 'token', token: 'monarch', from: null, to: 1 }]);
    expect(after(taken.game, (x) => seatTokenDraft(x.state, 'monarch', 3, T)).moments).toEqual([
      { kind: 'token', token: 'monarch', from: 1, to: 3 },
    ]);
    expect(after(g, (x) => seatTokenDraft(x.state, 'initiative', 2, T)).moments).toEqual([
      { kind: 'token', token: 'initiative', from: null, to: 2 },
    ]);
  });

  it('the game end is a victory (with or without a winner)', () => {
    const g = startedGame(2);
    const won = after(g, {
      type: 'game/ended',
      actor: T,
      payload: { reason: 'lastStanding', winner: 2 },
    });
    expect(won.moments).toEqual([{ kind: 'victory', winner: 2, turn: 1 }]);
    const none = after(g, { type: 'game/ended', actor: T, payload: { reason: 'manual' } });
    expect(none.moments).toEqual([{ kind: 'victory', winner: null, turn: 1 }]);
    // Undoing the end is no new victory.
    expect(after(won.game, revert(lastId(won.game))).moments).toEqual([]);
  });

  it('a new seat appearing has no moments of its own', () => {
    const g = startedGame(2);
    const fewer = { ...g.state, seats: g.state.seats.slice(0, 1) };
    expect(moments(fewer, g.state)).toEqual([]);
  });

  it('played tags each moment with a unique id, the event and its time', () => {
    const g = startedGame(2);
    const next = play([commanderDamageDraft(1, 2, 0, 3, T)], g);
    const event = next.events.at(-1);
    if (event === undefined) throw new Error('no event');
    const list = played(g.state, next.state, event);
    expect(list.map((m) => m.id)).toEqual([`${event.id}:0`, `${event.id}:1`]);
    expect(list.every((m) => m.eventId === event.id && m.seq === event.seq)).toBe(true);
    expect(list[0]?.at).toBe(event.at);
  });
});
