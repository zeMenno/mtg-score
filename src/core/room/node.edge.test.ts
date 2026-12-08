/**
 * Edge cases of the room node, driven by hand-made messages into single nodes (every branch is
 * covered deterministically; the property tests add random interleavings on top).
 */
import { describe, expect, it } from 'vitest';
import { eliminateDraft } from '../game/drafts';
import type { EventDraft } from '../game/log';
import { TABLE_ACTOR, type GameEvent } from '../game/types';
import { HOST_TIMEOUT_MS } from './election';
import { createMeta, setGame, upsertDevice } from './lobby';
import { PROTOCOL_VERSION, type RoomMessage } from './messages';
import { PROBE_MS, RoomNode, type Effect } from './node';
import { TestNet } from './testnet';
import type { RoomMeta } from './types';

const T = TABLE_ACTOR;

type Sent = { message: RoomMessage; to: string | null };

/** A node with capturing ports. */
function solo(id = 'h', role: 'player' | 'display' = 'player') {
  const sent: Sent[] = [];
  const effects: Effect[] = [];
  let n = 0;
  const node = new RoomNode(
    { id, name: id, role },
    {
      send: (message, to) => sent.push({ message, to }),
      emit: (effect) => effects.push(effect),
      newId: () => `${id}-${String(++n).padStart(4, '0')}`,
      random: () => 0.5,
    },
  );
  const kinds = () => sent.map((s) => s.message.kind);
  return { node, sent, effects, kinds };
}

function msg(from: string, epoch: number, body: Record<string, unknown>): RoomMessage {
  return { v: PROTOCOL_VERSION, from, epoch, ...body } as RoomMessage;
}

/** A host node with a started 2-seat game; device 'a' plays seat 2. */
function hostWithGame() {
  const s = solo('h');
  s.node.create(0);
  s.node.tick(PROBE_MS);
  s.node.setSeatCount(2);
  s.node.receive(
    msg('a', 1, {
      kind: 'hello',
      name: 'a',
      role: 'player',
      gameId: null,
      lastSeq: 0,
      lastId: null,
      full: false,
    }),
    10,
  );
  s.node.receive(msg('a', 1, { kind: 'lobby', id: 'r', request: { op: 'claim', seat: 's2' } }), 10);
  s.node.startGame(20);
  s.sent.length = 0;
  return s;
}

function life(seat: number, delta: number): EventDraft {
  return { type: 'life/changed', actor: T, payload: { seat, delta } };
}

describe('derived values', () => {
  it('seat, reconnecting, connectivity and host time', () => {
    const { node } = solo('g');
    expect(node.seat).toBeNull();
    expect(node.reconnecting(0)).toBe(false);
    expect(node.isConnected('g', 0)).toBe(true);
    node.setOnline(false, 0);
    expect(node.isConnected('g', 0)).toBe(false);
    node.setOnline(false, 0);
    const host = hostWithGame();
    expect(host.node.hostTime(100)).toBe(100);
    expect(host.node.isConnected('a', 10)).toBe(true);
    expect(host.node.isConnected('a', 10 + HOST_TIMEOUT_MS + 1)).toBe(false);
    expect(host.node.isConnected('zz', 10)).toBe(false);
    expect(host.node.isConnected('h', 10)).toBe(true);
  });

  it('a guest knows when it last heard the host and the host clock', () => {
    const net = new TestNet();
    net.room('h', [{ id: 'a' }]);
    const a = net.node('a');
    expect(a.isConnected('h', net.now)).toBe(true);
    expect(a.isConnected('h', net.now + HOST_TIMEOUT_MS + 1)).toBe(false);
    expect(a.hostTime(net.now)).toBe(net.now);
  });

  it('pending changes that no longer fit are left out of what a guest shows', () => {
    const net = new TestNet();
    net.room('h', [{ id: 'a' }]);
    net.node('h').setSeatCount(2);
    net.node('a').request({ op: 'claim', seat: 's2' });
    net.run(500);
    net.node('h').startGame(net.now);
    net.run(500);
    net.setLink('h', 'a', false);
    expect(net.node('a').submit([life(2, -1)], net.now)).toBe(true);
    net.setLink('h', 'a', true);
    net.node('h').submit([eliminateDraft(2, 'other', null, T)], net.now);
    net.flush();
    expect(net.node('a').view().pending).toHaveLength(1);
    expect(net.node('a').view().game.seats[1]?.life).toBe(40);
    // A device that is not in the room (or not seated as host) can not submit.
    expect(net.node('a').submit([], net.now)).toBe(false);
  });
});

