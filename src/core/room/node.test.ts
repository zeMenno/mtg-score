import { describe, expect, it } from 'vitest';
import { commanderDamageDraft, counterDraft, passTurnDraft } from '../game/drafts';
import type { EventDraft } from '../game/log';
import { TABLE_ACTOR, type GameEvent } from '../game/types';
import { logHash } from './hash';
import { HOST_TIMEOUT_MS } from './election';
import { JOIN_TIMEOUT_MS, PROBE_MS, RESEND_MS, type RoomNode } from './node';
import { PROTOCOL_VERSION, type RoomMessage } from './messages';
import { TestNet } from './testnet';

const T = TABLE_ACTOR;

function life(seat: number, delta: number): EventDraft {
  return { type: 'life/changed', actor: T, payload: { seat, delta } };
}

/** A room with host h and guests g1…gN, each player in their own seat, game started. */
function startedRoom(guests = 3, seed = 1): TestNet {
  const net = new TestNet(seed);
  net.room(
    'h',
    Array.from({ length: guests }, (_, i) => ({ id: `g${i + 1}` })),
  );
  const host = net.node('h');
  host.setSeatCount(guests + 1);
  for (let i = 1; i <= guests; i++) net.node(`g${i}`).request({ op: 'claim', seat: `s${i + 1}` });
  net.run(500);
  expect(host.startGame(net.now)).toBe(true);
  net.run(500);
  return net;
}

function hashes(net: TestNet): string[] {
  return [...net.nodes.values()].map((n) => logHash(n.events));
}

function lives(node: RoomNode): number[] {
  return node.view().game.seats.map((s) => s.life);
}

describe('creating and joining', () => {
  it('a creator listens first, then hosts with itself in seat 1', () => {
    const net = new TestNet();
    const host = net.add('h');
    host.create(net.now);
    expect(host.status).toBe('probing');
    net.run(PROBE_MS - 250);
    expect(host.isHost).toBe(false);
    net.run(250);
    expect(host.isHost).toBe(true);
    expect(host.meta?.devices).toEqual([{ id: 'h', name: 'h', role: 'player', seat: 's1' }]);
    expect(host.seat).toBe(1);
  });

  it('a creator that hears an existing host gives up the number', () => {
    const net = new TestNet();
    net.room('h', []);
    const other = net.add('x');
    other.create(net.now);
    net.run(500);
    expect(other.status).toBe('denied');
    expect(net.notices.get('x')).toEqual([{ kind: 'occupied' }]);
    expect(net.hosts()).toEqual(['h']);
  });

  it('a creator ignores guests waiting for the room; they join once it hosts', () => {
    const net = new TestNet();
    const guest = net.add('g');
    guest.join(net.now);
    net.run(3000);
    const host = net.add('x');
    host.create(net.now);
    host.peerJoined(net.now);
    net.run(4000);
    expect(net.notices.get('x')).toEqual([]);
    expect(host.isHost).toBe(true);
    expect(guest.status).toBe('connected');
  });

  it('guests join, see the room and claim seats; conflicts are refused', () => {
    const net = new TestNet();
    net.room('h', [{ id: 'a' }, { id: 'b' }, { id: 'tv', role: 'display' }]);
    for (const id of ['a', 'b', 'tv']) expect(net.node(id).status).toBe('connected');
    net.node('a').request({ op: 'claim', seat: 's2' });
    net.node('b').request({ op: 'claim', seat: 's2' });
    net.run(500);
    const meta = net.node('b').meta;
    expect(meta?.devices.find((d) => d.id === 'a')?.seat).toBe('s2');
    expect(meta?.devices.find((d) => d.id === 'b')?.seat).toBeNull();
    expect(net.notices.get('b')).toEqual([{ kind: 'lobbyRejected', reason: 'seatTaken' }]);
    net.node('tv').request({ op: 'claim', seat: 's3' });
    net.run(500);
    expect(net.notices.get('tv')).toEqual([{ kind: 'lobbyRejected', reason: 'permission' }]);
  });

  it('a guest with no host times out (join failure)', () => {
    const net = new TestNet();
    const guest = net.add('a');
    guest.join(net.now);
    net.run(JOIN_TIMEOUT_MS - 250);
    expect(guest.joinTimedOut(net.now)).toBe(false);
    net.run(250);
    expect(guest.joinTimedOut(net.now)).toBe(true);
    // A host that shows up later still lets it in.
    net.add('h').create(net.now);
    net.run(4000);
    expect(guest.status).toBe('connected');
    expect(guest.joinTimedOut(net.now)).toBe(false);
  });

  it('a locked room refuses new devices but lets known ones back in', () => {
    const net = new TestNet();
    net.room('h', [{ id: 'a' }]);
    net.node('h').setLocked(true);
    net.run(500);
    const late = net.add('late');
    late.join(net.now);
    net.run(1000);
    expect(late.status).toBe('denied');
    expect(late.deniedReason).toBe('locked');
    net.disconnect('a');
    net.run(1000);
    net.reconnect('a');
    net.node('a').wake(net.now);
    net.run(1000);
    expect(net.node('a').status).toBe('connected');
  });

  it('a kicked device is removed and can not come back', () => {
    const net = new TestNet();
    net.room('h', [{ id: 'a' }, { id: 'b' }]);
    net.node('a').request({ op: 'claim', seat: 's2' });
    net.run(500);
    expect(net.node('h').kick('a')).toBe(true);
    net.run(500);
    expect(net.node('a').status).toBe('denied');
    expect(net.node('a').deniedReason).toBe('kicked');
    expect(net.node('b').meta?.devices.map((d) => d.id)).toEqual(['h', 'b']);
    expect(net.node('b').meta?.seats[1]?.name).toBe('');
    const again = net.add('a2');
    net.nodes.delete('a2');
    // The same device id saying hello again is denied.
    const back = net.add('a');
    back.join(net.now);
    net.run(1000);
    expect(back.status).toBe('denied');
    expect(again.status).toBe('joining');
    expect(net.node('h').kick('h')).toBe(false);
  });
});

