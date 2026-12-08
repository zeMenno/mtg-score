/**
 * Room messages (JSON over the data channel) and their validation. Anything can arrive over the
 * wire, so every message is parsed into a known shape or dropped; payloads of game events are
 * validated again by the reducer when they are applied.
 */
import type { RejectionCode } from '../game/reducer';
import type { UnsequencedEvent } from '../game/log';
import {
  EVENT_TYPES,
  MAX_COMMANDER_NAME_LENGTH,
  MAX_NAME_LENGTH,
  MAX_SEATS,
  MAX_STARTING_LIFE,
  MIN_STARTING_LIFE,
  SEAT_COLOR_IDS,
  TABLE_ACTOR,
  type GameEvent,
} from '../game/types';
import type { DeviceId, DeviceRole, LobbySeat, RoomDevice, RoomMeta } from './types';

export const PROTOCOL_VERSION = 1;

/** Why the host refused an intent or a lobby request. */
export type RejectReason =
  | RejectionCode
  /** The device may not change this (own-seat rules, a display, or not a seat holder). */
  | 'permission'
  /** Another device claimed that seat first. */
  | 'seatTaken'
  /** There is no game running (lobby) or the request does not fit the room's state. */
  | 'notReady';

export type LobbyOp =
  | { op: 'claim'; seat: string | null }
  | { op: 'profile'; name: string; commander: string }
  | { op: 'role'; role: DeviceRole };

/** Data that may travel in a private message (JSON). */
export type JsonValue =
  null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue };

type Body =
  /** guest → host: who I am and what I have. `full` asks for the whole log. */
  | {
      kind: 'hello';
      name: string;
      role: DeviceRole;
      gameId: string | null;
      lastSeq: number;
      lastId: string | null;
      full: boolean;
    }
  /** host → one guest: the room plus the whole log (`full`) or only the events it misses. */
  | {
      kind: 'snapshot';
      to: DeviceId;
      meta: RoomMeta;
      full: boolean;
      events: readonly GameEvent[];
    }
  /** host → all: the room meta changed. */
  | { kind: 'room'; meta: RoomMeta }
  /** guest → host: "I want to do this"; the event id doubles as the client id. */
  | { kind: 'intent'; gameId: string; intent: UnsequencedEvent }
  /**
   * host → all: an accepted event with its seq. `prev` is the id of the event before it, so a
   * guest whose log took another path (a handover in between) notices and takes the host's log.
   */
  | { kind: 'event'; gameId: string; event: GameEvent; prev: string | null }
  /** host → one guest: an intent or lobby request was refused. */
  | { kind: 'reject'; to: DeviceId; id: string; reason: RejectReason }
  /** host → all, every 2 s. */
  | { kind: 'heartbeat'; gameId: string | null; seq: number; rev: number; time: number }
  /**
   * guests → all, every 2 s: lets everyone see who is still here, their seq, and whether they
   * still hear the host (elections only start when nobody does).
   */
  | { kind: 'presence'; role: DeviceRole; gameId: string | null; seq: number; hostOk: boolean }
  /** new host → all: takeover after the host went quiet (its `epoch` is the new one). */
  | { kind: 'host/claim'; gameId: string | null; seq: number; meta: RoomMeta }
  /** guest → host: a lobby request (claim a seat, set the name …); `id` matches a reject. */
  | { kind: 'lobby'; id: string; request: LobbyOp }
  /** host → one device: you may not (re)join. */
  | { kind: 'denied'; to: DeviceId; reason: 'locked' | 'kicked' }
  /** host → one guest: send me your events after `after` (you have more than I do). */
  | { kind: 'pull'; to: DeviceId; gameId: string; after: number; afterId: string | null }
  /** guest → host: the events asked for with `pull`. */
  | { kind: 'push'; gameId: string; events: readonly GameEvent[] }
  /** any device → one device: hidden information for that device only (P8 Treachery). */
  | { kind: 'private'; to: DeviceId; channel: string; payload: JsonValue };

/** Every message carries the protocol version, the sender and the sender's host epoch. */
export type RoomMessage = Body & { v: typeof PROTOCOL_VERSION; from: DeviceId; epoch: number };
export type MessageKind = RoomMessage['kind'];
export type MessageOf<K extends MessageKind> = Extract<RoomMessage, { kind: K }>;

export const MAX_ID_LENGTH = 64;
export const MAX_CHANNEL_LENGTH = 32;
/** Biggest log a snapshot or push may carry (a 3-hour game is well under this). */
export const MAX_EVENTS_PER_MESSAGE = 20_000;

type Obj = Record<string, unknown>;

function isObj(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH;
}

function isNat(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function isText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length <= max;
}

function isRole(value: unknown): value is DeviceRole {
  return value === 'player' || value === 'display';
}

function isNullableId(value: unknown): value is string | null {
  return value === null || isId(value);
}

/** Structure of an event or intent; the reducer checks the payload itself. */
function isEventShape(value: unknown, sequenced: boolean): boolean {
  if (!isObj(value)) return false;
  const { id, seq, turn, actor, at, type, payload, byHost } = value;
  if (!isId(id) || !isNat(turn) || typeof at !== 'number' || !Number.isFinite(at)) return false;
  if (sequenced ? !isNat(seq) || seq === 0 : seq !== undefined) return false;
  if (actor !== TABLE_ACTOR && !(Number.isInteger(actor) && (actor as number) > 0)) return false;
  if (!(EVENT_TYPES as readonly unknown[]).includes(type) || !isObj(payload)) return false;
  return byHost === undefined || byHost === true;
}

