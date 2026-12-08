import { describe, expect, it } from 'vitest';
import { eliminateDraft, passTurnDraft } from './drafts';
import { buildHistory } from './history';
import { stampEvent, type EventDraft, type EventDraftOf } from './log';
import { checkEvent } from './reducer';
import { setupDrafts } from './setup';
import { initialState, nextAliveSeat, type GameState } from './state';
import { lastId, lifeDraft, play, revert, setupFor, startedGame, visible } from './testkit';
import { TABLE_ACTOR } from './types';
import { canRevert, undoDraft } from './undo';

const T = TABLE_ACTOR;

function rejection(state: GameState, draft: EventDraft) {
  return checkEvent(state, stampEvent(state, draft, { id: 'probe', at: 0 }));
}

function pass(from: number, to: number, extra?: boolean): EventDraftOf<'turn/passed'> {
  return {
    type: 'turn/passed',
    actor: T,
    payload: extra === undefined ? { from, to } : { from, to, extra },
  };
}

function next(state: GameState, extra = false): EventDraft {
  const draft = passTurnDraft(state, T, extra);
  if (draft === null) throw new Error('no pass possible');
  return draft;
}

describe('game start', () => {
  it('starts turn 1 with seat 1 when no first player is given', () => {
    const { state, events } = startedGame(3);
    expect(state.turn).toBe(1);
    expect(state.activeSeat).toBe(1);
    expect(state.turnStartedAt).toBe(events.at(-1)?.at);
  });

  it('starts with the chosen first player', () => {
    const drafts = setupDrafts(setupFor(4));
    const started = drafts.at(-1) as EventDraftOf<'game/started'>;
    const game = play([...drafts.slice(0, -1), { ...started, payload: { first: 3 } }]);
    expect(game.state.activeSeat).toBe(3);
  });

  it('rejects an unknown first player', () => {
    const drafts = setupDrafts(setupFor(2));
    const setup = play(drafts.slice(0, -1));
    const started = { type: 'game/started', actor: T, payload: { first: 5 } } as EventDraft;
    expect(rejection(setup.state, started)).toBe('seat');
  });

  it('has no active seat before the game starts', () => {
    expect(initialState().activeSeat).toBeNull();
    expect(passTurnDraft(initialState(), T)).toBeNull();
  });
});

describe('passing the turn', () => {
  it('goes round the table in seat order and counts turns', () => {
    let game = startedGame(3);
    const order: number[] = [];
    for (let i = 0; i < 4; i++) {
      game = play([next(game.state)], game);
      order.push(game.state.activeSeat as number);
    }
    expect(order).toEqual([2, 3, 1, 2]);
    expect(game.state.turn).toBe(5);
    expect(game.state.turnStartedAt).toBe(game.events.at(-1)?.at);
  });

  it('stamps events with the turn they happened in', () => {
    let game = startedGame(2);
    game = play([lifeDraft(1, -1), next(game.state)], game);
    game = play([lifeDraft(2, -2)], game);
    expect(game.events.slice(-3).map((e) => e.turn)).toEqual([1, 1, 2]);
  });

  it('skips players who are out', () => {
    let game = startedGame(4);
    game = play([eliminateDraft(2, 'concede', null, T), eliminateDraft(3, 'life', null, T)], game);
    expect(passTurnDraft(game.state, T)?.payload).toEqual({ from: 1, to: 4 });
    game = play([next(game.state)], game);
    expect(passTurnDraft(game.state, T)?.payload).toEqual({ from: 4, to: 1 });
  });

  it('passes from a player who was knocked out during their turn', () => {
    let game = startedGame(3);
    game = play([eliminateDraft(1, 'life', null, T)], game);
    expect(game.state.activeSeat).toBe(1);
    game = play([next(game.state)], game);
    expect(game.state.activeSeat).toBe(2);
  });

  it('keeps the turn with the last player standing', () => {
    let game = startedGame(2);
    game = play([eliminateDraft(2, 'life', null, T)], game);
    expect(passTurnDraft(game.state, T)?.payload).toEqual({ from: 1, to: 1 });
    game = play([next(game.state)], game);
    expect(game.state.turn).toBe(2);
  });

  it('an extra turn stays with the same player and is a new turn', () => {
    let game = startedGame(3);
    game = play([next(game.state, true)], game);
    expect(game.events.at(-1)?.payload).toEqual({ from: 1, to: 1, extra: true });
    expect(game.state.activeSeat).toBe(1);
    expect(game.state.turn).toBe(2);
    game = play([next(game.state)], game);
    expect(game.state.activeSeat).toBe(2);
  });

  it('rejects a stale or wrong pass', () => {
    const { state } = startedGame(3);
    expect(rejection(state, pass(2, 3))).toBe('stale');
    expect(rejection(state, pass(1, 3))).toBe('payload');
    expect(rejection(state, pass(1, 2, true))).toBe('payload');
    expect(rejection(state, pass(1, 1))).toBe('payload');
    expect(rejection(state, pass(1, 9))).toBe('seat');
    expect(rejection(state, pass(9, 1))).toBe('seat');
    const odd = { ...pass(1, 2), payload: { from: 1, to: 2, extra: 'yes' } } as unknown;
    expect(rejection(state, odd as EventDraft)).toBe('payload');
  });

  it('rejects passing to a player who is out', () => {
    let game = startedGame(3);
    game = play([eliminateDraft(2, 'life', null, T)], game);
    expect(rejection(game.state, pass(1, 2))).toBe('eliminated');
  });

  it('only passes while the game is being played', () => {
    const setup = play(setupDrafts(setupFor(2)).slice(0, -1));
    expect(rejection(setup.state, pass(1, 2))).toBe('phase');
    let game = startedGame(2);
    game = play([{ type: 'game/ended', actor: T, payload: { reason: 'manual' } }], game);
    expect(rejection(game.state, pass(1, 2))).toBe('phase');
  });

  it('has nobody to pass to when everyone is out', () => {
    let game = startedGame(2);
    game = play([eliminateDraft(1, 'life', null, T), eliminateDraft(2, 'life', null, T)], game);
    expect(nextAliveSeat(game.state, 1)).toBeNull();
    expect(passTurnDraft(game.state, T)).toBeNull();
  });
});