describe('playing', () => {
  it('starts the game on every device with the same log', () => {
    const net = startedRoom(3);
    expect(new Set(hashes(net)).size).toBe(1);
    expect(net.node('g2').view().game.phase).toBe('playing');
    expect(net.node('g2').seat).toBe(3);
    expect(
      net
        .node('g2')
        .view()
        .game.seats.map((s) => s.name),
    ).toEqual(['h', 'g1', 'g2', 'g3']);
  });

  it('a guest sees its own change at once (pending), then confirmed', () => {
    const net = startedRoom(2);
    const g1 = net.node('g1');
    expect(g1.submit([life(2, -3)], net.now)).toBe(true);
    expect(g1.view().pending).toHaveLength(1);
    expect(lives(g1)).toEqual([40, 37, 40]);
    expect(lives(net.node('h'))).toEqual([40, 40, 40]);
    net.flush();
    expect(g1.view().pending).toHaveLength(0);
    expect(lives(net.node('h'))).toEqual([40, 37, 40]);
    expect(lives(net.node('g2'))).toEqual([40, 37, 40]);
    expect(g1.events.at(-1)?.actor).toBe(2);
  });

  it('own-seat rules are checked locally and by the host (forged intents are rejected)', () => {
    const net = startedRoom(2);
    const g1 = net.node('g1');
    expect(g1.submit([life(3, -3)], net.now)).toBe(false);
    // A forged intent straight onto the wire.
    const forged: RoomMessage = {
      v: PROTOCOL_VERSION,
      from: 'g1',
      epoch: g1.epoch,
      kind: 'intent',
      gameId: g1.gameId as string,
      intent: {
        id: 'forged1',
        at: 1,
        turn: 1,
        actor: 2,
        type: 'life/changed',
        payload: { seat: 3, delta: -9 },
      },
    };
    net.node('h').receive(forged, net.now);
    net.flush();
    expect(lives(net.node('h'))).toEqual([40, 40, 40]);
    const rejects = net.received.get('g1')?.filter((m) => m.kind === 'reject');
    expect(rejects).toEqual([expect.objectContaining({ id: 'forged1', reason: 'permission' })]);
    // Acting in someone else's name is refused too.
    net.node('h').receive(
      {
        ...forged,
        intent: { ...forged.intent, id: 'forged2', actor: 3, payload: { seat: 3, delta: -1 } },
      } as RoomMessage,
      net.now,
    );
    net.flush();
    expect(lives(net.node('h'))).toEqual([40, 40, 40]);
  });

  it('the host fixes another seat and the event is marked byHost', () => {
    const net = startedRoom(2);
    expect(net.node('h').submit([life(3, -2)], net.now)).toBe(true);
    net.flush();
    const last = net.node('g2').events.at(-1) as GameEvent;
    expect(last.byHost).toBe(true);
    expect(last.actor).toBe(1);
    expect(net.node('h').submit([life(1, -1)], net.now)).toBe(true);
    net.flush();
    expect(net.node('g2').events.at(-1)?.byHost).toBeUndefined();
  });

  it('commander damage to two targets at once, and the defender can undo it', () => {
    const net = startedRoom(3);
    const g1 = net.node('g1');
    expect(
      g1.submit(
        [commanderDamageDraft(1, 2, 0, 5, T), commanderDamageDraft(3, 2, 0, 7, T)],
        net.now,
      ),
    ).toBe(true);
    net.flush();
    expect(lives(net.node('g2'))).toEqual([35, 40, 33, 40]);
    const hit = net.node('g2').events.at(-1) as GameEvent;
    const undo: EventDraft = { type: 'event/reverted', actor: T, payload: { eventId: hit.id } };
    expect(net.node('g2').submit([undo], net.now)).toBe(true);
    // Someone not involved may not undo it.
    expect(net.node('g3').submit([undo], net.now)).toBe(false);
    net.flush();
    expect(lives(net.node('g3'))).toEqual([35, 40, 40, 40]);
  });

  it('turns pass only from the active player; the host passes for anyone', () => {
    const net = startedRoom(2);
    const g1 = net.node('g1');
    const pass = () => passTurnDraft(g1.view().game, T) as EventDraft;
    expect(g1.submit([pass()], net.now)).toBe(false);
    expect(net.node('h').submit([pass()], net.now)).toBe(true);
    net.flush();
    expect(g1.view().game.activeSeat).toBe(2);
    expect(g1.submit([pass()], net.now)).toBe(true);
    net.flush();
    expect(net.node('h').view().game.activeSeat).toBe(3);
    // The host passed for seat 1 (its own seat) — not "by host"; for seat 3 it is.
    expect(net.node('h').submit([pass()], net.now)).toBe(true);
    net.flush();
    expect(net.node('g2').events.at(-1)?.byHost).toBe(true);
  });

  it('trusted table lets any player change any seat; displays never change anything', () => {
    const net = new TestNet();
    net.room('h', [{ id: 'a' }, { id: 'tv', role: 'display' }]);
    net.node('h').setSeatCount(2);
    net.node('a').request({ op: 'claim', seat: 's2' });
    net.node('h').setMode('trusted');
    net.run(500);
    net.node('h').startGame(net.now);
    net.run(500);
    expect(net.node('a').submit([life(1, -4)], net.now)).toBe(true);
    expect(net.node('tv').submit([life(1, -4)], net.now)).toBe(false);
    net.flush();
    expect(lives(net.node('tv'))).toEqual([36, 40]);
    expect(net.node('tv').events.at(-1)?.byHost).toBeUndefined();
  });

  it('a rejected intent disappears from pending with a notice (stale turn pass)', () => {
    const net = startedRoom(1);
    const h = net.node('h');
    const g1 = net.node('g1');
    // Both press "pass" for seat 1's turn at once: the guest's arrives second and is stale.
    expect(h.submit([passTurnDraft(h.view().game, T) as EventDraft], net.now)).toBe(true);
    const stale: RoomMessage = {
      v: PROTOCOL_VERSION,
      from: 'g1',
      epoch: g1.epoch,
      kind: 'intent',
      gameId: g1.gameId as string,
      intent: {
        id: 'old-pass',
        at: 1,
        turn: 1,
        actor: 2,
        type: 'turn/passed',
        payload: { from: 1, to: 2 },
      },
    };
    // Seat 2 may take the turn only when seat 1 is out; here it is a permission problem.
    h.receive(stale, net.now);
    net.flush();
    expect(
      net.received.get('g1')?.some((m) => m.kind === 'reject' && m.reason === 'permission'),
    ).toBe(true);
    expect(g1.submit([counterDraft(2, 'poison', 1, T)], net.now)).toBe(true);
    // The host refuses it after the guest submitted (it was knocked out meanwhile).
    h.submit(
      [{ type: 'player/eliminated', actor: T, payload: { seat: 2, cause: 'other' } }],
      net.now,
    );
    net.flush();
    expect(g1.view().pending).toHaveLength(0);
    expect(net.notices.get('g1')).toContainEqual(
      expect.objectContaining({ kind: 'rejected', reason: 'eliminated', type: 'counter/changed' }),
    );
  });

  it('intents during the lobby are refused', () => {
    const net = new TestNet();
    net.room('h', [{ id: 'a' }]);
    expect(net.node('a').submit([life(1, 1)], net.now)).toBe(false);
  });
});

