import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { replay } from '../game/replay';
import { stampEvent } from '../game/log';
import { applyEvent } from '../game/reducer';
import { initialState } from '../game/state';
import {
  applyLobbyOp,
  createMeta,
  deviceAtSeat,
  kick,
  moveSeat,
  pickFirst,
  seatIdOf,
  seatOfDevice,
  setFirst,
  setGame,
  setLocked,
  setMode,
  setSeatCount,
  setStartingLife,
  startDrafts,
  upsertDevice,
  withHost,
} from './lobby';
import type { RoomMeta } from './types';

const host = { id: 'h', name: '  Menno ', role: 'player' as const };

function withGuests(): RoomMeta {
  let meta = createMeta(host);
  meta = upsertDevice(meta, { id: 'a', name: 'Anna', role: 'player' });
  meta = upsertDevice(meta, { id: 'b', name: 'Bas', role: 'player' });
  meta = upsertDevice(meta, { id: 'tv', name: 'TV', role: 'display' });
  return meta;
}

function ok(result: ReturnType<typeof applyLobbyOp>): RoomMeta {
  if (!result.ok) throw new Error(result.reason);
  return result.meta;
}

function play(meta: RoomMeta) {
  let state = initialState();
  for (const [i, draft] of startDrafts(meta).entries()) {
    state = applyEvent(state, stampEvent(state, draft, { id: `e${i}`, at: i }));
  }
  return state;
}

