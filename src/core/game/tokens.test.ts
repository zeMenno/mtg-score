import { describe, expect, it } from 'vitest';
import {
  blessingDraft,
  dayNightDraft,
  eliminateDraft,
  seatTokenDraft,
  speedDraft,
  toggleDayNightDraft,
} from './drafts';
import { stampEvent, type EventDraft } from './log';
import { checkEvent } from './reducer';
import { isRegisterEvent, slotOf, type RegisterEvent } from './registers';
import type { GameState } from './state';
import { lastId, play, revert, seatOf, startedGame, visible } from './testkit';
import { TABLE_ACTOR, type GameEventOf, type TokenMove } from './types';

const T = TABLE_ACTOR;

function rejection(state: GameState, draft: EventDraft) {
  return checkEvent(state, stampEvent(state, draft, { id: 'probe', at: 0 }));
}

function move(payload: TokenMove): EventDraft {
  return { type: 'token/moved', actor: T, payload };
}

describe.each(['monarch', 'initiative'] as const)('%s', (token) => {
  it('is taken, moved and removed; one holder at a time', () => {
    let game = startedGame(3);
    expect(game.state[token]).toBeNull();
    game = play([seatTokenDraft(game.state, token, 2, T)], game);
    expect(game.state[token]).toBe(2);
    expect(game.events.at(-1)?.payload).toEqual({ token, from: null, to: 2 });
    game = play([seatTokenDraft(game.state, token, 3, T)], game);
    expect(game.state[token]).toBe(3);
    game = play([seatTokenDraft(game.state, token, null, T)], game);
    expect(game.state[token]).toBeNull();
  });

  it('rejects a stale from, a no-op and a knocked-out or unknown holder', () => {
    const game = play([seatTokenDraft(startedGame(3).state, token, 1, T)], startedGame(3));
    expect(rejection(game.state, move({ token, from: null, to: 2 }))).toBe('stale');
    expect(rejection(game.state, move({ token, from: 1, to: 1 }))).toBe('payload');
    expect(rejection(game.state, move({ token, from: 1, to: 9 }))).toBe('seat');
    const out = play([eliminateDraft(2, 'concede', null, T)], game);
    expect(rejection(out.state, move({ token, from: 1, to: 2 }))).toBe('eliminated');
  });

  it('undo gives it back to the previous holder', () => {
    const first = play([seatTokenDraft(startedGame(3).state, token, 1, T)], startedGame(3));
    const second = play([seatTokenDraft(first.state, token, 2, T)], first);
    const undone = play([revert(lastId(second))], second);
    expect(undone.state[token]).toBe(1);
    expect(visible(undone.state)).toEqual(visible(first.state));
  });

  it('undoing an older move keeps the newest holder (newest move wins)', () => {
    let game = play([seatTokenDraft(startedGame(3).state, token, 1, T)], startedGame(3));
    const firstMove = lastId(game);
    game = play([seatTokenDraft(game.state, token, 2, T)], game);
    const secondMove = lastId(game);
    game = play([revert(firstMove)], game);
    expect(game.state[token]).toBe(2);
    game = play([revert(secondMove)], game);
    expect(game.state[token]).toBeNull();
    game = play([revert(lastId(game))], game);
    expect(game.state[token]).toBe(2);
  });
});

describe('day/night', () => {
  it('starts as neither, then toggles between day and night', () => {
    let game = startedGame(2);
    expect(game.state.dayNight).toBeNull();
    game = play([toggleDayNightDraft(game.state, T)], game);
    expect(game.state.dayNight).toBe('day');
    game = play([toggleDayNightDraft(game.state, T)], game);
    expect(game.state.dayNight).toBe('night');
    game = play([toggleDayNightDraft(game.state, T)], game);
    expect(game.state.dayNight).toBe('day');
    game = play([dayNightDraft(game.state, 'night', T)], game);
    expect(game.state.dayNight).toBe('night');
  });

  it('undo returns to the previous state, down to neither', () => {
    let game = play([dayNightDraft(startedGame(2).state, 'night', T)], startedGame(2));
    game = play([revert(lastId(game))], game);
    expect(game.state.dayNight).toBeNull();
  });

  it('rejects a stale from, a no-op and an unknown value', () => {
    const game = play([dayNightDraft(startedGame(2).state, 'day', T)], startedGame(2));
    expect(rejection(game.state, move({ token: 'dayNight', from: null, to: 'night' }))).toBe(
      'stale',
    );
    expect(rejection(game.state, move({ token: 'dayNight', from: 'day', to: 'day' }))).toBe(
      'payload',
    );
    expect(
      rejection(game.state, move({ token: 'dayNight', from: 'day', to: 'dusk' as 'day' })),
    ).toBe('payload');
  });
});