describe('dropped messages and reconnecting', () => {
  it('a lost intent is sent again; a duplicate is not applied twice', () => {
    const net = startedRoom(1);
    const g1 = net.node('g1');
    net.faults = { drop: 1, duplicate: 0, maxDelay: 0 };
    g1.submit([life(2, -1)], net.now);
    net.flush();
    net.faults = { drop: 0, duplicate: 1, maxDelay: 0 };
    net.run(RESEND_MS + 500);
    net.faults = { drop: 0, duplicate: 0, maxDelay: 0 };
    net.run(RESEND_MS + 500);
    expect(lives(net.node('h'))).toEqual([40, 39]);
    expect(new Set(hashes(net)).size).toBe(1);
    expect(g1.view().pending).toHaveLength(0);
  });

  it('a lost event is caught up from the heartbeat', () => {
    const net = startedRoom(2);
    net.setLink('h', 'g2', false);
    net.node('h').submit([life(1, -5)], net.now);
    net.flush();
    net.setLink('h', 'g2', true);
    net.run(2500);
    expect(lives(net.node('g2'))).toEqual([35, 40, 40]);
  });

  it('a device that was offline catches up with only the missing events', () => {
    const net = startedRoom(2);
    const g2 = net.node('g2');
    g2.setOnline(false, net.now);
    net.disconnect('g2');
    expect(g2.reconnecting(net.now)).toBe(true);
    net.node('g1').submit([life(2, -2)], net.now);
    net.node('h').submit([life(1, -1)], net.now);
    // Offline, g2 keeps playing locally: its change waits as pending.
    expect(g2.submit([life(3, -4)], net.now)).toBe(true);
    net.run(1000);
    expect(lives(g2)).toEqual([40, 40, 36]);
    net.reconnect('g2');
    g2.setOnline(true, net.now);
    net.run(1000);
    expect(lives(g2)).toEqual([39, 38, 36]);
    expect(new Set(hashes(net)).size).toBe(1);
    const snapshot = net.received
      .get('g2')
      ?.filter((m) => m.kind === 'snapshot')
      .at(-1);
    expect(snapshot).toMatchObject({ full: false });
    expect(snapshot?.kind === 'snapshot' && snapshot.events.length).toBeLessThanOrEqual(3);
  });

  it('a woken phone asks for missed events', () => {
    const net = startedRoom(1);
    net.setLink('h', 'g1', false);
    net.node('h').submit([life(1, -3)], net.now);
    net.flush();
    net.setLink('h', 'g1', true);
    net.node('g1').wake(net.now);
    net.flush();
    expect(lives(net.node('g1'))).toEqual([37, 40]);
  });

  it('a device that reloads resumes from its stored log', () => {
    const net = startedRoom(1);
    net.node('h').submit([life(1, -3)], net.now);
    net.run(500);
    const old = net.node('g1');
    const stored = { meta: old.meta!, gameId: old.gameId, events: old.events };
    net.kill('g1');
    net.node('h').submit([life(1, -1)], net.now);
    net.run(500);
    const again = net.add('g1');
    again.join(net.now, stored);
    net.run(1000);
    expect(lives(again)).toEqual([36, 40]);
    expect(new Set(hashes(net)).size).toBe(1);
  });

  it('a host that reloads resumes as host', () => {
    const net = startedRoom(1);
    const old = net.node('h');
    const stored = { meta: old.meta!, gameId: old.gameId, events: old.events };
    net.kill('h');
    const again = net.add('h');
    again.resumeHost(net.now, stored);
    net.run(1000);
    expect(again.isHost).toBe(true);
    net.node('g1').submit([life(2, -1)], net.now);
    net.run(500);
    expect(lives(again)).toEqual([40, 39]);
  });
});