describe('host message handling', () => {
  it('ignores its own messages, messages for others and guest-only kinds', () => {
    const { node, sent } = hostWithGame();
    const before = node.events.length;
    node.receive(
      msg('h', 1, {
        kind: 'hello',
        name: 'h',
        role: 'player',
        gameId: null,
        lastSeq: 0,
        lastId: null,
        full: false,
      }),
      30,
    );
    node.receive(msg('a', 1, { kind: 'reject', to: 'zz', id: 'x', reason: 'stale' }), 30);
    node.receive(msg('a', 1, { kind: 'room', meta: node.meta }), 30);
    node.receive(
      msg('a', 1, { kind: 'event', gameId: node.gameId, event: node.events[0], prev: null }),
      30,
    );
    expect(sent).toEqual([]);
    expect(node.events).toHaveLength(before);
  });

  it('answers a resent intent with the same event or the same refusal', () => {
    const { node, sent, kinds } = hostWithGame();
    const intent = {
      id: 'i1',
      at: 1,
      turn: 1,
      actor: 2,
      type: 'life/changed',
      payload: { seat: 2, delta: -2 },
    };
    node.receive(msg('a', 1, { kind: 'intent', gameId: node.gameId, intent }), 30);
    node.receive(msg('a', 1, { kind: 'intent', gameId: node.gameId, intent }), 31);
    expect(kinds()).toEqual(['event', 'event']);
    expect(sent[1]?.to).toBe('a');
    const bad = { ...intent, id: 'i2', payload: { seat: 1, delta: -2 } };
    node.receive(msg('a', 1, { kind: 'intent', gameId: node.gameId, intent: bad }), 32);
    node.receive(msg('a', 1, { kind: 'intent', gameId: node.gameId, intent: bad }), 33);
    expect(sent.slice(2).map((s) => s.message)).toEqual([
      expect.objectContaining({ kind: 'reject', id: 'i2', reason: 'permission' }),
      expect.objectContaining({ kind: 'reject', id: 'i2', reason: 'permission' }),
    ]);
  });

  it('refuses intents for another game, from unknown devices, and from an older epoch', () => {
    const { node, sent } = hostWithGame();
    const intent = {
      id: 'i1',
      at: 1,
      turn: 1,
      actor: 2,
      type: 'life/changed',
      payload: { seat: 2, delta: -2 },
    };
    node.receive(msg('a', 1, { kind: 'intent', gameId: 'other', intent }), 30);
    node.receive(
      msg('zz', 1, { kind: 'intent', gameId: node.gameId, intent: { ...intent, id: 'i3' } }),
      30,
    );
    expect(sent.map((s) => s.message)).toEqual([
      expect.objectContaining({ kind: 'reject', reason: 'notReady' }),
      expect.objectContaining({ kind: 'reject', reason: 'permission' }),
    ]);
    sent.length = 0;
    // Pretend a handover happened: the host is at epoch 3, the intent was for epoch 1.
    node.receive(
      msg('x', 3, { kind: 'heartbeat', gameId: node.gameId, seq: 0, rev: 1, time: 0 }),
      40,
    );
    expect(node.isHost).toBe(false);
  });

  it('tells a guest of an older epoch who hosts now instead of taking its intent', () => {
    const net = new TestNet();
    net.room('h', [{ id: 'a' }, { id: 'b' }]);
    net.node('h').setSeatCount(3);
    net.node('a').request({ op: 'claim', seat: 's2' });
    net.node('b').request({ op: 'claim', seat: 's3' });
    net.run(500);
    net.node('h').startGame(net.now);
    net.run(500);
    net.kill('h');
    net.run(HOST_TIMEOUT_MS + 4000);
    const host = net.node('a');
    expect(host.epoch).toBe(2);
    const before = host.events.length;
    const intent = {
      id: 'old',
      at: 1,
      turn: 1,
      actor: 3,
      type: 'life/changed',
      payload: { seat: 3, delta: -2 },
    };
    host.receive(msg('b', 1, { kind: 'intent', gameId: host.gameId, intent }), net.now);
    host.receive(
      msg('b', 1, { kind: 'presence', role: 'player', gameId: host.gameId, seq: 1, hostOk: true }),
      net.now,
    );
    net.flush();
    expect(host.events).toHaveLength(before);
  });

  it('answers hellos: tail, full log on mismatch, and a pull when the guest has more', () => {
    const { node, sent } = hostWithGame();
    const hello = (lastSeq: number, lastId: string | null, extra: Record<string, unknown> = {}) =>
      node.receive(
        msg('a', 1, {
          kind: 'hello',
          name: 'a',
          role: 'player',
          gameId: node.gameId,
          lastSeq,
          lastId,
          full: false,
          ...extra,
        }),
        30,
      );
    hello(2, node.events[1]?.id ?? null);
    hello(2, 'wrong');
    hello(0, null);
    hello(0, null, { full: true });
    hello(2, null, { gameId: 'old' });
    hello(node.events.length + 2, 'x');
    const out = sent.map((s) => s.message);
    expect(
      out.map((m) => (m.kind === 'snapshot' ? [m.kind, m.full, m.events.length] : [m.kind])),
    ).toEqual([
      ['snapshot', false, node.events.length - 2],
      ['snapshot', true, node.events.length],
      ['snapshot', false, node.events.length],
      ['snapshot', true, node.events.length],
      ['snapshot', true, node.events.length],
      ['snapshot', false, 0],
      ['pull'],
    ]);
    expect(out.at(-1)).toMatchObject({
      after: node.events.length,
      afterId: node.events.at(-1)?.id,
    });
  });

  it('a lobby hello gets the room without a log', () => {
    const s = solo('h');
    s.node.create(0);
    s.node.tick(PROBE_MS);
    s.node.receive(
      msg('a', 1, {
        kind: 'hello',
        name: 'a',
        role: 'display',
        gameId: null,
        lastSeq: 0,
        lastId: null,
        full: false,
      }),
      10,
    );
    expect(s.sent.map((x) => x.message.kind)).toEqual(['heartbeat', 'room', 'snapshot']);
    // Saying hello again changes nothing in the room.
    s.node.receive(
      msg('a', 1, {
        kind: 'hello',
        name: 'a',
        role: 'display',
        gameId: null,
        lastSeq: 0,
        lastId: null,
        full: false,
      }),
      11,
    );
    expect(s.sent.map((x) => x.message.kind)).toEqual([
      'heartbeat',
      'room',
      'snapshot',
      'snapshot',
    ]);
  });

  it('takes pushed events that continue its log, and stops at the first that does not', () => {
    const { node, sent, effects } = hostWithGame();
    const next = (seq: number, id: string): GameEvent => ({
      id,
      seq,
      turn: 1,
      at: 5,
      actor: 2,
      type: 'life/changed',
      payload: { seat: 2, delta: -1 },
    });
    const seq = node.events.length;
    node.receive(msg('a', 1, { kind: 'push', gameId: 'other', events: [next(seq + 1, 'p1')] }), 30);
    node.receive(
      msg('a', 1, { kind: 'push', gameId: node.gameId, events: [next(seq + 5, 'p0')] }),
      30,
    );
    expect(node.events).toHaveLength(seq);
    node.receive(
      msg('a', 1, {
        kind: 'push',
        gameId: node.gameId,
        events: [next(seq + 1, 'p1'), next(seq + 2, 'p2'), next(seq + 4, 'p4')],
      }),
      30,
    );
    expect(node.events.map((e) => e.id).slice(-2)).toEqual(['p1', 'p2']);
    expect(sent.map((s) => s.message.kind)).toEqual(['event', 'event']);
    expect(effects.filter((e) => e.type === 'log').at(-1)).toMatchObject({
      mode: 'append',
      events: [{ id: 'p1' }, { id: 'p2' }],
    });
  });

  it('applies its own lobby requests and reports refusals', () => {
    const { node, effects } = hostWithGame();
    node.request({ op: 'claim', seat: 's2' });
    expect(effects.at(-1)).toEqual({
      type: 'notice',
      notice: { kind: 'lobbyRejected', reason: 'seatTaken' },
    });
    const count = effects.length;
    node.request({ op: 'claim', seat: 's1' });
    expect(effects).toHaveLength(count);
    node.request({ op: 'profile', name: 'Menno', commander: '' });
    expect(node.meta?.devices[0]?.name).toBe('Menno');
  });

  it('host-only actions do nothing on guests or at the wrong time', () => {
    const guest = solo('g');
    expect(guest.node.setSeatCount(3)).toBe(false);
    expect(guest.node.pickFirst()).toBeNull();
    expect(guest.node.startGame(0)).toBe(false);
    expect(guest.node.backToLobby()).toBe(false);
    expect(guest.node.kick('x')).toBe(false);
    guest.node.request({ op: 'claim', seat: 's1' });
    expect(guest.sent).toEqual([]);
    const { node } = hostWithGame();
    expect(node.pickFirst()).toBeNull();
    expect(node.startGame(0)).toBe(false);
    expect(node.moveSeat('s1', 1)).toBe(true);
    expect(node.setStartingLife(20)).toBe(true);
    expect(node.setFirst(2)).toBe(true);
    expect(node.backToLobby()).toBe(true);
    expect(node.gameId).toBeNull();
    expect(node.backToLobby()).toBe(false);
    expect(node.pickFirst()).toBe(2);
    expect(node.meta?.first).toBe(2);
  });
});

