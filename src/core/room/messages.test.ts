import { describe, expect, it } from 'vitest';
import { startedGame } from '../game/testkit';
import { createMeta } from './lobby';
import {
  MAX_EVENTS_PER_MESSAGE,
  PROTOCOL_VERSION,
  isRoomMeta,
  parseMessage,
  recipientOf,
  type RoomMessage,
} from './messages';

const meta = createMeta({ id: 'h', name: 'Host', role: 'player' });
const events = startedGame(2).events;
const event = events.at(-1);
const base = { v: PROTOCOL_VERSION, from: 'a', epoch: 1 };
const intent = {
  id: 'i1',
  at: 5,
  turn: 1,
  actor: 2,
  type: 'life/changed',
  payload: { seat: 2, delta: -1 },
};

const valid: Record<RoomMessage['kind'], Record<string, unknown>> = {
  hello: {
    kind: 'hello',
    name: 'Anna',
    role: 'player',
    gameId: null,
    lastSeq: 0,
    lastId: null,
    full: false,
  },
  snapshot: { kind: 'snapshot', to: 'b', meta, full: true, events },
  room: { kind: 'room', meta },
  intent: { kind: 'intent', gameId: 'g', intent },
  event: { kind: 'event', gameId: 'g', event, prev: null },
  reject: { kind: 'reject', to: 'b', id: 'i1', reason: 'permission' },
  heartbeat: { kind: 'heartbeat', gameId: null, seq: 0, rev: 1, time: 12 },
  presence: { kind: 'presence', role: 'display', gameId: 'g', seq: 3, hostOk: true },
  'host/claim': { kind: 'host/claim', gameId: 'g', seq: 3, meta },
  lobby: { kind: 'lobby', id: 'r1', request: { op: 'claim', seat: 's2' } },
  denied: { kind: 'denied', to: 'b', reason: 'locked' },
  pull: { kind: 'pull', to: 'b', gameId: 'g', after: 3, afterId: 'x' },
  push: { kind: 'push', gameId: 'g', events },
  private: {
    kind: 'private',
    to: 'b',
    channel: 'role',
    payload: { role: 'Leader', n: [1, true, null] },
  },
};

