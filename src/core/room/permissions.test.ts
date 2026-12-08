import { describe, expect, it } from 'vitest';
import { eliminateDraft } from '../game/drafts';
import { stampEvent, type EventDraft } from '../game/log';
import type { GameState } from '../game/state';
import { play, startedGame } from '../game/testkit';
import { TABLE_ACTOR, type Actor, type GameEvent, type SeatId } from '../game/types';
import { actorFor, checkPermission, involvedSeats, ownSeatAllows } from './permissions';
import type { PermissionMode, Requester } from './types';

const T = TABLE_ACTOR;

function ev(state: GameState, draft: EventDraft, actor: Actor = T): GameEvent {
  return stampEvent(state, { ...draft, actor }, { id: 'probe', at: 0 });
}

const player = (seat: SeatId | null, isHost = false): Requester => ({
  id: `d${seat ?? 'x'}`,
  role: 'player',
  seat,
  isHost,
});
const display = (isHost = false): Requester => ({ id: 'tv', role: 'display', seat: null, isHost });

const { state } = startedGame(4);
const d = (type: EventDraft['type'], payload: unknown): EventDraft =>
  ({ type, actor: T, payload }) as EventDraft;

/** [change, seats allowed to make it under own-seat rules (from seats 1–4)]. */
const matrix: [string, EventDraft, SeatId[]][] = [
  ['life of seat 2', d('life/changed', { seat: 2, delta: -1 }), [2]],
  [
    'commander damage 3 → 2',
    d('cmdr/damage', { target: 2, fromSeat: 3, commanderIdx: 0, amount: 4 }),
    [2, 3],
  ],
  ['poison of seat 2', d('counter/changed', { seat: 2, counter: 'poison', delta: 1 }), [2]],
  ['tax of seat 4', d('counter/changed', { seat: 4, counter: 'tax:0', delta: 2 }), [4]],
  [
    'custom counter of seat 1',
    d('counter/named', { seat: 1, counter: 'custom:a', name: 'Clue' }),
    [1],
  ],
  [
    'drain by seat 3',
    d('table/action', { kind: 'drain', from: 3, targets: [1, 2, 4], amount: 2 }),
    [3],
  ],
  ['monarch to seat 2', d('token/moved', { token: 'monarch', from: null, to: 2 }), [2]],
  ['initiative to nobody', d('token/moved', { token: 'initiative', from: null, to: null }), []],
  ['day', d('token/moved', { token: 'dayNight', from: null, to: 'day' }), [1, 2, 3, 4]],
  [
    'blessing of seat 3',
    d('token/moved', { token: 'citysBlessing', seat: 3, from: false, to: true }),
    [3],
  ],
  ['speed of seat 1', d('token/moved', { token: 'speed', seat: 1, from: 0, to: 1 }), [1]],
  ['pass 1 → 2', d('turn/passed', { from: 1, to: 2 }), [1]],
  ['concede seat 4', d('player/eliminated', { seat: 4, cause: 'concede' }), [4]],
  ['revive seat 4', d('player/revived', { seat: 4 }), [4]],
  ['last standing, seat 2 wins', d('game/ended', { reason: 'lastStanding', winner: 2 }), [2]],
  ['manual end', d('game/ended', { reason: 'manual', winner: 2 }), []],
  ['setup', d('game/started', {}), []],
  ['timer', d('timer/started', { seat: 1 }), []],
];