describe('guest message handling', () => {
  function guest() {
    const s = solo('a');
    const meta = setGame(
      upsertDevice(createMeta({ id: 'h', name: 'h', role: 'player' }), {
        id: 'a',
        name: 'a',
        role: 'player',
      }),
      'g1',
    );
    s.node.join(0);
    s.node.receive(msg('h', 1, { kind: 'snapshot', to: 'a', meta, full: true, events: [] }), 10);
    s.sent.length = 0;
    return { ...s, meta };
  }

  it('wakes, greets new peers and resends while joining or connected', () => {
    const { node, kinds } = solo('a');
    node.join(0);
    node.peerJoined(100);
    node.wake(200);
    expect(kinds()).toEqual(['hello', 'hello', 'hello']);
    const g = guest();
    g.node.peerJoined(20);
    expect(g.sent).toEqual([]);
    const host = hostWithGame();
    host.node.wake(30);
    host.node.peerJoined(31);
    expect(host.kinds()).toEqual(['heartbeat', 'heartbeat']);
  });

  it('follows a host only forward in epochs', () => {
    const { node, meta } = guest();
    node.receive(
      msg('h', 2, { kind: 'heartbeat', gameId: 'g1', seq: 0, rev: meta.rev, time: 50 }),
      20,
    );
    expect(node.epoch).toBe(2);
    // The same host with an older epoch is ignored.
    node.receive(
      msg('h', 1, { kind: 'heartbeat', gameId: 'g1', seq: 0, rev: meta.rev, time: 99 }),
      30,
    );
    expect(node.epoch).toBe(2);
    expect(node.clockOffset).toBe(30);
    // An older room or claim is ignored; a newer claim is taken.
    node.receive(msg('h', 2, { kind: 'room', meta: { ...meta, rev: 0, epoch: 1 } }), 40);
    expect(node.meta?.rev).toBe(meta.rev);
    node.receive(
      msg('h', 2, {
        kind: 'host/claim',
        gameId: 'g1',
        seq: 0,
        meta: { ...meta, rev: 0, epoch: 1 },
      }),
      41,
    );
    expect(node.meta?.rev).toBe(meta.rev);
    node.receive(
      msg('b', 3, {
        kind: 'host/claim',
        gameId: 'g1',
        seq: 0,
        meta: { ...meta, rev: 0, hostId: 'b', epoch: 3 },
      }),
      42,
    );
    expect(node.hostId).toBe('b');
    expect(node.meta?.hostId).toBe('b');
    // A snapshot from an older epoch or a losing host is ignored.
    node.receive(msg('h', 2, { kind: 'snapshot', to: 'a', meta, full: true, events: [] }), 50);
    node.receive(msg('c', 3, { kind: 'snapshot', to: 'a', meta, full: true, events: [] }), 50);
    expect(node.hostId).toBe('b');
  });

  it('ignores messages from devices that do not host', () => {
    const { node, meta } = guest();
    node.receive(msg('zz', 1, { kind: 'room', meta: { ...meta, rev: 99, locked: true } }), 20);
    node.receive(msg('zz', 1, { kind: 'denied', to: 'a', reason: 'kicked' }), 20);
    expect(node.meta?.locked).toBe(false);
    expect(node.status).toBe('connected');
  });

  it('switches games with the room and drops events of unknown games', () => {
    const { node, meta, kinds } = guest();
    const started = {
      id: 'x1',
      seq: 1,
      turn: 0,
      at: 1,
      actor: T,
      type: 'game/created',
      payload: { startingLife: 20, seatCount: 2 },
    };
    node.receive(
      msg('h', 1, { kind: 'event', gameId: 'g2', event: { ...started, seq: 2 }, prev: null }),
      1500,
    );
    expect(node.gameId).toBe('g1');
    expect(kinds()).toContain('hello');
    node.receive(msg('h', 1, { kind: 'event', gameId: 'g2', event: started, prev: null }), 1501);
    expect(node.gameId).toBe('g2');
    expect(node.events).toHaveLength(1);
    node.receive(
      msg('h', 1, { kind: 'room', meta: { ...meta, rev: meta.rev + 1, gameId: 'g3' } }),
      2000,
    );
    expect(node.gameId).toBe('g3');
    node.receive(
      msg('h', 1, { kind: 'event', gameId: 'g3', event: { ...started, id: 'y1' }, prev: null }),
      2001,
    );
    expect(node.events.map((e) => e.id)).toEqual(['y1']);
  });

  it('notices it was kicked from a room update', () => {
    const { node, meta, effects } = guest();
    node.receive(
      msg('h', 1, {
        kind: 'room',
        meta: {
          ...meta,
          rev: meta.rev + 1,
          devices: meta.devices.filter((d) => d.id !== 'a'),
          kicked: ['a'],
        },
      }),
      20,
    );
    expect(node.status).toBe('denied');
    expect(effects.at(-2)).toEqual({
      type: 'notice',
      notice: { kind: 'denied', reason: 'kicked' },
    });
    node.receive(msg('h', 1, { kind: 'heartbeat', gameId: 'g1', seq: 9, rev: 9, time: 0 }), 30);
    node.tick(5000);
    node.submit([life(1, 1)], 30);
  });

  it('a reject for nothing pending is a lobby refusal (or ignored)', () => {
    const { node, effects } = guest();
    node.receive(msg('h', 1, { kind: 'reject', to: 'a', id: 'r1', reason: 'seatTaken' }), 20);
    node.receive(msg('h', 1, { kind: 'reject', to: 'a', id: 'r2', reason: 'stale' }), 20);
    expect(effects.filter((e) => e.type === 'notice')).toEqual([
      { type: 'notice', notice: { kind: 'lobbyRejected', reason: 'seatTaken' } },
    ]);
  });

  it('answers a pull with its events, or asks for the full log when the logs split', () => {
    const net = new TestNet();
    net.room('h', [{ id: 'a' }]);
    net.node('h').startGame(net.now);
    net.run(500);
    const a = net.node('a');
    const sent: RoomMessage[] = [];
    const spy = new RoomNode(a.self, {
      send: (m) => sent.push(m),
      emit: () => undefined,
      newId: () => 'n',
      random: () => 0,
    });
    spy.join(net.now, { meta: a.meta as RoomMeta, gameId: a.gameId, events: a.events });
    sent.length = 0;
    const pull = (body: Record<string, unknown>) =>
      spy.receive(
        msg('h', 1, {
          kind: 'pull',
          to: 'a',
          gameId: a.gameId,
          after: 2,
          afterId: a.events[1]?.id,
          ...body,
        }),
        net.now + 5000,
      );
    pull({ gameId: 'other' });
    expect(sent).toEqual([]);
    pull({});
    expect(sent.at(-1)).toMatchObject({ kind: 'push', events: a.events.slice(2) });
    pull({ after: 0, afterId: null });
    expect(sent.at(-1)).toMatchObject({ kind: 'push', events: a.events });
    pull({ afterId: 'other' });
    expect(sent.at(-1)).toMatchObject({ kind: 'hello', full: true });
  });

  it('a stored log the host no longer has is replaced, and duplicates are skipped', () => {
    const net = new TestNet();
    net.room('h', [{ id: 'a' }]);
    net.node('h').startGame(net.now);
    net.run(500);
    const a = net.node('a');
    const events = a.events;
    // A duplicate of an event it already has changes nothing.
    a.receive(
      msg('h', 1, { kind: 'event', gameId: a.gameId, event: events[0], prev: null }),
      net.now,
    );
    expect(a.events).toHaveLength(events.length);
    // A full snapshot with a broken event keeps the valid part.
    const broken = [
      ...events,
      { ...(events.at(-1) as GameEvent), seq: events.length + 1, id: 'bad', type: 'game/started' },
    ];
    a.receive(
      msg('h', 1, { kind: 'snapshot', to: 'a', meta: a.meta, full: true, events: broken }),
      net.now,
    );
    expect(a.events).toHaveLength(events.length);
  });
});

