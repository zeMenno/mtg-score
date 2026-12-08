import { describe, expect, it } from 'vitest';
import { buildHistory } from './history';
import {
  commanderDamageDraft as cmdr,
  counterDraft,
  counterNameDraft,
  eliminateDraft,
  reviveDraft,
  seatTokenDraft,
} from './drafts';
import { PARTNERS, lifeDraft, play, revert, startedGame } from './testkit';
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
        byHost: false,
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

describe('buildHistory (P2 events)', () => {
  const T = TABLE_ACTOR;

  it('commander damage with the totals right after', () => {
    const game = play(
      [cmdr(1, 2, 1, 7, T), cmdr(1, 2, 1, -2, T)],
      startedGame(2, 40, [[], PARTNERS]),
    );
    expect(buildHistory(game.events).slice(1)).toEqual([
      expect.objectContaining({
        kind: 'cmdr',
        target: 1,
        fromSeat: 2,
        commanderIdx: 1,
        amount: 7,
        totalAfter: 7,
        lifeAfter: 33,
        // Undoing the hit alone would leave −2 after the correction.
        revertible: false,
      }),
      expect.objectContaining({ kind: 'cmdr', amount: -2, totalAfter: 5, lifeAfter: 35 }),
    ]);
  });

  it('counters, with the name of custom counters', () => {
    const game = play(
      [
        counterDraft(1, 'poison', 3, T),
        counterNameDraft(1, 'c1', 'Clue', T),
        counterDraft(1, 'custom:c1', 2, T),
        counterNameDraft(1, 'c1', 'Food', T),
        counterNameDraft(1, 'c1', null, T),
      ],
      startedGame(2),
    );
    expect(buildHistory(game.events).slice(1)).toEqual([
      expect.objectContaining({
        kind: 'counter',
        counter: 'poison',
        delta: 3,
        valueAfter: 3,
        name: null,
      }),
      expect.objectContaining({ kind: 'counterName', name: 'Clue', previous: null }),
      expect.objectContaining({
        kind: 'counter',
        counter: 'custom:c1',
        valueAfter: 2,
        name: 'Clue',
      }),
      expect.objectContaining({ kind: 'counterName', name: 'Food', previous: 'Clue' }),
      expect.objectContaining({ kind: 'counterName', name: null, previous: 'Food' }),
    ]);
  });

  it('tokens, knockouts and revives', () => {
    let game = startedGame(3);
    game = play([seatTokenDraft(game.state, 'monarch', 2, T)], game);
    game = play([eliminateDraft(1, 'commander', 3, T), eliminateDraft(2, 'poison', null, T)], game);
    game = play([reviveDraft(1, T)], game);
    expect(buildHistory(game.events).slice(1)).toEqual([
      expect.objectContaining({ kind: 'token', move: { token: 'monarch', from: null, to: 2 } }),
      expect.objectContaining({ kind: 'eliminated', seat: 1, cause: 'commander', by: 3, order: 1 }),
      expect.objectContaining({ kind: 'eliminated', seat: 2, cause: 'poison', by: null, order: 2 }),
      expect.objectContaining({ kind: 'revived', seat: 1 }),
    ]);
  });

  it('table actions with their changes, lives after and skipped targets', () => {
    let game = play([eliminateDraft(3, 'concede', null, T)], startedGame(4));
    game = play(
      [
        {
          type: 'table/action',
          actor: 1,
          payload: { kind: 'drain', from: 1, targets: [2, 3, 4], amount: 2 },
        },
      ],
      game,
    );
    expect(buildHistory(game.events).at(-1)).toEqual(
      expect.objectContaining({
        kind: 'tableAction',
        action: 'drain',
        from: 1,
        amount: 2,
        changes: [
          { seat: 1, delta: 4 },
          { seat: 2, delta: -2 },
          { seat: 4, delta: -2 },
        ],
        hit: [2, 4],
        gained: 4,
        skipped: [3],
      }),
    );
  });

  it('group damage gains nothing', () => {
    const game = play(
      [
        {
          type: 'table/action',
          actor: 1,
          payload: { kind: 'group', from: 1, targets: [1, 2], amount: 3 },
        },
      ],
      startedGame(2),
    );
    expect(buildHistory(game.events).at(-1)).toMatchObject({ hit: [1, 2], gained: 0, skipped: [] });
  });

  it('undo of a P2 event points at its base without a life total', () => {
    let game = play([cmdr(1, 2, 0, 4, T)], startedGame(2));
    const hit = game.events.at(-1)?.id as string;
    game = play([revert(hit)], game);
    expect(buildHistory(game.events).at(-1)).toMatchObject({
      kind: 'revert',
      baseId: hit,
      redo: false,
      lifeAfter: null,
    });
  });
});