describe('room meta', () => {
  it('starts with four seats, the host in seat 1', () => {
    const meta = createMeta(host);
    expect(meta.seats.map((s) => [s.key, s.name, s.color])).toEqual([
      ['s1', 'Menno', 'red'],
      ['s2', '', 'sky'],
      ['s3', '', 'yellow'],
      ['s4', '', 'violet'],
    ]);
    expect(meta).toMatchObject({ rev: 1, epoch: 1, hostId: 'h', locked: false, mode: 'ownSeat' });
    expect(seatOfDevice(meta, 'h')).toBe(1);
    expect(seatIdOf(meta, 'nope')).toBeNull();
    expect(seatIdOf(meta, null)).toBeNull();
    expect(deviceAtSeat(meta, 1)?.id).toBe('h');
    expect(deviceAtSeat(meta, 2)).toBeUndefined();
    expect(deviceAtSeat(meta, 9)).toBeUndefined();
  });

  it('a display host takes no seat', () => {
    const meta = createMeta({ id: 'tv', name: 'TV', role: 'display' });
    expect(meta.devices[0]?.seat).toBeNull();
    expect(meta.seats.every((s) => s.name === '')).toBe(true);
  });

  it('adds devices, refreshes names and roles, and keeps a rejoining device’s seat', () => {
    let meta = withGuests();
    expect(meta.devices.map((d) => d.id)).toEqual(['h', 'a', 'b', 'tv']);
    meta = ok(applyLobbyOp(meta, 'a', { op: 'claim', seat: 's2' }));
    expect(upsertDevice(meta, { id: 'a', name: 'Anna', role: 'player' })).toBe(meta);
    const renamed = upsertDevice(meta, { id: 'a', name: 'Annie', role: 'player' });
    expect(renamed.seats[1]?.name).toBe('Annie');
    expect(renamed.rev).toBe(meta.rev + 1);
    const display = upsertDevice(meta, { id: 'a', name: 'Anna', role: 'display' });
    expect(display.devices.find((d) => d.id === 'a')?.seat).toBeNull();
    // In a game the seat names are fixed.
    const playing = setGame(meta, 'g');
    expect(upsertDevice(playing, { id: 'a', name: 'Annie', role: 'player' }).seats[1]?.name).toBe(
      'Anna',
    );
  });

  it('claims seats: free ones only, players only, one seat per device', () => {
    let meta = withGuests();
    meta = ok(applyLobbyOp(meta, 'a', { op: 'claim', seat: 's2' }));
    expect(seatIdOf(meta, 's2')).toBe(2);
    expect(meta.seats[1]?.name).toBe('Anna');
    expect(applyLobbyOp(meta, 'b', { op: 'claim', seat: 's2' })).toEqual({
      ok: false,
      reason: 'seatTaken',
    });
    expect(applyLobbyOp(meta, 'a', { op: 'claim', seat: 's2' })).toEqual({ ok: true, meta });
    expect(applyLobbyOp(meta, 'tv', { op: 'claim', seat: 's3' })).toEqual({
      ok: false,
      reason: 'permission',
    });
    expect(applyLobbyOp(meta, 'b', { op: 'claim', seat: 's9' })).toEqual({
      ok: false,
      reason: 'seat',
    });
    expect(applyLobbyOp(meta, 'zz', { op: 'claim', seat: 's3' })).toEqual({
      ok: false,
      reason: 'notReady',
    });
    // Moving to another seat frees the old one.
    meta = ok(applyLobbyOp(meta, 'a', { op: 'claim', seat: 's3' }));
    expect(meta.seats.map((s) => s.name)).toEqual(['Menno', '', 'Anna', '']);
    meta = ok(applyLobbyOp(meta, 'a', { op: 'claim', seat: null }));
    expect(meta.seats.map((s) => s.name)).toEqual(['Menno', '', '', '']);
    const unseated = ok(applyLobbyOp(meta, 'b', { op: 'claim', seat: null }));
    expect(unseated.seats).toEqual(meta.seats);
  });

  it('in a game a device may take a free seat but not leave or switch one', () => {
    let meta = ok(applyLobbyOp(withGuests(), 'a', { op: 'claim', seat: 's2' }));
    meta = setGame(meta, 'g');
    expect(applyLobbyOp(meta, 'a', { op: 'claim', seat: null })).toEqual({
      ok: false,
      reason: 'notReady',
    });
    expect(applyLobbyOp(meta, 'a', { op: 'claim', seat: 's3' })).toEqual({
      ok: false,
      reason: 'notReady',
    });
    const taken = ok(applyLobbyOp(meta, 'b', { op: 'claim', seat: 's3' }));
    expect(seatOfDevice(taken, 'b')).toBe(3);
    expect(taken.seats[2]?.name).toBe('');
  });

  it('sets a player’s profile (name and commander) on their seat', () => {
    let meta = ok(applyLobbyOp(withGuests(), 'a', { op: 'claim', seat: 's2' }));
    meta = ok(applyLobbyOp(meta, 'a', { op: 'profile', name: ' Anna ', commander: ' Krenko ' }));
    expect(meta.seats[1]).toMatchObject({ name: 'Anna', commander: 'Krenko' });
    const unseated = ok(
      applyLobbyOp(meta, 'b', { op: 'profile', name: 'Bastiaan', commander: 'x' }),
    );
    expect(unseated.devices.find((d) => d.id === 'b')?.name).toBe('Bastiaan');
    const playing = ok(
      applyLobbyOp(setGame(meta, 'g'), 'a', { op: 'profile', name: 'Z', commander: 'Y' }),
    );
    expect(playing.seats[1]).toMatchObject({ name: 'Anna', commander: 'Krenko' });
  });

  it('switches role; a display gives up its seat', () => {
    let meta = ok(applyLobbyOp(withGuests(), 'a', { op: 'claim', seat: 's2' }));
    const display = ok(applyLobbyOp(meta, 'a', { op: 'role', role: 'display' }));
    expect(display.devices.find((d) => d.id === 'a')).toMatchObject({
      role: 'display',
      seat: null,
    });
    expect(display.seats[1]?.name).toBe('');
    const back = ok(applyLobbyOp(display, 'a', { op: 'role', role: 'player' }));
    expect(back.devices.find((d) => d.id === 'a')?.role).toBe('player');
    meta = setGame(meta, 'g');
    expect(applyLobbyOp(meta, 'a', { op: 'role', role: 'display' })).toEqual({
      ok: false,
      reason: 'notReady',
    });
    const tv = ok(applyLobbyOp(meta, 'tv', { op: 'role', role: 'display' }));
    expect(tv.devices).toEqual(meta.devices);
    const unseatedDisplay = ok(
      applyLobbyOp(setGame(withGuests(), 'g'), 'b', { op: 'role', role: 'display' }),
    );
    expect(unseatedDisplay.devices.find((d) => d.id === 'b')?.role).toBe('display');
  });

  it('changes the number of seats; removed seats free their devices and first player', () => {
    let meta = ok(applyLobbyOp(withGuests(), 'a', { op: 'claim', seat: 's4' }));
    meta = setFirst(meta, 4);
    const fewer = setSeatCount(meta, 2);
    expect(fewer.seats.map((s) => s.key)).toEqual(['s1', 's2']);
    expect(fewer.devices.find((d) => d.id === 'a')?.seat).toBeNull();
    expect(fewer.first).toBeNull();
    expect(setSeatCount(meta, 3).first).toBeNull();
    expect(setSeatCount(setFirst(meta, 2), 3).first).toBe(2);
    const more = setSeatCount(fewer, 6);
    expect(more.seats.map((s) => [s.key, s.color])).toEqual([
      ['s1', 'red'],
      ['s2', 'sky'],
      ['s3', 'yellow'],
      ['s4', 'violet'],
      ['s5', 'green'],
      ['s6', 'orange'],
    ]);
    expect(setSeatCount(meta, 0).seats).toHaveLength(1);
    expect(setSeatCount(meta, 12).seats).toHaveLength(8);
    expect(setSeatCount(meta, 4)).toBe(meta);
    expect(setSeatCount(setGame(meta, 'g'), 2).seats).toHaveLength(4);
  });

  it('reorders seats, keeping who sits where and the first player', () => {
    let meta = ok(applyLobbyOp(withGuests(), 'a', { op: 'claim', seat: 's2' }));
    meta = setFirst(meta, 2);
    const moved = moveSeat(meta, 's2', 3);
    expect(moved.seats.map((s) => s.key)).toEqual(['s1', 's3', 's4', 's2']);
    expect(seatOfDevice(moved, 'a')).toBe(4);
    expect(moved.first).toBe(4);
    expect(moveSeat(meta, 's1', -5).seats[0]?.key).toBe('s1');
    expect(moveSeat(meta, 's4', 0).seats.map((s) => s.key)).toEqual(['s4', 's1', 's2', 's3']);
    expect(moveSeat(meta, 'nope', 1)).toBe(meta);
    expect(moveSeat(meta, 's2', 1)).toBe(meta);
    expect(moveSeat(setGame(meta, 'g'), 's2', 3).seats[1]?.key).toBe('s2');
    expect(moveSeat(setFirst(meta, null), 's2', 0).first).toBeNull();
  });

  it('host settings', () => {
    const meta = createMeta(host);
    expect(setStartingLife(meta, 20).startingLife).toBe(20);
    expect(setStartingLife(meta, 40)).toBe(meta);
    expect(setStartingLife(setGame(meta, 'g'), 20).startingLife).toBe(40);
    expect(setLocked(meta, true).locked).toBe(true);
    expect(setLocked(meta, false)).toBe(meta);
    expect(setMode(meta, 'trusted').mode).toBe('trusted');
    expect(setMode(meta, 'ownSeat')).toBe(meta);
    expect(setFirst(meta, 3).first).toBe(3);
    expect(setFirst(meta, 5)).toBe(meta);
    expect(setFirst(meta, 0)).toBe(meta);
    expect(setFirst(meta, null)).toBe(meta);
    expect(setGame(meta, null)).toBe(meta);
    expect(withHost(meta, 'a', 2)).toMatchObject({ hostId: 'a', epoch: 2, rev: 2 });
  });

  it('kicks a device for good (not the host)', () => {
    let meta = ok(applyLobbyOp(withGuests(), 'a', { op: 'claim', seat: 's2' }));
    meta = kick(meta, 'a');
    expect(meta.devices.map((d) => d.id)).toEqual(['h', 'b', 'tv']);
    expect(meta.kicked).toEqual(['a']);
    expect(meta.seats[1]?.name).toBe('');
    expect(kick(meta, 'h')).toBe(meta);
    expect(kick(meta, 'zz')).toBe(meta);
    expect(kick(meta, 'tv').kicked).toEqual(['a', 'tv']);
    const inGame = ok(applyLobbyOp(setGame(withGuests(), 'g'), 'a', { op: 'claim', seat: 's2' }));
    expect(kick(inGame, 'a').seats).toEqual(inGame.seats);
  });

  it('a fair first player: every seat equally likely, always a seat', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 8 }),
        fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true }),
        (n, r) => {
          const seat = pickFirst(n, () => r);
          expect(seat).toBeGreaterThanOrEqual(1);
          expect(seat).toBeLessThanOrEqual(n);
        },
      ),
    );
    // Each seat gets exactly an equal share of [0, 1).
    for (let n = 1; n <= 8; n++) {
      const counts = new Array<number>(n).fill(0);
      const steps = n * 1000;
      for (let i = 0; i < steps; i++) {
        const seat = pickFirst(n, () => i / steps);
        counts[seat - 1] = (counts[seat - 1] ?? 0) + 1;
      }
      expect(new Set(counts)).toEqual(new Set([1000]));
    }
  });

  it('starts a game with the seats in order, names, commanders and the first player', () => {
    let meta = ok(applyLobbyOp(withGuests(), 'a', { op: 'claim', seat: 's2' }));
    meta = ok(applyLobbyOp(meta, 'a', { op: 'profile', name: 'Anna', commander: 'Krenko' }));
    meta = moveSeat(meta, 's2', 0);
    const state = play(setFirst(setStartingLife(meta, 30), 2));
    expect(state.seats.map((s) => [s.name, s.color, s.life])).toEqual([
      ['Anna', 'sky', 30],
      ['Menno', 'red', 30],
      ['', 'yellow', 30],
      ['', 'violet', 30],
    ]);
    expect(state.seats[0]?.commanders).toEqual([{ name: 'Krenko' }]);
    expect(state.activeSeat).toBe(2);
    expect(play(meta).activeSeat).toBe(1);
    expect(replay([]).phase).toBe('empty');
  });
});