describe('host handover', () => {
  it('a new host takes over 6 s after the host goes quiet (highest seq, then lowest id)', () => {
    const net = startedRoom(3);
    net.kill('h');
    net.run(HOST_TIMEOUT_MS - 500);
    expect(net.hosts()).toEqual([]);
    net.run(4000);
    expect(net.hosts()).toEqual(['g1']);
    expect(net.node('g2').hostId).toBe('g1');
    expect(net.node('g3').epoch).toBe(2);
    expect(net.node('g3').meta?.hostId).toBe('g1');
    net.node('g3').submit([life(4, -6)], net.now);
    net.run(500);
    expect(lives(net.node('g2'))).toEqual([40, 40, 40, 34]);
    expect(new Set(hashes(net)).size).toBe(1);
  });

  it('the device with the most events wins the election', () => {
    const net = startedRoom(3);
    // g3 hears one more event than the others before the host dies.
    net.setLink('h', 'g1', false);
    net.setLink('h', 'g2', false);
    net.node('h').submit([life(1, -2)], net.now);
    net.flush();
    net.kill('h');
    net.run(HOST_TIMEOUT_MS + 4000);
    expect(net.hosts()).toEqual(['g3']);
    expect(new Set(hashes(net)).size).toBe(1);
    expect(lives(net.node('g1'))).toEqual([38, 40, 40, 40]);
  });

  it('pending intents survive the handover', () => {
    const net = startedRoom(2);
    net.kill('h');
    expect(net.node('g2').submit([life(3, -1)], net.now)).toBe(true);
    expect(net.node('g1').submit([life(2, -1)], net.now)).toBe(true);
    net.run(HOST_TIMEOUT_MS + 6000);
    expect(lives(net.node('g1'))).toEqual([40, 39, 39]);
    expect(lives(net.node('g2'))).toEqual([40, 39, 39]);
    expect(new Set(hashes(net)).size).toBe(1);
  });

  it('nobody claims when the whole network drops; the host log wins afterwards', () => {
    const net = startedRoom(2);
    for (const id of ['h', 'g1', 'g2']) net.disconnect(id);
    net.node('h').submit([life(1, -1)], net.now);
    net.node('g1').submit([life(2, -2)], net.now);
    net.run(HOST_TIMEOUT_MS + 6000);
    expect(net.hosts()).toEqual(['h']);
    expect(net.node('g1').reconnecting(net.now)).toBe(true);
    for (const id of ['h', 'g1', 'g2']) net.reconnect(id);
    net.run(4000);
    expect(net.hosts()).toEqual(['h']);
    expect(lives(net.node('g2'))).toEqual([39, 38, 40]);
    expect(new Set(hashes(net)).size).toBe(1);
  });

  it('nobody claims while another device still hears the host', () => {
    const net = startedRoom(2);
    net.setLink('h', 'g1', false);
    net.run(HOST_TIMEOUT_MS + 6000);
    expect(net.hosts()).toEqual(['h']);
  });

  it('the old host comes back as a guest; what it did alone is merged', () => {
    const net = startedRoom(2);
    net.disconnect('h');
    net.node('h').submit([life(1, -1)], net.now);
    net.run(HOST_TIMEOUT_MS + 4000);
    // Cut off, the old host still hosts its own copy; the others elected g1.
    expect(net.hosts().sort()).toEqual(['g1', 'h']);
    expect(net.node('g2').hostId).toBe('g1');
    net.node('g2').submit([life(3, -3)], net.now);
    net.run(500);
    net.reconnect('h');
    net.run(4000);
    expect(net.hosts()).toEqual(['g1']);
    expect(net.node('h').isHost).toBe(false);
    expect(net.node('h').epoch).toBe(2);
    // The new host's log wins; the old host's own change is submitted again on top.
    expect(lives(net.node('g2'))).toEqual([39, 40, 37]);
    expect(new Set(hashes(net)).size).toBe(1);
  });

  it('messages from an older epoch are ignored', () => {
    const net = startedRoom(2);
    net.kill('h');
    net.run(HOST_TIMEOUT_MS + 4000);
    const g2 = net.node('g2');
    const before = logHash(g2.events);
    const stale: RoomMessage = {
      v: PROTOCOL_VERSION,
      from: 'h',
      epoch: 1,
      kind: 'event',
      gameId: g2.gameId as string,
      event: { ...(g2.events.at(-1) as GameEvent), seq: g2.events.length + 1, id: 'zombie' },
      prev: g2.events.at(-1)?.id ?? null,
    };
    g2.receive(stale, net.now);
    g2.receive(
      {
        v: PROTOCOL_VERSION,
        from: 'h',
        epoch: 1,
        kind: 'heartbeat',
        gameId: g2.gameId,
        seq: 99,
        rev: 99,
        time: 0,
      },
      net.now,
    );
    expect(logHash(g2.events)).toBe(before);
    expect(g2.hostId).toBe('g1');
  });

  it('two claims at the same epoch settle on the lowest device id', () => {
    const net = startedRoom(2);
    net.add('tv', 'display').join(net.now);
    net.run(1000);
    // g1 and g2 can't see each other, but both see the display: both claim epoch 2.
    net.setLink('g1', 'g2', false);
    net.kill('h');
    net.run(HOST_TIMEOUT_MS + 4000);
    expect(net.hosts().sort()).toEqual(['g1', 'g2']);
    expect(net.node('tv').hostId).toBe('g1');
    net.setLink('g1', 'g2', true);
    net.run(4000);
    expect(net.hosts()).toEqual(['g1']);
    expect(new Set(hashes(net)).size).toBe(1);
  });
});

