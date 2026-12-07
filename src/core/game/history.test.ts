import { describe, expect, it } from 'vitest';
import { buildHistory } from './history';
import { lifeDraft, play, revert, startedGame } from './testkit';
import { TABLE_ACTOR } from './types';

describe('buildHistory', () => {
  it('summarises setup as one "started" line', () => {
    const game = startedGame(3, 30);
    expect(buildHistory(game.events)).toEqual([
      {
        kind: 'started',
        id: 'e5',
        seq: 5,
        at: 1005,
        turn: 0,
        active: true,
        revertible: false,
        seatCount: 3,
        startingLife: 30,
      },
    ]);
  });

  it('records life changes with the total right after them', () => {
    const game = play([lifeDraft(1, -3), lifeDraft(1, -4), lifeDraft(2, 5)], startedGame(2));
    const items = buildHistory(game.events).slice(1);
    expect(items.map((i) => (i.kind === 'life' ? [i.seat, i.delta, i.lifeAfter] : null))).toEqual([
      [1, -3, 37],
      [1, -4, 33],
      [2, 5, 45],
    ]);
    expect(items.every((i) => i.active && i.revertible && i.turn === 1)).toBe(true);
  });

  it('marks undone lines and describes undo and redo', () => {
    let game = play([lifeDraft(1, -3)], startedGame(2));
    const life = game.events.at(-1)?.id as string;
    game = play([revert(life)], game);
    const undo = game.events.at(-1)?.id as string;
    game = play([revert(undo)], game);
    const items = buildHistory(game.events);
    const byId = Object.fromEntries(items.map((i) => [i.id, i]));
    expect(byId[life]).toMatchObject({ kind: 'life', active: true, revertible: true });
    expect(byId[undo]).toMatchObject({
      kind: 'revert',
      baseId: life,
      redo: false,
      lifeAfter: 40,
      active: false,
      revertible: false,
    });
    expect(items.at(-1)).toMatchObject({
      kind: 'revert',
      baseId: life,
      redo: true,
      lifeAfter: 37,
      active: true,
      revertible: true,
    });
  });

  it('describes the end of the game and its undo', () => {
    let game = play(
      [{ type: 'game/ended', actor: TABLE_ACTOR, payload: { reason: 'manual', winner: 2 } }],
      startedGame(2),
    );
    const end = game.events.at(-1)?.id as string;
    expect(buildHistory(game.events).at(-1)).toMatchObject({
      kind: 'ended',
      reason: 'manual',
      winner: 2,
      revertible: true,
    });
    game = play([revert(end)], game);
    const items = buildHistory(game.events);
    expect(items.at(-2)).toMatchObject({ kind: 'ended', winner: 2, active: false });
    expect(items.at(-1)).toMatchObject({ kind: 'revert', baseId: end, lifeAfter: null });
    const noWinner = play(
      [{ type: 'game/ended', actor: TABLE_ACTOR, payload: { reason: 'manual' } }],
      startedGame(2),
    );
    expect(buildHistory(noWinner.events).at(-1)).toMatchObject({ kind: 'ended', winner: null });
  });

  it('is empty for an empty log', () => {
    expect(buildHistory([])).toEqual([]);
  });
});