describe('own-seat permission matrix', () => {
  it.each(matrix)('%s', (_name, draft, allowed) => {
    for (const seat of [1, 2, 3, 4] as SeatId[]) {
      const event = ev(state, draft, seat);
      expect({ seat, ok: ownSeatAllows(state, event, seat) }).toEqual({
        seat,
        ok: allowed.includes(seat),
      });
      const result = checkPermission(state, event, player(seat), 'ownSeat');
      expect(result.allowed).toBe(allowed.includes(seat));
      // Trusted table: every player may.
      expect(checkPermission(state, event, player(seat), 'trusted')).toEqual({
        allowed: true,
        byHost: false,
      });
      // The host may always, marked byHost when only host rights allow it.
      expect(checkPermission(state, event, player(seat, true), 'ownSeat')).toEqual({
        allowed: true,
        byHost: !allowed.includes(seat),
      });
    }
  });

  it('a player takes the turn when the active player is out', () => {
    const game = play([eliminateDraft(1, 'life', null, T)], startedGame(3));
    const pass = ev(game.state, d('turn/passed', { from: 1, to: 2 }), 2);
    expect(ownSeatAllows(game.state, pass, 2)).toBe(true);
    expect(
      ownSeatAllows(game.state, ev(game.state, d('turn/passed', { from: 1, to: 2 }), 3), 3),
    ).toBe(false);
    expect(ownSeatAllows(state, ev(state, d('turn/passed', { from: 1, to: 2 }), 2), 2)).toBe(false);
  });

  it('undo and redo follow the seats involved in the original change', () => {
    const game = play(
      [d('cmdr/damage', { target: 2, fromSeat: 3, commanderIdx: 0, amount: 4 })],
      startedGame(4),
    );
    const id = game.events.at(-1)?.id as string;
    const undo = d('event/reverted', { eventId: id });
    for (const seat of [1, 2, 3, 4] as SeatId[]) {
      expect(ownSeatAllows(game.state, ev(game.state, undo, seat), seat)).toBe(
        seat === 2 || seat === 3,
      );
    }
    const undone = play([{ ...undo, actor: 2 }], game);
    const redo = d('event/reverted', { eventId: undone.events.at(-1)?.id });
    expect(ownSeatAllows(undone.state, ev(undone.state, redo, 3), 3)).toBe(true);
    expect(ownSeatAllows(undone.state, ev(undone.state, redo, 1), 1)).toBe(false);
    // Reverting something unknown is never allowed.
    expect(ownSeatAllows(state, ev(state, d('event/reverted', { eventId: 'nope' }), 1), 1)).toBe(
      false,
    );
  });
});

describe('checkPermission', () => {
  const life = d('life/changed', { seat: 2, delta: -1 });

  it('requires the actor to be the device’s own seat', () => {
    expect(checkPermission(state, ev(state, life, 3), player(2), 'ownSeat').allowed).toBe(false);
    expect(checkPermission(state, ev(state, life, T), player(2), 'trusted').allowed).toBe(false);
    expect(checkPermission(state, ev(state, life, 3), player(2, true), 'ownSeat').allowed).toBe(
      false,
    );
  });

  it('a display never changes the game; a seatless host acts as the table', () => {
    for (const mode of ['ownSeat', 'trusted'] as PermissionMode[]) {
      expect(checkPermission(state, ev(state, life, T), display(), mode).allowed).toBe(false);
      expect(checkPermission(state, ev(state, life, T), display(true), mode)).toEqual({
        allowed: true,
        byHost: true,
      });
      expect(checkPermission(state, ev(state, life, T), player(null), mode).allowed).toBe(false);
    }
    expect(actorFor(display(true))).toBe(T);
    expect(actorFor(display())).toBeNull();
    expect(actorFor(player(3))).toBe(3);
  });

  it('a device whose seat is not in the game can not play', () => {
    expect(checkPermission(state, ev(state, life, 7), player(7), 'trusted').allowed).toBe(false);
  });
});

describe('involvedSeats', () => {
  it('lists the seats a change touches', () => {
    const cases: [EventDraft, SeatId[]][] = [
      [d('life/changed', { seat: 2, delta: 1 }), [2]],
      [d('counter/changed', { seat: 3, counter: 'poison', delta: 1 }), [3]],
      [d('counter/named', { seat: 1, counter: 'custom:a', name: 'A' }), [1]],
      [d('player/eliminated', { seat: 4, cause: 'life' }), [4]],
      [d('player/revived', { seat: 4 }), [4]],
      [d('timer/started', { seat: 1 }), [1]],
      [d('token/moved', { token: 'citysBlessing', seat: 2, from: false, to: true }), [2]],
      [d('token/moved', { token: 'initiative', from: 1, to: 3 }), [1, 3]],
      [d('cmdr/damage', { target: 2, fromSeat: 3, commanderIdx: 0, amount: 1 }), [2, 3]],
      [d('table/action', { kind: 'group', from: 1, targets: [2, 3], amount: 1 }), [1, 2, 3]],
      [d('token/moved', { token: 'monarch', from: 2, to: null }), [2]],
      [d('token/moved', { token: 'dayNight', from: null, to: 'day' }), []],
      [d('token/moved', { token: 'speed', seat: 4, from: 0, to: 1 }), [4]],
      [d('turn/passed', { from: 1, to: 2 }), [1, 2]],
      [d('game/ended', { reason: 'manual' }), []],
      [d('game/ended', { reason: 'manual', winner: 3 }), [3]],
      [d('timer/paused', { seat: 2 }), [2]],
      [d('event/reverted', { eventId: 'x' }), []],
    ];
    for (const [draft, seats] of cases) expect(involvedSeats(ev(state, draft))).toEqual(seats);
  });
});