describe("City's Blessing", () => {
  it('is given per seat and stays; removing it is a correction', () => {
    let game = play([blessingDraft(startedGame(3).state, 2, true, T)], startedGame(3));
    expect(seatOf(game.state, 2).citysBlessing).toBe(true);
    expect(seatOf(game.state, 1).citysBlessing).toBe(false);
    game = play([blessingDraft(game.state, 1, true, T)], game);
    expect(seatOf(game.state, 1).citysBlessing).toBe(true);
    game = play([blessingDraft(game.state, 2, false, T)], game);
    expect(seatOf(game.state, 2).citysBlessing).toBe(false);
    game = play([revert(lastId(game))], game);
    expect(seatOf(game.state, 2).citysBlessing).toBe(true);
  });

  it('rejects a stale from, a no-op, a non-boolean and a knocked-out seat', () => {
    const { state } = startedGame(2);
    expect(rejection(state, move({ token: 'citysBlessing', seat: 1, from: true, to: false }))).toBe(
      'stale',
    );
    expect(
      rejection(state, move({ token: 'citysBlessing', seat: 1, from: false, to: false })),
    ).toBe('payload');
    expect(
      rejection(state, move({ token: 'citysBlessing', seat: 1, from: false, to: 1 as never })),
    ).toBe('payload');
    expect(rejection(state, move({ token: 'citysBlessing', seat: 3, from: false, to: true }))).toBe(
      'seat',
    );
    const out = play([eliminateDraft(1, 'concede', null, T)], startedGame(2));
    expect(rejection(out.state, blessingDraft(out.state, 1, true, T))).toBe('eliminated');
  });
});

describe('speed', () => {
  it('goes up one step at a time to 4 and can be corrected down', () => {
    let game = startedGame(2);
    for (let to = 1; to <= 4; to++) {
      game = play([speedDraft(game.state, 1, to, T)], game);
      expect(seatOf(game.state, 1).speed).toBe(to);
    }
    expect(rejection(game.state, speedDraft(game.state, 1, 5, T))).toBe('payload'); // clamped to 4 = no-op
    expect(rejection(game.state, move({ token: 'speed', seat: 1, from: 4, to: 5 }))).toBe(
      'payload',
    );
    game = play([speedDraft(game.state, 1, 2, T)], game);
    expect(seatOf(game.state, 1).speed).toBe(2);
    game = play([revert(lastId(game))], game);
    expect(seatOf(game.state, 1).speed).toBe(4);
  });

  it('undoing the only speed change returns to 0', () => {
    let game = play([speedDraft(startedGame(2).state, 2, 3, T)], startedGame(2));
    game = play([revert(lastId(game))], game);
    expect(seatOf(game.state, 2).speed).toBe(0);
  });

  it('clamps drafts to 0–4', () => {
    const { state } = startedGame(2);
    expect(speedDraft(state, 1, 9, T).payload).toMatchObject({ from: 0, to: 4 });
    expect(speedDraft(state, 1, -3, T).payload).toMatchObject({ from: 0, to: 0 });
    expect(speedDraft(state, 7, 1, T).payload).toMatchObject({ from: 0, to: 1 });
    expect(blessingDraft(state, 7, true, T).payload).toMatchObject({ from: false });
  });

  it('rejects a stale from, out-of-range values and knocked-out seats', () => {
    const { state } = startedGame(2);
    expect(rejection(state, move({ token: 'speed', seat: 1, from: 1, to: 2 }))).toBe('stale');
    expect(rejection(state, move({ token: 'speed', seat: 1, from: 0, to: -1 }))).toBe('payload');
    expect(rejection(state, move({ token: 'speed', seat: 1, from: 0, to: 1.5 }))).toBe('payload');
    const out = play([eliminateDraft(1, 'concede', null, T)], startedGame(2));
    expect(rejection(out.state, speedDraft(out.state, 1, 1, T))).toBe('eliminated');
  });
});

describe('token/moved in general', () => {
  it('rejects unknown tokens and anything outside play', () => {
    const { state } = startedGame(2);
    expect(rejection(state, move({ token: 'crown' } as unknown as TokenMove))).toBe('payload');
    const ended = play(
      [{ type: 'game/ended', actor: T, payload: { reason: 'manual' } }],
      startedGame(2),
    );
    expect(rejection(ended.state, seatTokenDraft(ended.state, 'monarch', 1, T))).toBe('phase');
  });

  it('slots: global tokens share one slot, seat tokens one per seat', () => {
    const e = (payload: TokenMove): RegisterEvent =>
      ({
        id: 'x',
        seq: 1,
        turn: 1,
        actor: T,
        at: 0,
        type: 'token/moved',
        payload,
      }) satisfies GameEventOf<'token/moved'>;
    expect(slotOf(e({ token: 'monarch', from: null, to: 1 }))).toBe('monarch');
    expect(slotOf(e({ token: 'dayNight', from: null, to: 'day' }))).toBe('dayNight');
    expect(slotOf(e({ token: 'speed', seat: 2, from: 0, to: 1 }))).toBe('speed:2');
    expect(slotOf(e({ token: 'citysBlessing', seat: 3, from: false, to: true }))).toBe(
      'citysBlessing:3',
    );
    expect(isRegisterEvent(e({ token: 'monarch', from: null, to: 1 }))).toBe(true);
  });
});
