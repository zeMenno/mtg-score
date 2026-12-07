import { describe, expect, it } from 'vitest';
import { buildHistory } from '../../core/game/history';
import {
  blessingDraft,
  commanderDamageDraft as cmdr,
  counterDraft,
  counterNameDraft,
  dayNightDraft,
  eliminateDraft,
  reviveDraft,
  seatTokenDraft,
  speedDraft,
  tableActionDraft,
  taxDraft,
} from '../../core/game/drafts';
import { PARTNERS, lifeDraft, play, revert, startedGame } from '../../core/game/testkit';
import { createT } from '../../i18n';
import { historyText } from './historyText';
import { colorLabelKey, formatDelta, nameOf, seatColor, seatName } from './seatText';

const t = createT('en');

function lines(events: Parameters<typeof buildHistory>[0], seats = startedGame(2).state.seats) {
  const items = buildHistory(events);
  const byId = new Map(items.map((i) => [i.id, i]));
  return items.map((i) => historyText(i, byId, seats, t));
}

describe('history text', () => {
  it('describes start, losses, gains, undo and redo', () => {
    let game = play([lifeDraft(1, -1), lifeDraft(2, 3)], startedGame(2));
    const loss = game.events[4]?.id as string;
    game = play([revert(loss)], game);
    game = play([revert(game.events.at(-1)?.id as string)], game);
    expect(lines(game.events, game.state.seats)).toEqual([
      'Game started: 2 players, 40 life',
      'P1 lost 1 life (now 39)',
      'P2 gained 3 life (now 43)',
      'Undid: P1 lost 1 life (now 40)',
      'Redid: P1 lost 1 life (now 39)',
    ]);
  });

  it('describes every kind of game end', () => {
    const end = (payload: object) =>
      lines(
        play([{ type: 'game/ended', actor: 'table', payload } as never], startedGame(2)).events,
      ).at(-1);
    expect(end({ reason: 'manual', winner: 2 })).toBe('Game over: P2 wins');
    expect(end({ reason: 'manual' })).toBe('Game over');
    expect(end({ reason: 'abandoned' })).toBe('Game abandoned');
    expect(end({ reason: 'lastStanding', winner: 1 })).toBe(
      'Game over: P1 is the last player standing',
    );
    const ended = play(
      [{ type: 'game/ended', actor: 'table', payload: { reason: 'manual' } }],
      startedGame(2),
    );
    const undone = play([revert(ended.events.at(-1)?.id as string)], ended);
    expect(lines(undone.events).at(-1)).toBe('Undid: Game over');
  });
});

describe('seat text', () => {
  it('names, deltas and colours', () => {
    expect(seatName({ id: 3, name: '' }, t)).toBe('Player 3');
    expect(seatName({ id: 3, name: 'Kim' }, t)).toBe('Kim');
    expect(nameOf(startedGame(2).state.seats, 9, t)).toBe('');
    expect([formatDelta(3), formatDelta(-7), formatDelta(0)]).toEqual(['+3', '−7', '0']);
    expect(seatColor('violet').index).toBe(4);
    expect(seatColor(null, 2).id).toBe('sky');
    expect(seatColor(null, 10).id).toBe('sky');
    expect(colorLabelKey('red')).toBe('color.red');
  });
});

