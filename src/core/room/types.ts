/**
 * Room model (docs/SPEC.md → P2P rooms). One device hosts: it orders every event (seq) and keeps
 * the room's meta data (seats, devices, lock). Every device keeps a full copy of the log.
 */
import type { SeatColorId, SeatId } from '../game/types';

/** Stable id of a device (localStorage), also the tie-breaker in host elections. */
export type DeviceId = string;

/** A player's phone, or a read-only TV/laptop display. */
export type DeviceRole = 'player' | 'display';

/**
 * Who may change what. `ownSeat`: a phone changes only its own seat (plus commander damage it
 * deals or takes and its own table actions). `trusted`: any player device may change anything,
 * like passing a shared tablet around. The host can always fix anything.
 */
export type PermissionMode = 'ownSeat' | 'trusted';

/** A seat in the lobby. `key` is stable while seats are dragged into order. */
export type LobbySeat = {
  key: string;
  /** The claiming device's player name, or '' (shown as "Player n"). */
  name: string;
  color: SeatColorId;
  /** Commander name typed by the claiming player ('' = unnamed). */
  commander: string;
};

export type RoomDevice = {
  id: DeviceId;
  name: string;
  role: DeviceRole;
  /** Key of the claimed lobby seat, or null. */
  seat: string | null;
};

/** Everything the host replicates besides the game log. */
export type RoomMeta = {
  /** Increases with every change, so devices can tell they missed one. */
  rev: number;
  hostId: DeviceId;
  /** Host term: +1 with every handover. Messages from an older epoch are ignored. */
  epoch: number;
  locked: boolean;
  mode: PermissionMode;
  startingLife: number;
  /** Seats in seating order: seat id = position + 1. */
  seats: readonly LobbySeat[];
  devices: readonly RoomDevice[];
  kicked: readonly DeviceId[];
  /** The first player (seat id), chosen in the lobby; null = not chosen (seat 1 starts). */
  first: SeatId | null;
  /** Id of the running (or last) game; null while in the lobby. */
  gameId: string | null;
};

/** What the host knows about the device behind a message. */
export type Requester = {
  id: DeviceId;
  role: DeviceRole;
  /** The seat this device plays (seat id), or null. */
  seat: SeatId | null;
  isHost: boolean;
};
