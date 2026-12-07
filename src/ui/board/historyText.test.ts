import { describe, expect, it } from 'vitest';
import { buildHistory } from '../../core/game/history';
import { lifeDraft, play, revert, startedGame } from '../../core/game/testkit';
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
