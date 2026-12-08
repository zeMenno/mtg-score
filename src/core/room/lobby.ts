/**
 * The lobby: seats in seating order, which device plays which seat, and the host's settings.
 * Pure functions over `RoomMeta`; the host applies them and replicates the result.
 */
import type { EventDraft } from '../game/log';
import { cleanName, setupDrafts } from '../game/setup';
import {
  MAX_COMMANDER_NAME_LENGTH,
  MAX_SEATS,
  MIN_SEATS,
  SEAT_COLOR_IDS,
  type SeatColorId,
  type SeatId,
} from '../game/types';
import type { LobbyOp, RejectReason } from './messages';
import type {
  DeviceId,
  DeviceRole,
  LobbySeat,
  PermissionMode,
  RoomDevice,
  RoomMeta,
} from './types';

export const DEFAULT_ROOM_SEATS = 4;
export const DEFAULT_ROOM_LIFE = 40;

function newSeat(key: string, color: SeatColorId): LobbySeat {
  return { key, name: '', color, commander: '' };
}

function cleanCommander(name: string): string {
  return name.trim().slice(0, MAX_COMMANDER_NAME_LENGTH).trim();
}

/** A new room: the host's device is in it and, as a player, sits in seat 1. */
export function createMeta(host: { id: DeviceId; name: string; role: DeviceRole }): RoomMeta {
  const seats = SEAT_COLOR_IDS.slice(0, DEFAULT_ROOM_SEATS).map((color, i) =>
    newSeat(`s${i + 1}`, color),
  );
  const name = cleanName(host.name);
  const player = host.role === 'player';
  return {
    rev: 1,
    hostId: host.id,
    epoch: 1,
    locked: false,
    mode: 'ownSeat',
    startingLife: DEFAULT_ROOM_LIFE,
    seats: player ? seats.map((s, i) => (i === 0 ? { ...s, name } : s)) : seats,
    devices: [{ id: host.id, name, role: host.role, seat: player ? 's1' : null }],
    kicked: [],
    first: null,
    gameId: null,
  };
}

/** Seat id (position + 1) of a lobby seat key. */
export function seatIdOf(meta: RoomMeta, key: string | null): SeatId | null {
  if (key === null) return null;
  const index = meta.seats.findIndex((s) => s.key === key);
  return index === -1 ? null : index + 1;
}

export function deviceOf(meta: RoomMeta, id: DeviceId): RoomDevice | undefined {
  return meta.devices.find((d) => d.id === id);
}

/** The seat id a device plays, or null. */
export function seatOfDevice(meta: RoomMeta, id: DeviceId): SeatId | null {
  return seatIdOf(meta, deviceOf(meta, id)?.seat ?? null);
}

/** The device playing a seat, or undefined. */
export function deviceAtSeat(meta: RoomMeta, seat: SeatId): RoomDevice | undefined {
  const key = meta.seats[seat - 1]?.key;
  return key === undefined ? undefined : meta.devices.find((d) => d.seat === key);
}

function bump(meta: RoomMeta, change: Partial<RoomMeta>): RoomMeta {
  return { ...meta, ...change, rev: meta.rev + 1 };
}

function updateDevice(meta: RoomMeta, id: DeviceId, change: Partial<RoomDevice>): RoomMeta {
  return bump(meta, { devices: meta.devices.map((d) => (d.id === id ? { ...d, ...change } : d)) });
}

function updateSeat(meta: RoomMeta, key: string, change: Partial<LobbySeat>): RoomMeta {
  return { ...meta, seats: meta.seats.map((s) => (s.key === key ? { ...s, ...change } : s)) };
}

/**
 * Adds a device that says hello, or refreshes its name and role. A known device keeps its seat
 * (rejoining after a reload or a dropped connection). Returns the same object when nothing
 * changed.
 */
export function upsertDevice(
  meta: RoomMeta,
  device: { id: DeviceId; name: string; role: DeviceRole },
): RoomMeta {
  const name = cleanName(device.name);
  const known = deviceOf(meta, device.id);
  if (known === undefined) {
    return bump(meta, { devices: [...meta.devices, { ...device, name, seat: null }] });
  }
  if (known.name === name && known.role === device.role) return meta;
  const seat = device.role === 'player' ? known.seat : null;
  let next = updateDevice(meta, device.id, { name, role: device.role, seat });
  if (seat !== null && meta.gameId === null) next = updateSeat(next, seat, { name });
  return next;
}

export type LobbyResult = { ok: true; meta: RoomMeta } | { ok: false; reason: RejectReason };

/** Applies a device's lobby request (claim a seat, set its profile, switch role). */
export function applyLobbyOp(meta: RoomMeta, id: DeviceId, op: LobbyOp): LobbyResult {
  const device = deviceOf(meta, id);
  if (device === undefined) return { ok: false, reason: 'notReady' };
  const inGame = meta.gameId !== null;
  switch (op.op) {
    case 'claim': {
      if (op.seat === null) {
        if (inGame) return { ok: false, reason: 'notReady' };
        let next = updateDevice(meta, id, { seat: null });
        if (device.seat !== null) next = updateSeat(next, device.seat, { name: '', commander: '' });
        return { ok: true, meta: next };
      }
      if (device.role !== 'player') return { ok: false, reason: 'permission' };
      if (!meta.seats.some((s) => s.key === op.seat)) return { ok: false, reason: 'seat' };
      const holder = meta.devices.find((d) => d.seat === op.seat);
      if (holder !== undefined) {
        return holder.id === id ? { ok: true, meta } : { ok: false, reason: 'seatTaken' };
      }
      if (inGame && device.seat !== null) return { ok: false, reason: 'notReady' };
      let next = updateDevice(meta, id, { seat: op.seat });
      if (!inGame) {
        if (device.seat !== null) next = updateSeat(next, device.seat, { name: '', commander: '' });
        next = updateSeat(next, op.seat, { name: device.name });
      }
      return { ok: true, meta: next };
    }
    case 'profile': {
      const name = cleanName(op.name);
      let next = updateDevice(meta, id, { name });
      if (device.seat !== null && !inGame) {
        next = updateSeat(next, device.seat, { name, commander: cleanCommander(op.commander) });
      }
      return { ok: true, meta: next };
    }
    case 'role': {
      if (inGame && op.role === 'display' && device.seat !== null) {
        return { ok: false, reason: 'notReady' };
      }
      let next = updateDevice(meta, id, {
        role: op.role,
        seat: op.role === 'display' ? null : device.seat,
      });
      if (op.role === 'display' && device.seat !== null && !inGame) {
        next = updateSeat(next, device.seat, { name: '', commander: '' });
      }
      return { ok: true, meta: next };
    }
  }
}