describe('parseMessage', () => {
  it.each(Object.entries(valid))('accepts a valid %s', (_kind, body) => {
    const message = { ...base, ...body };
    expect(parseMessage(JSON.parse(JSON.stringify(message)))).toEqual(message);
  });

  it('rejects things that are not room messages', () => {
    for (const raw of [null, 'hi', 3, [], { ...base }, { ...base, kind: 'nope' }]) {
      expect(parseMessage(raw)).toBeNull();
    }
    const hello = valid.hello;
    expect(parseMessage({ ...base, ...hello, v: 2 })).toBeNull();
    expect(parseMessage({ ...base, ...hello, from: '' })).toBeNull();
    expect(parseMessage({ ...base, ...hello, from: 'x'.repeat(65) })).toBeNull();
    expect(parseMessage({ ...base, ...hello, epoch: -1 })).toBeNull();
    expect(parseMessage({ ...base, ...hello, epoch: 1.5 })).toBeNull();
  });

  const broken: [RoomMessage['kind'], Record<string, unknown>][] = [
    ['hello', { name: 5 }],
    ['hello', { name: 'x'.repeat(25) }],
    ['hello', { role: 'admin' }],
    ['hello', { gameId: 3 }],
    ['hello', { lastSeq: -1 }],
    ['hello', { lastId: '' }],
    ['hello', { full: 'yes' }],
    ['snapshot', { to: null }],
    ['snapshot', { meta: { ...meta, rev: -1 } }],
    ['snapshot', { full: 1 }],
    ['snapshot', { events: 'all' }],
    ['snapshot', { events: [{ ...event, seq: 0 }] }],
    ['room', { meta: null }],
    ['intent', { gameId: '' }],
    ['intent', { intent: { ...intent, seq: 3 } }],
    ['intent', { intent: { ...intent, id: 7 } }],
    ['intent', { intent: { ...intent, turn: -1 } }],
    ['intent', { intent: { ...intent, at: Number.NaN } }],
    ['intent', { intent: { ...intent, at: '5' } }],
    ['intent', { intent: { ...intent, actor: 0 } }],
    ['intent', { intent: { ...intent, actor: 'host' } }],
    ['intent', { intent: { ...intent, type: 'life/stolen' } }],
    ['intent', { intent: { ...intent, payload: null } }],
    ['intent', { intent: { ...intent, byHost: false } }],
    ['intent', { intent: 'x' }],
    ['event', { event: { ...event, seq: 1.5 } }],
    ['event', { prev: 4 }],
    ['reject', { to: '' }],
    ['reject', { id: null }],
    ['reject', { reason: 3 }],
    ['heartbeat', { gameId: 1 }],
    ['heartbeat', { seq: -1 }],
    ['heartbeat', { rev: 'a' }],
    ['heartbeat', { time: Number.POSITIVE_INFINITY }],
    ['heartbeat', { time: '1' }],
    ['presence', { role: 'host' }],
    ['presence', { gameId: 4 }],
    ['presence', { seq: 'x' }],
    ['presence', { hostOk: 1 }],
    ['host/claim', { gameId: 4 }],
    ['host/claim', { seq: -2 }],
    ['host/claim', { meta: {} }],
    ['lobby', { id: '' }],
    ['lobby', { request: { op: 'claim', seat: 3 } }],
    ['lobby', { request: { op: 'profile', name: 'x'.repeat(30), commander: '' } }],
    ['lobby', { request: { op: 'profile', name: 'A', commander: 3 } }],
    ['lobby', { request: { op: 'role', role: 'god' } }],
    ['lobby', { request: { op: 'fly' } }],
    ['lobby', { request: null }],
    ['denied', { to: 3 }],
    ['denied', { reason: 'bored' }],
    ['pull', { to: '' }],
    ['pull', { gameId: null }],
    ['pull', { after: -1 }],
    ['pull', { afterId: 9 }],
    ['push', { gameId: null }],
    ['push', { events: [null] }],
    ['private', { to: '' }],
    ['private', { channel: 'x'.repeat(33) }],
    ['private', { payload: Number.NaN }],
    ['private', { payload: { f: undefined } }],
    ['private', { payload: [() => 1] }],
  ];

  it.each(broken)('rejects a broken %s (%o)', (kind, change) => {
    expect(parseMessage({ ...base, ...valid[kind], ...change })).toBeNull();
  });

  it('limits the size of logs and the depth of private data', () => {
    const many = Array.from({ length: MAX_EVENTS_PER_MESSAGE + 1 }, () => event);
    expect(parseMessage({ ...base, ...valid.push, events: many })).toBeNull();
    let deep: unknown = 1;
    for (let i = 0; i < 20; i++) deep = [deep];
    expect(parseMessage({ ...base, ...valid.private, payload: deep })).toBeNull();
  });

  it('knows who a message is for', () => {
    expect(recipientOf({ ...base, ...valid.reject } as RoomMessage)).toBe('b');
    expect(recipientOf({ ...base, ...valid.heartbeat } as RoomMessage)).toBeNull();
  });
});

describe('isRoomMeta', () => {
  it('accepts a room and rejects damaged ones', () => {
    expect(isRoomMeta(meta)).toBe(true);
    const damaged = [
      null,
      [],
      { ...meta, hostId: '' },
      { ...meta, epoch: -1 },
      { ...meta, locked: 'no' },
      { ...meta, mode: 'chaos' },
      { ...meta, startingLife: 0 },
      { ...meta, startingLife: 1000 },
      { ...meta, startingLife: 2.5 },
      { ...meta, seats: 'x' },
      { ...meta, seats: Array.from({ length: 9 }, () => meta.seats[0]) },
      { ...meta, seats: [{ ...meta.seats[0], color: 'pink' }] },
      { ...meta, seats: [{ ...meta.seats[0], key: '' }] },
      { ...meta, seats: [{ ...meta.seats[0], name: 3 }] },
      { ...meta, seats: [{ ...meta.seats[0], commander: 'x'.repeat(81) }] },
      { ...meta, seats: [null] },
      { ...meta, devices: {} },
      { ...meta, devices: Array.from({ length: 65 }, () => meta.devices[0]) },
      { ...meta, devices: [{ ...meta.devices[0], role: 'boss' }] },
      { ...meta, devices: [{ ...meta.devices[0], seat: 4 }] },
      { ...meta, devices: [{ ...meta.devices[0], name: null }] },
      { ...meta, devices: [{ ...meta.devices[0], id: 1 }] },
      { ...meta, devices: [7] },
      { ...meta, kicked: [1] },
      { ...meta, kicked: null },
      { ...meta, first: 0 },
      { ...meta, first: 'one' },
      { ...meta, gameId: 4 },
    ];
    for (const value of damaged) expect(isRoomMeta(value)).toBe(false);
    expect(isRoomMeta({ ...meta, first: 2, gameId: 'g', kicked: ['x'] })).toBe(true);
  });
});
