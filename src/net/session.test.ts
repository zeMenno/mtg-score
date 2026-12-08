import { describe, expect, it } from 'vitest';
import type { EventDraft } from '../core/game/log';
import { replay } from '../core/game/replay';
import type { GameState } from '../core/game/state';
import type { GameEvent } from '../core/game/types';
import { HOST_TIMEOUT_MS } from '../core/room/election';
import type { RoomMessage } from '../core/room/messages';
import { PROBE_MS, type Notice } from '../core/room/node';
import type { RoomStorage, StoredRoom } from '../core/room/storage';
import type { RoomMeta } from '../core/room/types';
import { MemoryHub } from './memory';
import {
  MAX_CREATE_ATTEMPTS,
  RESUME_WITHIN_MS,
  RoomSession,
  TICK_MS,
  randomRoomNumber,
  type SessionEnv,
} from './session';

/** A fake clock driving every session's timers; network/visibility handlers are kept. */
class Clock {
  now = 1_000_000;
  private timers: { ms: number; fn: () => void; next: number }[] = [];
  online = true;
  readonly watchers: { online(): void; offline(): void; visible(): void }[] = [];
  private ids = 0;

  env(prefix: string): SessionEnv {
    return {
      now: () => this.now,
      every: (ms, fn) => {
        const timer = { ms, fn, next: this.now + ms };
        this.timers.push(timer);
        return () => {
          this.timers = this.timers.filter((t) => t !== timer);
        };
      },
      online: () => this.online,
      watch: (handlers) => {
        this.watchers.push(handlers);
        return () => this.watchers.splice(this.watchers.indexOf(handlers), 1);
      },
      random: () => 0.123456,
      newId: () => `${prefix}${String(++this.ids).padStart(6, '0')}`,
    };
  }

  /** Advances time, firing timers and letting messages flow after each step. */
  async run(ms: number): Promise<void> {
    const end = this.now + ms;
    while (this.now < end) {
      this.now = Math.min(end, this.now + TICK_MS);
      for (const t of [...this.timers]) {
        if (t.next <= this.now) {
          t.next += t.ms;
          t.fn();
        }
      }
      await settle();
    }
  }
}

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

class MemoryStorage implements RoomStorage {
  rooms = new Map<string, StoredRoom>();
  writes = 0;

  load(room: string): Promise<StoredRoom | null> {
    return Promise.resolve(this.rooms.get(room) ?? null);
  }

  saveMeta(room: string, meta: RoomMeta, gameId: string | null, at: number): void {
    this.writes++;
    const old = this.rooms.get(room);
    const events = old?.gameId === gameId ? old.events : [];
    this.rooms.set(room, { meta, gameId, events, savedAt: at });
  }

  append(room: string, gameId: string, events: readonly GameEvent[], _state: GameState): void {
    this.writes++;
    const old = this.rooms.get(room) as StoredRoom;
    this.rooms.set(room, {
      ...old,
      gameId,
      events: [...(old.gameId === gameId ? old.events : []), ...events],
    });
  }

  replace(
    room: string,
    gameId: string | null,
    events: readonly GameEvent[],
    _state: GameState,
  ): void {
    this.writes++;
    const old = this.rooms.get(room);
    if (old !== undefined) this.rooms.set(room, { ...old, gameId, events: [...events] });
  }
}

function setup() {
  const clock = new Clock();
  const hub = new MemoryHub();
  const make = (
    id: string,
    room: string | null,
    opts: { role?: 'player' | 'display'; storage?: MemoryStorage; forced?: string[] } = {},
  ) => {
    const storage = opts.storage ?? new MemoryStorage();
    const forced = [...(opts.forced ?? [])];
    const notices: Notice[] = [];
    const session = new RoomSession({
      room,
      self: { id, name: id, role: opts.role ?? 'player' },
      transport: (n) => hub.transport(n),
      storage,
      env: clock.env(id),
      forcedNumber: () => forced.shift() ?? null,
    });
    session.onNotice((n) => notices.push(n));
    return { session, storage, notices };
  };
  return { clock, hub, make };
}

function life(seat: number, delta: number): EventDraft {
  return { type: 'life/changed', actor: 'table', payload: { seat, delta } };
}