describe('history text (P2)', () => {
  const T = 'table' as const;
  const nl = createT('nl');

  function textOf(game: ReturnType<typeof startedGame>, tr = t) {
    const items = buildHistory(game.events);
    const byId = new Map(items.map((i) => [i.id, i]));
    return items.slice(1).map((i) => historyText(i, byId, game.state.seats, tr));
  }

  it('commander damage, partners, corrections and their undo', () => {
    let game = play(
      [cmdr(1, 2, 1, 7, T), cmdr(1, 2, 1, -2, T), cmdr(2, 1, 0, 3, T)],
      startedGame(2, 40, [[], PARTNERS]),
    );
    game = play([revert(game.events.at(-1)?.id as string)], game);
    expect(textOf(game)).toEqual([
      "P2's Tymna dealt 7 commander damage to P1 (now 7, life 33)",
      "Commander damage from P2's Tymna to P1 corrected by +2 (now 5, life 35)",
      "P1's Commander dealt 3 commander damage to P2 (now 3, life 37)",
      "Undid: P1's Commander dealt 3 commander damage to P2",
    ]);
    expect(textOf(game, nl)[0]).toBe(
      'Tymna van P2 deed 7 commanderschade bij P1 (nu 7, levens 33)',
    );
  });

  it('counters, tax and custom counters', () => {
    const game = play(
      [
        counterDraft(1, 'poison', 3, T),
        counterDraft(1, 'mana:U', 2, T),
        taxDraft(2, 1, 1, T),
        counterNameDraft(1, 'c1', 'Clue', T),
        counterDraft(1, 'custom:c1', 1, T),
        counterNameDraft(1, 'c1', 'Food', T),
        counterNameDraft(1, 'c1', null, T),
      ],
      startedGame(2, 40, [[], PARTNERS]),
    );
    expect(textOf(game)).toEqual([
      'P1: +3 Poison (now 3)',
      'P1: +2 Blue mana (now 2)',
      'P2: +2 commander tax (Tymna) (now 2)',
      'P1 added the counter “Clue”',
      'P1: +1 Clue (now 1)',
      'P1 renamed “Clue” to “Food”',
      'P1 removed the counter “Food”',
    ]);
  });

  it('tokens', () => {
    let game = startedGame(2);
    game = play([seatTokenDraft(game.state, 'monarch', 1, T)], game);
    game = play([seatTokenDraft(game.state, 'monarch', null, T)], game);
    game = play([seatTokenDraft(game.state, 'initiative', 2, T)], game);
    game = play([seatTokenDraft(game.state, 'initiative', null, T)], game);
    game = play([dayNightDraft(game.state, 'day', T)], game);
    game = play([dayNightDraft(game.state, 'night', T)], game);
    game = play([blessingDraft(game.state, 2, true, T)], game);
    game = play([blessingDraft(game.state, 2, false, T)], game);
    game = play([speedDraft(game.state, 1, 1, T)], game);
    expect(textOf(game)).toEqual([
      'P1 became the monarch',
      'Nobody is the monarch',
      'P2 took the initiative',
      'Nobody has the initiative',
      'It became day',
      'It became night',
      "P2 got the City's Blessing",
      "P2's City's Blessing was removed",
      "P1's speed: 0 → 1",
    ]);
  });

  it('knockouts by cause, revive, and the undo of a knockout', () => {
    let game = play(
      [
        eliminateDraft(1, 'commander', 3, T),
        eliminateDraft(2, 'poison', null, T),
        eliminateDraft(3, 'life', null, T),
        eliminateDraft(4, 'concede', null, T),
        reviveDraft(4, T),
        eliminateDraft(4, 'other', null, T),
        eliminateDraft(5, 'commander', null, T),
      ],
      startedGame(5),
    );
    game = play([revert(game.events.at(-1)?.id as string)], game);
    expect(textOf(game)).toEqual([
      'P1 is out: 21 commander damage from P3 (#1)',
      'P2 is out: 10 poison (#2)',
      'P3 is out: no life left (#3)',
      'P4 is out: conceded (#4)',
      'P4 is back in the game',
      'P4 is out: left the game (#4)',
      'P5 is out: 21 commander damage (#5)',
      'Undid: P5 is out: 21 commander damage (#5)',
    ]);
  });

  it('table actions with their life changes', () => {
    let game = play([eliminateDraft(4, 'concede', null, T)], startedGame(4));
    for (const [kind, targets] of [
      ['eachOpponent', []],
      ['drain', []],
      ['lifelink', [2, 3]],
      ['group', [1, 2]],
    ] as const) {
      game = play([tableActionDraft(game.state, kind, 1, 2, targets, T)], game);
    }
    game = play([revert(game.events.at(-1)?.id as string)], game);
    expect(textOf(game).slice(1)).toEqual([
      'P1: each opponent loses 2 (P2 −2, P3 −2)',
      'P1 drained 2 from each opponent and gained 4 (P1 +4, P2 −2, P3 −2)',
      'P1 dealt 2 lifelink damage to P2, P3 and gained 4 (P1 +4, P2 −2, P3 −2)',
      'P1 dealt 2 damage to P1, P2 (P1 −2, P2 −2)',
      'Undid: P1 dealt 2 damage to P1, P2',
    ]);
  });
});
