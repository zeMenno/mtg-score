import { describe, expect, it } from 'vitest';
import { eliminateDraft, tableActionDraft } from './drafts';
import { stampEvent, type EventDraft } from './log';
import { checkEvent } from './reducer';
import type { GameState } from './state';
import {
  casterGains,
  casterMayBeTarget,
  expandTableAction,
  liveTargets,
  opponentsOf,
} from './tableAction';
import { lastId, lifeDraft, play, revert, seatOf, startedGame, visible } from './testkit';
import { TABLE_ACTOR, type SeatId, type TableActionKind } from './types';

const T = TABLE_ACTOR;

function rejection(state: GameState, draft: EventDraft) {
  return checkEvent(state, stampEvent(state, draft, { id: 'probe', at: 0 }));
}

function action(
  kind: TableActionKind,
  from: SeatId,
  targets: SeatId[],
  amount: number,
): EventDraft {
  return { type: 'table/action', actor: T, payload: { kind, from, targets, amount } };
}

const lives = (state: GameState) => state.seats.map((s) => s.life);

describe('table/action', () => {
  it('each opponent loses X', () => {
    const game = startedGame(4);
    const { state } = play([tableActionDraft(game.state, 'eachOpponent', 2, 3)], game);
    expect(lives(state)).toEqual([37, 40, 37, 37]);
  });

  it('drain: each opponent loses X, the caster gains the total', () => {
    const game = startedGame(4);
    const { state } = play([tableActionDraft(game.state, 'drain', 1, 2)], game);
    expect(lives(state)).toEqual([46, 38, 38, 38]);
  });

  it('drain skips knocked-out opponents: they lose nothing and add nothing', () => {
    const game = play([eliminateDraft(3, 'concede', null, T)], startedGame(4));
    // The draft targets the opponents still in the game.
    const draft = tableActionDraft(game.state, 'drain', 1, 2);
    expect(draft.payload.targets).toEqual([2, 4]);
    expect(lives(play([draft], game).state)).toEqual([44, 38, 40, 38]);
    // A stale action that still names seat 3 does the same.
    expect(lives(play([action('drain', 1, [2, 3, 4], 2)], game).state)).toEqual([44, 38, 40, 38]);
  });

  it('lifelink: chosen targets take X damage, the caster gains the damage dealt', () => {
    const game = startedGame(4);
    const { state } = play([tableActionDraft(game.state, 'lifelink', 4, 5, [1, 3])], game);
    expect(lives(state)).toEqual([35, 40, 35, 50]);
  });

  it('lifelink may hit the caster too (damage to each player)', () => {
    const game = startedGame(3, 20);
    const { state } = play([action('lifelink', 1, [1, 2, 3], 2)], game);
    // Caster: −2 + 3 × 2.
    expect(lives(state)).toEqual([24, 18, 18]);
  });

  it('group damage hits the chosen targets only, the caster may be one of them', () => {
    const game = startedGame(4);
    expect(lives(play([tableActionDraft(game.state, 'group', 1, 4, [2, 3])], game).state)).toEqual([
      40, 36, 36, 40,
    ]);
    expect(lives(play([action('group', 1, [1, 2, 3, 4], 1)], game).state)).toEqual([
      39, 39, 39, 39,
    ]);
  });

  it('remembers its expansion and undoes it in one step', () => {
    const before = play([lifeDraft(2, -3)], startedGame(4));
    let game = play([tableActionDraft(before.state, 'drain', 1, 3)], before);
    expect(game.state.entries[lastId(game)]?.changes).toEqual([
      { seat: 1, delta: 9 },
      { seat: 2, delta: -3 },
      { seat: 3, delta: -3 },
      { seat: 4, delta: -3 },
    ]);
    const after = game.state;
    game = play([revert(lastId(game))], game);
    expect(visible(game.state)).toEqual(visible(before.state));
    // Redo applies the same changes, even if someone was knocked out in between.
    game = play([eliminateDraft(3, 'concede', null, T)], game);
    game = play([revert(game.events.at(-2)?.id as string)], game);
    expect(lives(game.state)).toEqual(lives(after));
  });

  it.each([
    ['an unknown kind', action('steal' as TableActionKind, 1, [2], 1), 'payload'],
    ['an unknown caster', action('group', 9, [2], 1), 'seat'],
    ['amount 0', action('group', 1, [2], 0), 'payload'],
    ['a negative amount', action('group', 1, [2], -2), 'payload'],
    ['a fractional amount', action('group', 1, [2], 1.5), 'payload'],
    ['a huge amount', action('group', 1, [2], 10000), 'payload'],
    ['no targets', action('group', 1, [], 1), 'payload'],
    ['duplicate targets', action('group', 1, [2, 2], 1), 'payload'],
    ['an unknown target', action('group', 1, [2, 9], 1), 'seat'],
    ['the caster as drain target', action('drain', 1, [1, 2], 1), 'payload'],
    ['the caster as opponent', action('eachOpponent', 1, [1], 1), 'payload'],
  ] as const)('rejects %s', (_name, draft, code) => {
    expect(rejection(startedGame(3).state, draft)).toBe(code);
  });

  it('rejects an action by a knocked-out caster or when every target is out', () => {
    const game = play([eliminateDraft(2, 'concede', null, T)], startedGame(3));
    expect(rejection(game.state, action('group', 2, [1], 1))).toBe('eliminated');
    expect(rejection(game.state, action('group', 1, [2], 1))).toBe('eliminated');
    const ended = play(
      [{ type: 'game/ended', actor: T, payload: { reason: 'manual' } }],
      startedGame(2),
    );
    expect(rejection(ended.state, action('group', 1, [2], 1))).toBe('phase');
  });
});

describe('table action helpers', () => {
  it('who gains and who may be targeted', () => {
    expect(
      ['eachOpponent', 'drain', 'lifelink', 'group'].map((k) => casterGains(k as TableActionKind)),
    ).toEqual([false, true, true, false]);
    expect(
      ['eachOpponent', 'drain', 'lifelink', 'group'].map((k) =>
        casterMayBeTarget(k as TableActionKind),
      ),
    ).toEqual([false, false, true, true]);
  });

  it('opponents and live targets leave knocked-out seats out', () => {
    const game = play([eliminateDraft(2, 'concede', null, T)], startedGame(4));
    expect(opponentsOf(game.state, 1)).toEqual([2, 3, 4].filter((s) => s !== 2));
    expect(liveTargets(game.state, [4, 2, 9, 1])).toEqual([4, 1]);
  });

  it('expansion merges the caster and drops net-zero seats', () => {
    const { state } = startedGame(2);
    // Lifelink hitting only yourself: −1 + 1 = 0.
    expect(
      expandTableAction(state, { kind: 'lifelink', from: 1, targets: [1], amount: 1 }),
    ).toEqual([]);
    expect(seatOf(state, 1).life).toBe(40);
  });
});
