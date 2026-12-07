import { describe, expect, it } from 'vitest';
import { isEventOf, prepareEvent, sequenceEvent, stampEvent } from './log';
import {
  SNAPSHOT_INTERVAL,
  isUsableSnapshot,
  replay,
  restore,
  shouldSnapshot,
  takeSnapshot,
} from './replay';
import { STATE_VERSION } from './state';
import { lifeDraft, play, revert, startedGame } from './testkit';
import { TABLE_ACTOR, isRevertible } from './types';
import { canRevert, entriesNewestFirst, revertDraft, undoDraft, undoTarget } from './undo';

describe('event log API', () => {
  it('prepares an unsequenced event (a P3 intent) and sequences it later', () => {
    const draft = lifeDraft(1, -3);
    const intent = prepareEvent(draft, { id: 'id1', at: 77 }, 4);
    expect(intent).toEqual({ ...draft, id: 'id1', at: 77, turn: 4 });
    expect('seq' in intent).toBe(false);
    expect(sequenceEvent(intent, 12)).toEqual({ ...intent, seq: 12 });
  });

  it('stampEvent uses the next seq and the current turn', () => {
    const { state } = startedGame(2);
    expect(stampEvent(state, lifeDraft(1, 1), { id: 'a', at: 1 })).toMatchObject({
      seq: state.seq + 1,
      turn: state.turn,
    });
  });

  it('isEventOf narrows by type', () => {
    const { events } = startedGame(1);
    expect(isEventOf(events[0] as never, 'game/created')).toBe(true);
    expect(isEventOf(events[0] as never, 'game/started')).toBe(false);
  });

  it('isRevertible matches the undoable types', () => {
    const game = play([lifeDraft(1, 2)], startedGame(1));
    expect(game.events.map(isRevertible)).toEqual([false, false, false, true]);
  });
});

describe('snapshots', () => {
  it('are due every SNAPSHOT_INTERVAL events', () => {
    expect(SNAPSHOT_INTERVAL).toBe(50);
    expect([0, 1, 49, 50, 51, 100].map(shouldSnapshot)).toEqual([
      false,
      false,
      false,
      true,
      false,
      true,
    ]);
  });

  it('carry the state version and seq', () => {
    const { state } = startedGame(2);
    expect(takeSnapshot(state)).toEqual({ version: STATE_VERSION, seq: state.seq, state });
  });

  it('are only used when version and seq match', () => {
    const { state } = startedGame(2);
    const good = takeSnapshot(state);
    expect(isUsableSnapshot(good)).toBe(true);
    expect(isUsableSnapshot({ ...good, version: 99 })).toBe(false);
    expect(isUsableSnapshot({ ...good, state: { ...state, version: 99 as never } })).toBe(false);
    // A P1 snapshot (state version 1) is ignored and the log replayed instead.
    expect(
      isUsableSnapshot({ ...good, version: 1, state: { ...state, version: 1 as never } }),
    ).toBe(false);
    expect(isUsableSnapshot({ ...good, seq: good.seq + 1 })).toBe(false);
  });

  it('restore falls back to a full replay without usable snapshots', () => {
    const game = play([lifeDraft(1, -1), lifeDraft(2, -2)], startedGame(2));
    const stale = { ...takeSnapshot(replay(game.events.slice(0, 5))), version: 0 };
    const ahead = takeSnapshot({ ...game.state, seq: 99 });
    expect(restore(game.events, [])).toEqual(game.state);
    expect(restore(game.events, [stale, { ...ahead, seq: 99 }])).toEqual(game.state);
  });

  it('restore picks the newest usable snapshot', () => {
    const game = play([lifeDraft(1, -1), lifeDraft(2, -2), lifeDraft(1, -4)], startedGame(2));
    const early = takeSnapshot(replay(game.events.slice(0, 5)));
    const late = takeSnapshot(replay(game.events.slice(0, 6)));
    // A poisoned early snapshot proves the late one is used.
    const poisoned = { ...early, state: { ...early.state, startingLife: -1 } };
    expect(restore(game.events, [late, poisoned])).toEqual(game.state);
    expect(restore(game.events, [poisoned, late])).toEqual(game.state);
  });
});

describe('undo helpers', () => {
  it('undo walks back through life changes, skipping undo events', () => {
    let game = play([lifeDraft(1, -1), lifeDraft(2, -2)], startedGame(2));
    const [first, second] = game.events.slice(-2).map((e) => e.id);
    expect(undoTarget(game.state)).toBe(second);
    game = play([undoDraft(game.state, TABLE_ACTOR) as never], game);
    expect(undoTarget(game.state)).toBe(first);
    game = play([undoDraft(game.state, TABLE_ACTOR) as never], game);
    expect(undoTarget(game.state)).toBeNull();
    expect(undoDraft(game.state, TABLE_ACTOR)).toBeNull();
  });

  it('undo reopens an ended game first', () => {
    const game = play(
      [lifeDraft(1, -1), { type: 'game/ended', actor: TABLE_ACTOR, payload: { reason: 'manual' } }],
      startedGame(2),
    );
    expect(undoTarget(game.state)).toBe(game.events.at(-1)?.id);
  });

  it('nothing to undo right after the start', () => {
    expect(undoTarget(startedGame(3).state)).toBeNull();
  });

  it('canRevert and revertDraft', () => {
    const game = play([lifeDraft(1, -1)], startedGame(2));
    const id = game.events.at(-1)?.id as string;
    expect(canRevert(game.state, id)).toBe(true);
    expect(canRevert(game.state, 'e1')).toBe(false);
    expect(revertDraft(id, 2)).toEqual({
      type: 'event/reverted',
      actor: 2,
      payload: { eventId: id },
    });
    const after = play([revert(id)], game);
    expect(canRevert(after.state, id)).toBe(false);
    expect(entriesNewestFirst(after.state).map((e) => e.event.type)).toEqual([
      'event/reverted',
      'life/changed',
    ]);
  });
});