function freeColor(seats: readonly LobbySeat[]): SeatColorId {
  return SEAT_COLOR_IDS.find((c) => !seats.some((s) => s.color === c)) as SeatColorId;
}

function freeKey(seats: readonly LobbySeat[]): string {
  for (let i = 1; ; i++) {
    const key = `s${i}`;
    if (!seats.some((s) => s.key === key)) return key;
  }
}

/** Host: number of seats (1–8). Removing seats frees the devices that sat there. */
export function setSeatCount(meta: RoomMeta, count: number): RoomMeta {
  const n = Math.max(MIN_SEATS, Math.min(MAX_SEATS, Math.trunc(count)));
  if (n === meta.seats.length || meta.gameId !== null) return meta;
  if (n < meta.seats.length) {
    const kept = meta.seats.slice(0, n);
    const keys = new Set(kept.map((s) => s.key));
    const first = meta.first !== null && meta.first > n ? null : meta.first;
    return bump(meta, {
      seats: kept,
      first,
      devices: meta.devices.map((d) =>
        d.seat !== null && !keys.has(d.seat) ? { ...d, seat: null } : d,
      ),
    });
  }
  const seats = [...meta.seats];
  while (seats.length < n) seats.push(newSeat(freeKey(seats), freeColor(seats)));
  return bump(meta, { seats });
}

/** Host: moves a seat to another position (seating order), keeping who sits there. */
export function moveSeat(meta: RoomMeta, key: string, to: number): RoomMeta {
  const from = meta.seats.findIndex((s) => s.key === key);
  const target = Math.max(0, Math.min(meta.seats.length - 1, Math.trunc(to)));
  if (from === -1 || from === target || meta.gameId !== null) return meta;
  const seats = [...meta.seats];
  const [seat] = seats.splice(from, 1) as [LobbySeat];
  seats.splice(target, 0, seat);
  // The first player is a seat, not a position: follow it.
  const firstKey = meta.first === null ? null : (meta.seats[meta.first - 1] as LobbySeat).key;
  const first = firstKey === null ? null : seats.findIndex((s) => s.key === firstKey) + 1;
  return bump(meta, { seats, first });
}

export function setStartingLife(meta: RoomMeta, life: number): RoomMeta {
  if (life === meta.startingLife || meta.gameId !== null) return meta;
  return bump(meta, { startingLife: life });
}

export function setLocked(meta: RoomMeta, locked: boolean): RoomMeta {
  return locked === meta.locked ? meta : bump(meta, { locked });
}

export function setMode(meta: RoomMeta, mode: PermissionMode): RoomMeta {
  return mode === meta.mode ? meta : bump(meta, { mode });
}

/** Host: sets the first player (seat id) or clears the choice. */
export function setFirst(meta: RoomMeta, first: SeatId | null): RoomMeta {
  if (first !== null && (first < 1 || first > meta.seats.length)) return meta;
  return first === meta.first ? meta : bump(meta, { first });
}

/** A fair first player: every seat has the same chance (`random` in [0, 1)). */
export function pickFirst(seatCount: number, random: () => number): SeatId {
  return Math.min(seatCount, Math.floor(random() * seatCount) + 1);
}

/** Host: removes a device. It can't come back (its hello is denied). The host can't kick itself. */
export function kick(meta: RoomMeta, id: DeviceId): RoomMeta {
  const device = deviceOf(meta, id);
  if (device === undefined || id === meta.hostId) return meta;
  let next = bump(meta, {
    devices: meta.devices.filter((d) => d.id !== id),
    kicked: [...meta.kicked, id],
  });
  if (device.seat !== null && meta.gameId === null) {
    next = updateSeat(next, device.seat, { name: '', commander: '' });
  }
  return next;
}

/** The opening events of a room game for the lobby as it is (seat ids follow seating order). */
export function startDrafts(meta: RoomMeta): EventDraft[] {
  const drafts = setupDrafts({
    startingLife: meta.startingLife,
    seats: meta.seats.map((s) => ({
      name: s.name,
      color: s.color,
      ...(s.commander === '' ? {} : { commanders: [{ name: s.commander }] }),
    })),
  });
  if (meta.first === null) return drafts;
  return [
    ...drafts.slice(0, -1),
    { type: 'game/started', actor: 'table', payload: { first: meta.first } },
  ];
}

/** Host: the game started (seats are fixed now) or went back to the lobby (null). */
export function setGame(meta: RoomMeta, gameId: string | null): RoomMeta {
  return gameId === meta.gameId ? meta : bump(meta, { gameId });
}

/** The room after a handover: `hostId` hosts from `epoch` on. */
export function withHost(meta: RoomMeta, hostId: DeviceId, epoch: number): RoomMeta {
  return bump(meta, { hostId, epoch });
}