async function hostAndGuest() {
  const env = setup();
  const host = env.make('h', null, { forced: ['123456'] });
  await host.session.start();
  await env.clock.run(PROBE_MS + 500);
  const guest = env.make('a', '123456');
  await guest.session.start();
  await env.clock.run(1000);
  host.session.setSeatCount(2);
  guest.session.request({ op: 'claim', seat: 's2' });
  await env.clock.run(500);
  host.session.startGame();
  await env.clock.run(500);
  return { ...env, host, guest };
}

describe('RoomSession', () => {
  it('creates a room on a free number and lets a guest join and play', async () => {
    const { clock, host, guest } = await hostAndGuest();
    expect(host.session.room).toBe('123456');
    expect(host.session.phase).toBe('running');
    expect(host.session.node.isHost).toBe(true);
    expect(guest.session.node.status).toBe('connected');
    expect(guest.session.node.seat).toBe(2);
    expect(guest.session.submit([life(2, -3)])).toBe(true);
    await clock.run(250);
    expect(host.session.node.view().game.seats[1]?.life).toBe(37);
    expect(host.session.connectedDevices()).toEqual(new Set(['h', 'a']));
    expect(guest.storage.rooms.get('123456')?.events).toHaveLength(
      guest.session.node.events.length,
    );
    expect(host.storage.rooms.get('123456')?.meta.gameId).toBe(host.session.node.gameId);
  });

  it('picks another number when the first one is taken', async () => {
    const { clock, make } = setup();
    const first = make('h', null, { forced: ['111111'] });
    await first.session.start();
    await clock.run(PROBE_MS + 500);
    const second = make('x', null, { forced: ['111111', '222222'] });
    await second.session.start();
    await clock.run(PROBE_MS + 1500);
    expect(second.session.room).toBe('222222');
    expect(second.session.node.isHost).toBe(true);
    expect(first.session.node.meta?.devices.map((d) => d.id)).toEqual(['h']);
  });

  it('gives up after trying too many taken numbers', async () => {
    const { clock, make } = setup();
    const first = make('h', null, { forced: ['111111'] });
    await first.session.start();
    await clock.run(PROBE_MS + 500);
    const second = make('x', null, {
      forced: Array<string>(MAX_CREATE_ATTEMPTS + 1).fill('111111'),
    });
    await second.session.start();
    await clock.run((PROBE_MS + 500) * (MAX_CREATE_ATTEMPTS + 1));
    expect(second.session.phase).toBe('failed');
  });

  it('random room numbers have six digits', () => {
    expect(randomRoomNumber(() => 0)).toBe('000000');
    expect(randomRoomNumber(() => 0.999_999_9)).toBe('999999');
    expect(randomRoomNumber(() => 0.0421)).toBe('042100');
  });

  it('leaves the transport when offline and catches up when back online', async () => {
    const { clock, host, guest, hub } = await hostAndGuest();
    clock.online = false;
    clock.watchers[1]?.offline();
    expect(guest.session.node.reconnecting(clock.now)).toBe(true);
    host.session.submit([life(1, -5)]);
    expect(guest.session.submit([life(2, -1)])).toBe(true);
    await clock.run(1000);
    expect(guest.session.node.view().game.seats.map((s) => s.life)).toEqual([40, 39]);
    clock.online = true;
    clock.watchers[1]?.online();
    clock.watchers[1]?.online();
    await clock.run(2500);
    expect(guest.session.node.reconnecting(clock.now)).toBe(false);
    expect(host.session.node.view().game.seats.map((s) => s.life)).toEqual([35, 39]);
    expect(guest.session.node.events).toEqual(host.session.node.events);
    expect(hub.log.length).toBeGreaterThan(0);
  });

  it('catches up when the page becomes visible again', async () => {
    const { clock, hub, host, guest } = await hostAndGuest();
    const peer = hub.log.find((m) => (m.data as RoomMessage).from === 'a')?.from as string;
    hub.cut(peer);
    host.session.submit([life(1, -2)]);
    await clock.run(250);
    hub.heal(peer);
    clock.watchers[1]?.visible();
    await clock.run(250);
    expect(guest.session.node.view().game.seats[0]?.life).toBe(38);
  });

  it('hands over to a guest when the host goes away', async () => {
    const env = setup();
    const host = env.make('h', null, { forced: ['333333'] });
    await host.session.start();
    await env.clock.run(PROBE_MS + 500);
    const a = env.make('a', '333333');
    const b = env.make('b', '333333');
    await a.session.start();
    await b.session.start();
    await env.clock.run(1500);
    host.session.startGame();
    await env.clock.run(500);
    host.session.close();
    await env.clock.run(HOST_TIMEOUT_MS + 4000);
    expect(a.session.node.isHost).toBe(true);
    expect(b.session.node.hostId).toBe('a');
    expect(a.notices).toContainEqual({ kind: 'hostChanged', hostId: 'a', self: true });
  });

  it('private messages go only to their device, never as a broadcast', async () => {
    const { clock, hub, host, guest } = await hostAndGuest();
    const got: unknown[] = [];
    guest.session.onPrivate((from, channel, payload) => got.push([from, channel, payload]));
    const before = hub.log.length;
    host.session.sendPrivate('a', 'role', 'Traitor');
    host.session.sendPrivate('nobody', 'role', 'x');
    await clock.run(250);
    expect(got).toEqual([['h', 'role', 'Traitor']]);
    const privates = hub.log
      .slice(before)
      .filter((m) => (m.data as RoomMessage).kind === 'private');
    expect(privates).toHaveLength(1);
  });

  it('resumes a stored room after a reload (as host or guest); old rooms start fresh', async () => {
    const { clock, host, guest, make } = await hostAndGuest();
    host.session.submit([life(1, -4)]);
    await clock.run(500);
    host.session.close();
    guest.session.close();
    const again = make('h', '123456', { storage: host.storage });
    await again.session.start();
    expect(again.session.node.isHost).toBe(true);
    expect(again.session.node.view().game.seats[0]?.life).toBe(36);
    const back = make('a', '123456', { storage: guest.storage });
    await back.session.start();
    await clock.run(1000);
    expect(back.session.node.status).toBe('connected');
    expect(back.session.node.events).toEqual(again.session.node.events);
    // A stored room older than the resume window is not resumed.
    const stale = new MemoryStorage();
    const old = host.storage.rooms.get('123456') as StoredRoom;
    stale.rooms.set('123456', { ...old, savedAt: clock.now - RESUME_WITHIN_MS - 1 });
    const late = make('h', '123456', { storage: stale });
    await late.session.start();
    expect(late.session.node.isHost).toBe(false);
    expect(late.session.node.events).toEqual([]);
  });

  it('starting offline keeps the transport closed until online', async () => {
    const { clock, make } = setup();
    clock.online = false;
    const s = make('a', '444444');
    await s.session.start();
    expect(s.session.node.online).toBe(false);
    s.session.close();
    expect(s.session.phase).toBe('closed');
  });

  it('a kicked guest disconnects; a closed session stops while loading', async () => {
    const { clock, host, guest } = await hostAndGuest();
    host.session.kick('a');
    await clock.run(500);
    expect(guest.notices).toContainEqual({ kind: 'denied', reason: 'kicked' });
    expect(guest.session.node.status).toBe('denied');
    const env = setup();
    const s = env.make('z', '555555');
    const started = s.session.start();
    s.session.close();
    await started;
    expect(s.session.phase).toBe('closed');
  });

  it('forwards host actions to the node', async () => {
    const { clock, host, guest } = await hostAndGuest();
    expect(host.session.backToLobby()).toBe(true);
    expect(host.session.setSeatCount(3)).toBe(true);
    expect(host.session.moveSeat('s3', 0)).toBe(true);
    expect(host.session.setStartingLife(30)).toBe(true);
    expect(host.session.setLocked(true)).toBe(true);
    expect(host.session.setMode('trusted')).toBe(true);
    expect(host.session.setFirst(2)).toBe(true);
    expect(host.session.pickFirst()).toBe(1);
    await clock.run(500);
    expect(guest.session.node.meta).toMatchObject({
      locked: true,
      mode: 'trusted',
      startingLife: 30,
      first: 1,
    });
    expect(replay(host.session.node.events).phase).toBe('empty');
    let calls = 0;
    const stop = host.session.subscribe(() => calls++);
    host.session.setLocked(false);
    stop();
    host.session.setLocked(true);
    expect(calls).toBeGreaterThan(0);
  });
});
