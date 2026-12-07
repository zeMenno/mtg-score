import { describe, expect, it } from 'vitest';
import { counterNameDraft, eliminateDraft, reviveDraft, seatTokenDraft } from './drafts';
import { stampEvent, type EventDraft } from './log';
import { checkEvent } from './reducer';
import { aliveSeats, isAlive, koOrder, type GameState } from './state';
import { lastId, lifeDraft, play, revert, seatOf, startedGame, visible } from './testkit';
import { TABLE_ACTOR, type EliminationCause } from './types';
import { undoDraft } from './undo';

const T = TABLE_ACTOR;

function rejection(state: GameState, draft: EventDraft) {
  return checkEvent(state, stampEvent(state, draft, { id: 'probe', at: 0 }));
}

describe('player/eliminated', () => {
  it.each(['life', 'commander', 'poison', 'concede', 'other'] as EliminationCause[])(
    'knocks a seat out with cause %s',
    (cause) => {
      const game = play(
        [eliminateDraft(2, cause, cause === 'commander' ? 3 : null, T)],
        startedGame(3),
      );
      const out = seatOf(game.state, 2).out;
      expect(out).toEqual({
        cause,
        by: cause === 'commander' ? 3 : null,
        seq: game.state.seq,
        at: 1000 + game.state.seq,
      });
      expect(isAlive(seatOf(game.state, 2))).toBe(false);
      expect(aliveSeats(game.state).map((s) => s.id)).toEqual([1, 3]);
    },
  );

  it('keeps the KO order', () => {
    let game = play([eliminateDraft(3, 'life', null, T)], startedGame(4));
    game = play([eliminateDraft(1, 'poison', null, T)], game);
    expect(koOrder(game.state, 3)).toBe(1);
    expect(koOrder(game.state, 1)).toBe(2);
    expect(koOrder(game.state, 2)).toBeNull();
    expect(koOrder(game.state, 9)).toBeNull();
    // Reviving the first one moves the second up.
    game = play([reviveDraft(3, T)], game);
    expect(koOrder(game.state, 1)).toBe(1);
  });

  it.each([
    ['an unknown seat', eliminateDraft(5, 'life', null, T), 'seat'],
    ['an unknown cause', eliminateDraft(1, 'boredom' as EliminationCause, null, T), 'payload'],
    ['an unknown killer', eliminateDraft(1, 'commander', 7, T), 'seat'],
    ['killing yourself "by" yourself', eliminateDraft(1, 'commander', 1, T), 'payload'],
  ] as const)('rejects %s', (_name, draft, code) => {
    expect(rejection(startedGame(3).state, draft)).toBe(code);
  });

  it('cannot knock out a seat twice; other seats cannot change it while out', () => {
    const game = play([eliminateDraft(1, 'life', null, T)], startedGame(2));
    expect(rejection(game.state, eliminateDraft(1, 'life', null, T))).toBe('eliminated');
    expect(rejection(game.state, lifeDraft(1, 3))).toBe('eliminated');
    expect(rejection(game.state, seatTokenDraft(game.state, 'monarch', 1, T))).toBe('eliminated');
    expect(rejection(game.state, counterNameDraft(1, 'a', 'A', T))).toBe('eliminated');
  });

  it('undo revives, redo knocks out again', () => {
    const before = play([lifeDraft(1, -40)], startedGame(2));
    let game = play([eliminateDraft(1, 'life', null, T)], before);
    expect(undoDraft(game.state, T)?.payload.eventId).toBe(lastId(game));
    game = play([revert(lastId(game))], game);
    expect(visible(game.state)).toEqual(visible(before.state));
    game = play([revert(lastId(game))], game);
    expect(seatOf(game.state, 1).out?.cause).toBe('life');
  });

  it('is only allowed while playing', () => {
    const ended = play(
      [{ type: 'game/ended', actor: T, payload: { reason: 'manual' } }],
      startedGame(2),
    );
    expect(rejection(ended.state, eliminateDraft(1, 'life', null, T))).toBe('phase');
    expect(rejection(ended.state, reviveDraft(1, T))).toBe('phase');
  });
});

describe('player/revived', () => {
  it('brings a knocked-out seat back with its numbers', () => {
    let game = play([lifeDraft(2, -45), eliminateDraft(2, 'life', null, T)], startedGame(3));
    game = play([reviveDraft(2, T)], game);
    expect(seatOf(game.state, 2)).toMatchObject({ out: null, life: -5 });
    // Undoing the revive knocks them out again.
    game = play([revert(lastId(game))], game);
    expect(seatOf(game.state, 2).out?.cause).toBe('life');
  });

  it('newest of knockout and revive wins when older ones are undone', () => {
    let game = play([eliminateDraft(2, 'life', null, T)], startedGame(3));
    const ko = lastId(game);
    game = play([reviveDraft(2, T)], game);
    const back = lastId(game);
    game = play([eliminateDraft(2, 'poison', null, T)], game);
    game = play([revert(ko)], game);
    expect(seatOf(game.state, 2).out?.cause).toBe('poison');
    game = play([revert(back)], game);
    expect(seatOf(game.state, 2).out?.cause).toBe('poison');
  });

  it.each([
    ['a seat that is in the game', reviveDraft(1, T), 'target'],
    ['an unknown seat', reviveDraft(8, T), 'seat'],
  ] as const)('rejects %s', (_name, draft, code) => {
    expect(rejection(startedGame(2).state, draft)).toBe(code);
  });
});