describe('private messages', () => {
  it('reach only the addressed device', () => {
    const net = startedRoom(2);
    net.node('h').sendPrivate('g2', 'role', { role: 'Assassin' });
    net.flush();
    const got = (id: string) => net.effects.get(id)?.filter((e) => e.type === 'private');
    expect(got('g2')).toEqual([
      { type: 'private', from: 'h', channel: 'role', payload: { role: 'Assassin' } },
    ]);
    expect(got('g1')).toEqual([]);
    expect(net.received.get('g1')?.some((m) => m.kind === 'private')).toBe(false);
  });
});

describe('quiet events (animations skip them)', () => {
  const quiet = (node: RoomNode) => node.view().quietSeq;

  it('events that arrive live stay loud on every device', () => {
    const net = startedRoom(2);
    const before = net.node('g1').view().game.seq;
    net.node('g2').submit([life(3, -2)], net.now);
    net.run(500);
    for (const id of ['h', 'g1', 'g2']) {
      expect(net.node(id).view().game.seq).toBe(before + 1);
      expect(quiet(net.node(id))).toBeLessThan(before + 1);
    }
  });

  it('a catch-up after being offline is quiet up to where it caught up', () => {
    const net = startedRoom(2);
    const g2 = net.node('g2');
    g2.setOnline(false, net.now);
    net.disconnect('g2');
    net.node('g1').submit([life(2, -2)], net.now);
    net.node('h').submit([life(1, -1)], net.now);
    net.run(1000);
    const offlineSeq = g2.view().game.seq;
    net.seen.set('g2', []);
    net.reconnect('g2');
    g2.setOnline(true, net.now);
    net.run(1000);
    expect(quiet(g2)).toBe(g2.view().game.seq);
    // Whenever a store looked during the catch-up, the caught-up events were already quiet.
    const seen = net.seen.get('g2') ?? [];
    expect(seen.some(([seq]) => seq > offlineSeq)).toBe(true);
    for (const [seq, quietSeq] of seen) expect(quietSeq).toBeGreaterThanOrEqual(seq);
    // The next live event is loud again.
    net.node('h').submit([life(1, -1)], net.now);
    net.run(500);
    expect(quiet(g2)).toBe(g2.view().game.seq - 1);
  });

  it('a woken phone that missed events gets them quietly', () => {
    const net = startedRoom(1);
    net.setLink('h', 'g1', false);
    net.node('h').submit([life(1, -3)], net.now);
    net.flush();
    net.setLink('h', 'g1', true);
    net.node('g1').wake(net.now);
    net.flush();
    const g1 = net.node('g1');
    expect(lives(g1)).toEqual([37, 40]);
    expect(quiet(g1)).toBe(g1.view().game.seq);
  });

  it('a reload resumes quietly from the stored log', () => {
    const net = startedRoom(1);
    net.node('h').submit([life(1, -3)], net.now);
    net.run(500);
    const old = net.node('g1');
    const stored = { meta: old.meta!, gameId: old.gameId, events: old.events };
    net.kill('g1');
    const again = net.add('g1');
    again.join(net.now, stored);
    expect(quiet(again)).toBe(stored.events.length);
  });

  it('a new game starts with nothing quiet', () => {
    const net = startedRoom(1);
    const host = net.node('h');
    expect(host.backToLobby()).toBe(true);
    net.run(500);
    expect(quiet(net.node('g1'))).toBe(0);
  });

  it('a swapped log after a handover is quiet', () => {
    const net = startedRoom(3);
    net.setLink('h', 'g1', false);
    net.setLink('h', 'g2', false);
    net.node('h').submit([life(1, -2)], net.now);
    net.flush();
    net.kill('h');
    net.run(HOST_TIMEOUT_MS + 4000);
    // g3 heard one more event and won; g1 and g2 took that event in a catch-up.
    for (const id of ['g1', 'g2']) {
      const node = net.node(id);
      expect(quiet(node)).toBe(node.view().game.seq);
    }
  });
});