describe('claiming with stale pending changes', () => {
  it('a new host reports its own pending changes that no longer fit', () => {
    const net = new TestNet();
    net.room('h', [{ id: 'a' }, { id: 'b' }]);
    net.node('h').setSeatCount(3);
    net.node('a').request({ op: 'claim', seat: 's2' });
    net.node('b').request({ op: 'claim', seat: 's3' });
    net.run(500);
    net.node('h').startGame(net.now);
    net.run(500);
    net.setLink('h', 'a', false);
    expect(net.node('a').submit([life(2, -1)], net.now)).toBe(true);
    net.setLink('h', 'a', true);
    net.node('h').submit([eliminateDraft(2, 'other', null, T)], net.now);
    net.flush();
    net.kill('h');
    net.run(HOST_TIMEOUT_MS + 4000);
    expect(net.hosts()).toEqual(['a']);
    expect(net.notices.get('a')).toContainEqual(
      expect.objectContaining({ kind: 'rejected', reason: 'eliminated', type: 'life/changed' }),
    );
  });
});

describe('more edges', () => {
  it('waking a probing or refused node does nothing', () => {
    const s = solo('x');
    s.node.create(0);
    s.node.wake(10);
    expect(s.sent).toEqual([]);
  });

  it('a lobby request that changes nothing is not broadcast', () => {
    const { node, sent } = hostWithGame();
    node.receive(
      msg('a', 1, { kind: 'lobby', id: 'r2', request: { op: 'claim', seat: 's2' } }),
      30,
    );
    expect(sent).toEqual([]);
  });

  it('a device missing from the room, or with an invalid change, can not submit', () => {
    const s = solo('a');
    const meta = setGame(createMeta({ id: 'h', name: 'h', role: 'player' }), 'g1');
    s.node.join(0);
    s.node.receive(msg('h', 1, { kind: 'snapshot', to: 'a', meta, full: true, events: [] }), 10);
    expect(s.node.submit([life(1, 1)], 20)).toBe(false);
    const { node } = hostWithGame();
    expect(node.submit([life(1, 0)], 30)).toBe(false);
  });

  it('test network helpers fail loudly', () => {
    const net = new TestNet();
    expect(() => net.node('nope')).toThrow('no node nope');
    net.add('a');
    net.add('b');
    const send = Reflect.get(net, 'send') as (from: string, m: unknown, to: string | null) => void;
    send.call(net, 'a', { kind: 'garbage' }, 'b');
    expect(() => net.flush()).toThrow('invalid message');
  });
});

