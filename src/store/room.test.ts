import { describe, expect, it } from 'vitest';
import type { EventDraft } from '../core/game/log';
import { PROBE_MS } from '../core/room/node';
import type { RoomStorage, StoredRoom } from '../core/room/storage';
import { MemoryHub } from '../net/memory';
import { TICK_MS, type SessionEnv } from '../net/session';
import { createRoomStore } from './room';
import { createRoomGameStore } from './roomGame';

class Clock {
  now = 5_000_000;
  timers: { at: number; fn: () => void; every: number | null }[] = [];
  ids = 0;
  env(): SessionEnv {
    return {
      now: () => this.now,
      every: (ms, fn) => {
        const t = { at: this.now + ms, fn, every: ms };
        this.timers.push(t);
        return () => {
          this.timers = this.timers.filter((x) => x !== t);
        };
      },
      online: () => true,
      watch: () => () => undefined,
      random: () => 0.25,
      newId: () => `id${String(++this.ids).padStart(8, '0')}`,
    };
  }
  setTimer = (fn: () => void, ms: number) => {
    const t = { at: this.now + ms, fn, every: null };
    this.timers.push(t);
    return t;
  };
  clearTimer = (handle: unknown) => {
    this.timers = this.timers.filter((t) => t !== handle);
  };
  async run(ms: number) {
    const end = this.now + ms;
    while (this.now < end) {
      this.now += TICK_MS;
      for (const t of [...this.timers]) {
        if (t.at > this.now) continue;
        if (t.every === null) this.timers = this.timers.filter((x) => x !== t);
        else t.at += t.every;
        t.fn();
      }
      for (let i = 0; i < 20; i++) await Promise.resolve();
    }
  }
}

const storage = (): RoomStorage => {
  const rooms = new Map<string, StoredRoom>();
  return {
    load: (room) => Promise.resolve(rooms.get(room) ?? null),
    saveMeta: (room, meta, gameId, at) =>
      rooms.set(room, { meta, gameId, events: [], savedAt: at }),
    append: () => undefined,
    replace: () => undefined,
  };
};

function setup() {
  const clock = new Clock();
  const hub = new MemoryHub();
  const make = (id: string, forced: string | null = null) => {
    const room = createRoomStore({
      transport: (n) => hub.transport(n),
      storage: storage(),
      env: clock.env(),
      deviceId: () => id,
      forcedNumber: () => forced,
    });
    const game = createRoomGameStore(room, {
      now: () => clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      commitDelay: 1200,
    });
    return { room, game };
  };
  return { clock, make };
}

async function started() {
  const { clock, make } = setup();
  const host = make('host', '424242');
  const anna = make('anna');
  host.room.getState().open(null, 'player', 'Menno');
  await clock.run(PROBE_MS + 500);
  expect(host.room.getState()).toMatchObject({
    room: '424242',
    isHost: true,
    phase: 'running',
    seat: 1,
  });
  anna.room.getState().open('424242', 'player', 'Anna');
  await clock.run(1000);
  host.room.getState().setSeatCount(2);
  anna.room.getState().request({ op: 'claim', seat: 's2' });
  await clock.run(500);
  host.room.getState().startGame();
  await clock.run(500);
  return { clock, host, anna };
}

describe('room store', () => {
  it('opens a room, joins, starts and mirrors the session', async () => {
    const { host, anna } = await started();
    const a = anna.room.getState();
    expect(a).toMatchObject({
      status: 'connected',
      seat: 2,
      isHost: false,
      role: 'player',
      deviceId: 'anna',
    });
    expect(a.game.phase).toBe('playing');
    expect(a.hash).toBe(host.room.getState().hash);
    expect([...host.room.getState().connected].sort()).toEqual(['anna', 'host']);
  });

  it('host settings and notices go through the store', async () => {
    const { clock, host, anna } = await started();
    const h = host.room.getState();
    h.backToLobby();
    h.setStartingLife(20);
    h.setLocked(true);
    h.setMode('trusted');
    h.setFirst(2);
    h.pickFirst();
    h.moveSeat('s2', 0);
    h.sendPrivate('anna', 'x', 1);
    await clock.run(500);
    expect(anna.room.getState().meta).toMatchObject({
      startingLife: 20,
      locked: true,
      mode: 'trusted',
      // pickFirst (random 0.25) picks s1; it follows s1 when s2 moves in front of it.
      first: 2,
      gameId: null,
    });
    anna.room.getState().request({ op: 'claim', seat: 's1' });
    await clock.run(500);
    const notices = anna.room.getState().notices;
    expect(notices.at(-1)?.notice).toEqual({ kind: 'lobbyRejected', reason: 'seatTaken' });
    anna.room.getState().dismissNotice(notices.at(-1)?.id ?? 0);
    expect(anna.room.getState().notices).toHaveLength(notices.length - 1);
    h.kick('anna');
    await clock.run(500);
    expect(anna.room.getState().status).toBe('denied');
  });

  it('reopening the same room keeps the session; closing resets', async () => {
    const { host } = await started();
    const before = host.room.getState().hash;
    host.room.getState().open('424242', 'player', 'Menno');
    expect(host.room.getState().hash).toBe(before);
    host.room.getState().close();
    expect(host.room.getState()).toMatchObject({ phase: 'idle', room: null, meta: null });
    expect(host.room.getState().submit([])).toBeNull();
  });
});