describe('undoing a pass', () => {
  it('gives the turn back, with the turn number and start time', () => {
    let game = startedGame(3);
    game = play([next(game.state)], game);
    game = play([next(game.state)], game);
    const before = game;
    game = play([next(game.state)], game);
    expect(undoDraft(game.state, T)?.payload.eventId).toBe(lastId(game));
    game = play([revert(lastId(game))], game);
    expect(visible(game.state)).toEqual(visible(before.state));
    expect(game.state.turnStartedAt).toBe(before.events.at(-1)?.at);
  });

  it('goes back to the game start time after undoing the first pass', () => {
    let game = startedGame(2);
    const startedAt = game.state.turnStartedAt;
    game = play([next(game.state)], game);
    game = play([revert(lastId(game))], game);
    expect(game.state.turnStartedAt).toBe(startedAt);
    expect(game.state.activeSeat).toBe(1);
    expect(game.state.turn).toBe(1);
  });

  it('only undoes the newest pass', () => {
    let game = startedGame(3);
    game = play([next(game.state)], game);
    const first = lastId(game);
    game = play([next(game.state)], game);
    expect(canRevert(game.state, first)).toBe(false);
    expect(rejection(game.state, revert(first))).toBe('stale');
    game = play([revert(lastId(game))], game);
    expect(canRevert(game.state, first)).toBe(true);
  });

  it('redoes a pass only when it continues from the current player', () => {
    let game = startedGame(3);
    game = play([next(game.state)], game);
    const first = lastId(game);
    game = play([next(game.state)], game);
    const second = lastId(game);
    game = play([revert(second)], game);
    const undoSecond = lastId(game);
    game = play([revert(first)], game);
    // The second pass (2 → 3) can't be redone while seat 1 is active again.
    expect(canRevert(game.state, undoSecond)).toBe(false);
    game = play([revert(lastId(game))], game);
    expect(game.state.activeSeat).toBe(2);
    expect(canRevert(game.state, undoSecond)).toBe(true);
    game = play([revert(undoSecond)], game);
    expect(game.state.activeSeat).toBe(3);
    expect(game.state.turn).toBe(3);
  });

  it('may not be redone after a newer pass', () => {
    let game = startedGame(3);
    game = play([next(game.state)], game);
    game = play([revert(lastId(game))], game);
    const undo = lastId(game);
    game = play([next(game.state)], game);
    expect(game.state.activeSeat).toBe(2);
    expect(canRevert(game.state, undo)).toBe(false);
  });
});

describe('history', () => {
  it('describes passes and extra turns with the turn they start', () => {
    let game = startedGame(2);
    game = play([next(game.state)], game);
    game = play([next(game.state, true)], game);
    const items = buildHistory(game.events).filter((i) => i.kind === 'turn');
    expect(items.map((i) => [i.from, i.to, i.extra, i.turnAfter, i.turn])).toEqual([
      [1, 2, false, 2, 1],
      [2, 2, true, 3, 2],
    ]);
  });

  it('marks changes the host made for someone else', () => {
    const game = startedGame(2);
    const event = { ...stampEvent(game.state, lifeDraft(2, -1), { id: 'x', at: 5 }), byHost: true };
    const items = buildHistory([...game.events, event as typeof event & { byHost: true }]);
    expect(items.at(-1)?.byHost).toBe(true);
    expect(items[0]?.byHost).toBe(false);
  });
});