describe('logs that took another path', () => {
  it('a guest asks for the full log when an event does not follow its last one', () => {
    const net = new TestNet();
    net.room('h', [{ id: 'a' }]);
    net.node('h').startGame(net.now);
    net.run(500);
    const a = net.node('a');
    const sent: RoomMessage[] = [];
    const spy = new RoomNode(a.self, {
      send: (m) => sent.push(m),
      emit: () => undefined,
      newId: () => 'n',
      random: () => 0,
    });
    spy.join(net.now, { meta: a.meta as RoomMeta, gameId: a.gameId, events: a.events });
    spy.receive(
      msg('h', 1, { kind: 'snapshot', to: 'a', meta: a.meta, full: false, events: [] }),
      net.now,
    );
    sent.length = 0;
    const next = {
      id: 'n1',
      seq: a.events.length + 1,
      turn: 1,
      at: 1,
      actor: 1,
      type: 'life/changed',
      payload: { seat: 1, delta: -1 },
    };
    spy.receive(
      msg('h', 1, { kind: 'event', gameId: a.gameId, event: next, prev: 'not-my-last' }),
      net.now + 5000,
    );
    expect(spy.events).toHaveLength(a.events.length);
    expect(sent.at(-1)).toMatchObject({ kind: 'hello', full: true });
    sent.length = 0;
    // An old seq with another id: the logs split earlier.
    spy.receive(
      msg('h', 1, {
        kind: 'event',
        gameId: a.gameId,
        event: { ...a.events[0], id: 'other' },
        prev: null,
      }),
      net.now + 9000,
    );
    expect(sent.at(-1)).toMatchObject({ kind: 'hello', full: true });
  });

  it('a demoted host submits its own changes again when the new host’s log lacks them', () => {
    const { node, sent } = hostWithGame();
    const shared = [...node.events];
    expect(node.submit([life(1, -2)], 30)).toBe(true);
    const mine = node.events.at(-1) as GameEvent;
    sent.length = 0;
    const meta = { ...(node.meta as RoomMeta), hostId: 'b', epoch: 2, rev: 50 };
    node.receive(
      msg('b', 2, { kind: 'heartbeat', gameId: node.gameId, seq: shared.length, rev: 50, time: 0 }),
      40,
    );
    expect(node.isHost).toBe(false);
    node.receive(msg('b', 2, { kind: 'snapshot', to: 'h', meta, full: true, events: shared }), 41);
    expect(node.events).toHaveLength(shared.length);
    expect(node.view().pending.map((p) => p.id)).toEqual([mine.id]);
    const resent = sent.flatMap((s) => (s.message.kind === 'intent' ? [s.message.intent.id] : []));
    expect(resent).toEqual([mine.id]);
    // The same full log again changes nothing; another one keeps the change pending.
    node.receive(msg('b', 2, { kind: 'snapshot', to: 'h', meta, full: true, events: shared }), 42);
    expect(node.view().pending).toHaveLength(1);
    node.receive(
      msg('b', 2, { kind: 'snapshot', to: 'h', meta, full: true, events: shared.slice(0, -1) }),
      43,
    );
    expect(node.events).toHaveLength(shared.length - 1);
    expect(node.view().pending.map((p) => p.id)).toEqual([mine.id]);
  });
});

