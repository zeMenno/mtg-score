import { describe, expect, it } from 'vitest';
import { eliminateDraft, passTurnDraft } from '../../core/game/drafts';
import { play, startedGame } from '../../core/game/testkit';
import { TABLE_ACTOR } from '../../core/game/types';
import { roomUrl } from './roomUrl';
import { canPassTurn } from './turn';
import { formatDuration } from './useNow';

describe('canPassTurn', () => {
  it('the active player may pass; others may not', () => {
    const { state } = startedGame(3);
    expect(canPassTurn(state, 1)).toBe(true);
    expect(canPassTurn(state, 2)).toBe(false);
    expect(canPassTurn(state, null)).toBe(false);
  });

  it('the next player takes the turn when the active player is out', () => {
    const game = play([eliminateDraft(1, 'concede', null, TABLE_ACTOR)], startedGame(3));
    expect(canPassTurn(game.state, 1)).toBe(false);
    expect(canPassTurn(game.state, 2)).toBe(true);
    expect(canPassTurn(game.state, 3)).toBe(false);
  });

  it('nobody passes outside a running game', () => {
    let game = startedGame(2);
    game = play([{ type: 'game/ended', actor: TABLE_ACTOR, payload: { reason: 'manual' } }], game);
    expect(canPassTurn(game.state, 1)).toBe(false);
    const draft = passTurnDraft(startedGame(2).state, TABLE_ACTOR);
    expect(draft?.payload).toEqual({ from: 1, to: 2 });
  });
});

describe('formatDuration', () => {
  it.each([
    [0, '0:00'],
    [-5, '0:00'],
    [1999, '0:01'],
    [102_000, '1:42'],
    [725_000, '12:05'],
    [3_723_000, '1:02:03'],
  ])('%i ms → %s', (ms, text) => {
    expect(formatDuration(ms)).toBe(text);
  });
});

describe('roomUrl', () => {
  it('is <origin><base>r/<number>', () => {
    expect(roomUrl('123456', 'https://zemenno.github.io')).toBe(
      'https://zemenno.github.io/r/123456',
    );
    expect(roomUrl('000001')).toBe(`${window.location.origin}/r/000001`);
  });
});