function isEventList(value: unknown): value is GameEvent[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_EVENTS_PER_MESSAGE &&
    value.every((e) => isEventShape(e, true))
  );
}

function isLobbySeat(value: unknown): value is LobbySeat {
  if (!isObj(value)) return false;
  return (
    isId(value.key) &&
    isText(value.name, MAX_NAME_LENGTH) &&
    (SEAT_COLOR_IDS as readonly unknown[]).includes(value.color) &&
    isText(value.commander, MAX_COMMANDER_NAME_LENGTH)
  );
}

function isRoomDevice(value: unknown): value is RoomDevice {
  if (!isObj(value)) return false;
  return (
    isId(value.id) &&
    isText(value.name, MAX_NAME_LENGTH) &&
    isRole(value.role) &&
    isNullableId(value.seat)
  );
}

export function isRoomMeta(value: unknown): value is RoomMeta {
  if (!isObj(value)) return false;
  const { rev, hostId, epoch, locked, mode, startingLife, seats, devices, kicked, first, gameId } =
    value;
  return (
    isNat(rev) &&
    isId(hostId) &&
    isNat(epoch) &&
    typeof locked === 'boolean' &&
    (mode === 'ownSeat' || mode === 'trusted') &&
    Number.isInteger(startingLife) &&
    (startingLife as number) >= MIN_STARTING_LIFE &&
    (startingLife as number) <= MAX_STARTING_LIFE &&
    Array.isArray(seats) &&
    seats.length <= MAX_SEATS &&
    seats.every(isLobbySeat) &&
    Array.isArray(devices) &&
    devices.length <= 64 &&
    devices.every(isRoomDevice) &&
    Array.isArray(kicked) &&
    kicked.every(isId) &&
    (first === null || (Number.isInteger(first) && (first as number) >= 1)) &&
    isNullableId(gameId)
  );
}

function isLobbyOp(value: unknown): value is LobbyOp {
  if (!isObj(value)) return false;
  switch (value.op) {
    case 'claim':
      return isNullableId(value.seat);
    case 'profile':
      return (
        isText(value.name, MAX_NAME_LENGTH) && isText(value.commander, MAX_COMMANDER_NAME_LENGTH)
      );
    case 'role':
      return isRole(value.role);
    default:
      return false;
  }
}

function isJson(value: unknown, depth = 0): value is JsonValue {
  if (depth > 16) return false;
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every((v) => isJson(v, depth + 1));
  return isObj(value) && Object.values(value).every((v) => isJson(v, depth + 1));
}

function isBody(m: Obj): boolean {
  switch (m.kind) {
    case 'hello':
      return (
        isText(m.name, MAX_NAME_LENGTH) &&
        isRole(m.role) &&
        isNullableId(m.gameId) &&
        isNat(m.lastSeq) &&
        isNullableId(m.lastId) &&
        typeof m.full === 'boolean'
      );
    case 'snapshot':
      return (
        isId(m.to) && isRoomMeta(m.meta) && typeof m.full === 'boolean' && isEventList(m.events)
      );
    case 'room':
      return isRoomMeta(m.meta);
    case 'intent':
      return isId(m.gameId) && isEventShape(m.intent, false);
    case 'event':
      return isId(m.gameId) && isEventShape(m.event, true) && isNullableId(m.prev);
    case 'reject':
      return isId(m.to) && isId(m.id) && typeof m.reason === 'string';
    case 'heartbeat':
      return (
        isNullableId(m.gameId) &&
        isNat(m.seq) &&
        isNat(m.rev) &&
        typeof m.time === 'number' &&
        Number.isFinite(m.time)
      );
    case 'presence':
      return (
        isRole(m.role) && isNullableId(m.gameId) && isNat(m.seq) && typeof m.hostOk === 'boolean'
      );
    case 'host/claim':
      return isNullableId(m.gameId) && isNat(m.seq) && isRoomMeta(m.meta);
    case 'lobby':
      return isId(m.id) && isLobbyOp(m.request);
    case 'denied':
      return isId(m.to) && (m.reason === 'locked' || m.reason === 'kicked');
    case 'pull':
      return isId(m.to) && isId(m.gameId) && isNat(m.after) && isNullableId(m.afterId);
    case 'push':
      return isId(m.gameId) && isEventList(m.events);
    case 'private':
      return isId(m.to) && isText(m.channel, MAX_CHANNEL_LENGTH) && isJson(m.payload);
    default:
      return false;
  }
}

/** Parses an incoming message; null when it is not a valid room message of this version. */
export function parseMessage(raw: unknown): RoomMessage | null {
  if (!isObj(raw)) return null;
  if (raw.v !== PROTOCOL_VERSION || !isId(raw.from) || !isNat(raw.epoch)) return null;
  return isBody(raw) ? (raw as RoomMessage) : null;
}

/** The recipient of a message meant for one device (null = everyone). */
export function recipientOf(message: RoomMessage): DeviceId | null {
  return 'to' in message ? message.to : null;
}