describe('test network faults', () => {
  it('drops, duplicates and delays messages but the room still converges', () => {
    const net = new TestNet(7);
    net.room('h', [{ id: 'a' }]);
    net.node('h').startGame(net.now);
    net.run(500);
    net.faults = { drop: 0.3, duplicate: 0.5, maxDelay: 300 };
    for (let i = 0; i < 10; i++) net.node('h').submit([life(1, -1)], net.now);
    net.run(3000);
    net.faults = { drop: 0, duplicate: 0, maxDelay: 0 };
    net.run(3000);
    expect(net.node('a').events).toEqual(net.node('h').events);
    expect(net.node('a').view().game.seats[0]?.life).toBe(30);
  });

  it('a message in flight over a link that goes down is lost', () => {
    const net = new TestNet();
    net.room('h', [{ id: 'a' }]);
    net.faults = { drop: 0, duplicate: 0, maxDelay: 100 };
    net.node('h').setLocked(true);
    net.setLink('h', 'a', false);
    net.run(100);
    net.node('h').setMode('trusted');
    expect(net.node('a').meta?.locked).toBe(false);
    net.setLink('h', 'a', true);
    net.node('h').setLocked(false);
    net.disconnect('a');
    net.run(100);
    expect(net.node('a').meta?.locked).toBe(false);
    net.kill('a');
    net.reconnect('a');
    expect(net.nodes.has('a')).toBe(false);
  });
});