describe('room game store (board interface)', () => {
  const life = (seat: number, delta: number): EventDraft => ({
    type: 'life/changed',
    actor: 'table',
    payload: { seat, delta },
  });

  it('batches life taps into one intent and follows the room', async () => {
    const { clock, host, anna } = await started();
    const g = anna.game.getState();
    expect(g.status).toBe('ready');
    g.adjustLife(2, -1);
    g.adjustLife(2, -1);
    g.adjustLife(9, -1);
    g.adjustLife(2, 0);
    expect(anna.game.getState().pending).toHaveLength(1);
    await clock.run(1500);
    expect(anna.game.getState().pending).toEqual([]);
    expect(host.game.getState().game.seats[1]?.life).toBe(38);
    expect(anna.game.getState().savedSeq).toBe(anna.room.getState().game.seq);
    // Flush and cancel.
    g.adjustLife(2, 3);
    g.flush(2);
    g.adjustLife(2, 1);
    g.cancelPending();
    g.adjustLife(2, 1);
    g.flush();
    await clock.run(500);
    expect(host.game.getState().game.seats[1]?.life).toBe(42);
  });

  it('apply, undo of own changes, revert, end and the no-op parts', async () => {
    const { clock, host, anna } = await started();
    const g = anna.game.getState();
    expect(g.apply([life(2, -5)])).toBe(true);
    expect(g.apply([life(1, -5)])).toBe(false);
    await clock.run(500);
    // The host's change to its own seat is newer, but Anna may only undo hers.
    host.game.getState().apply([life(1, -2)]);
    await clock.run(500);
    g.adjustLife(2, 1);
    g.undo();
    expect(anna.game.getState().pending).toEqual([]);
    g.undo();
    await clock.run(500);
    expect(host.game.getState().game.seats.map((s) => s.life)).toEqual([38, 40]);
    // The host may undo anything (its own newest change here).
    host.game.getState().undo();
    await clock.run(500);
    expect(anna.game.getState().game.seats.map((s) => s.life)).toEqual([40, 40]);
    g.revert('nope');
    const last = anna.room.getState().events.at(-1)?.id as string;
    host.game.getState().revert(last);
    await clock.run(500);
    expect(anna.game.getState().game.seats[0]?.life).toBe(38);
    await g.load();
    await g.startGame({ startingLife: 40, seats: [] });
    await g.whenSaved();
    g.setArrangement(null);
    host.game.getState().endGame(2);
    await clock.run(500);
    expect(anna.game.getState().game.result).toEqual({ reason: 'manual', winner: 2 });
    host.game.getState().endGame(null);
    g.adjustLife(2, 1);
    expect(anna.game.getState().pending).toEqual([]);
  });

  it('confirms and dismisses knockout suggestions', async () => {
    const { clock, anna } = await started();
    const g = anna.game.getState();
    g.apply([life(2, -40)]);
    await clock.run(500);
    const { openSuggestions } = await import('./game');
    const [suggestion] = openSuggestions(anna.game.getState());
    expect(suggestion?.kind).toBe('eliminate');
    if (suggestion === undefined) return;
    g.dismiss(suggestion);
    expect(openSuggestions(anna.game.getState())).toEqual([]);
    expect(g.confirm(suggestion)).toBe(true);
    await clock.run(500);
    expect(anna.room.getState().game.seats[1]?.out?.cause).toBe('life');
    expect(g.confirm(suggestion)).toBe(false);
  });
});
