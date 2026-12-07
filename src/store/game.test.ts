import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { replay } from '../core/game/replay';
import type { SeatSetup } from '../core/game/setup';
import { commanderDamageDraft, counterDraft, eliminateDraft } from '../core/game/drafts';
import { lifeDraft, setupFor } from '../core/game/testkit';
import { TABLE_ACTOR, type GameEvent } from '../core/game/types';
import type { Suggestion } from '../core/rules/knockout';
import { presetLayout } from '../core/table/layout';
import { MtgScoreDb, type EventRow } from '../data/db';
import { loadGame } from '../data/games';
import { addFriend } from '../data/roster';
import {
  canUndo,
  createGameStore,
  displayedLife,
  openSuggestions,
  pendingDelta,
  type GameStoreDeps,
} from './game';

/** Manual timers: tests decide when the commit delay has passed. */
function manualTimers() {
  let nextHandle = 1;
  const timers = new Map<number, { fn: () => void; ms: number }>();
  return {
    setTimer: (fn: () => void, ms: number) => {
      const handle = nextHandle++;
      timers.set(handle, { fn, ms });
      return handle;
    },
    clearTimer: (handle: unknown) => {
      timers.delete(handle as number);
    },
    runAll: () => {
      const due = [...timers.values()];
      timers.clear();
      due.forEach((t) => t.fn());
    },
    count: () => timers.size,
    delays: () => [...timers.values()].map((t) => t.ms),
  };
}

let db: MtgScoreDb;
let n = 0;
const clock = 1_000_000;
let timers: ReturnType<typeof manualTimers>;

function makeStore(overrides: Partial<GameStoreDeps> = {}) {
  let id = 0;
  return createGameStore({
    db: () => db,
    now: () => clock,
    newId: () => `id-${String(++id).padStart(5, '0')}-${n}`,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    commitDelay: 1200,
    ...overrides,
  });
}

beforeEach(async () => {
  n++;
  timers = manualTimers();
  db = new MtgScoreDb(`store-test-${n}`);
  await db.open();
});

afterEach(async () => {
  db.close();
  await Dexie.delete(db.name);
});

async function started(seats = 4, life = 40) {
  const store = makeStore();
  await store.getState().startGame(setupFor(seats, life));
  return store;
}

const lifeEvents = (store: ReturnType<typeof makeStore>) =>
  store.getState().events.filter((e) => e.type === 'life/changed');

describe('loading', () => {
  it('reports no game on a fresh device, once', async () => {
    const store = makeStore();
    expect(store.getState().status).toBe('idle');
    const a = store.getState().load();
    expect(store.getState().status).toBe('loading');
    expect(store.getState().load()).toBe(a);
    await a;
    expect(store.getState().status).toBe('none');
  });

  it('resumes the current game after a restart with identical state', async () => {
    const store = await started(4, 40);
    store.getState().adjustLife(2, -7);
    timers.runAll();
    store.getState().setArrangement(presetLayout(4, 800, 600).seats);
    await store.getState().whenSaved();

    const again = makeStore();
    await again.getState().load();
    const a = store.getState();
    const b = again.getState();
    expect(b.status).toBe('ready');
    expect(b.events).toEqual(a.events);
    expect(b.game).toEqual(a.game);
    expect(b.arrangement).toEqual(a.arrangement);
    expect(b.savedSeq).toBe(a.game.seq);
    expect(b.recovered).toBe(false);
  });

  it('a load that fails leaves the app usable', async () => {
    const store = makeStore({
      db: () => {
        throw new Error('no IndexedDB');
      },
    });
    await store.getState().load();
    expect(store.getState()).toMatchObject({ status: 'none', saveError: true });
  });

  it('starting a game while loading wins over the load result', async () => {
    const first = await started(2);
    await first.getState().whenSaved();
    const store = makeStore();
    const loading = store.getState().load();
    await store.getState().startGame(setupFor(3));
    await loading;
    expect(store.getState().game.seats).toHaveLength(3);
  });
});

describe('starting a game', () => {
  it('creates the opening events and stores them', async () => {
    const store = await started(3, 30);
    const s = store.getState();
    expect(s.status).toBe('ready');
    expect(s.game).toMatchObject({ phase: 'playing', startingLife: 30 });
    expect(s.events.map((e) => e.type)).toEqual([
      'game/created',
      'seat/configured',
      'seat/configured',
      'seat/configured',
      'game/started',
    ]);
    expect(s.savedSeq).toBe(5);
    const stored = await loadGame(db, s.gameId as string);
    expect(stored?.state).toEqual(s.game);
  });

  it('abandons the game in progress', async () => {
    const store = await started(2);
    const oldId = store.getState().gameId as string;
    store.getState().adjustLife(1, -3);
    await store.getState().startGame(setupFor(4));
    const old = await loadGame(db, oldId);
    expect(old?.state.phase).toBe('ended');
    expect(old?.state.result).toEqual({ reason: 'abandoned', winner: null });
    // The pending input was committed to the old game first.
    expect(old?.state.seats[0]?.life).toBe(37);
    expect(store.getState().game.seats).toHaveLength(4);
    expect(store.getState().pending).toEqual([]);
    // The old game's (higher) seq must not count as saved for the new game.
    await store.getState().whenSaved();
    expect(store.getState().savedSeq).toBe(store.getState().game.seq);
  });

  it('does not touch a finished game', async () => {
    const store = await started(2);
    store.getState().endGame(1);
    const oldId = store.getState().gameId as string;
    await store.getState().startGame(setupFor(2));
    expect((await loadGame(db, oldId))?.state.result).toEqual({ reason: 'manual', winner: 1 });
  });

  it('marks roster friends as played', async () => {
    await addFriend(db, 'f1', { name: 'Anna', color: null }, 1);
    const store = makeStore();
    const setup = setupFor(2);
    const [first, second] = setup.seats as [SeatSetup, SeatSetup];
    await store.getState().startGame({ ...setup, seats: [{ ...first, rosterId: 'f1' }, second] });
    expect((await db.roster.get('f1'))?.lastPlayedAt).toBe(clock);
    expect(store.getState().game.seats[0]?.rosterId).toBe('f1');
  });
});

describe('life input', () => {
  it('batches rapid input into one event after the pause', async () => {
    const store = await started(4, 40);
    const { adjustLife } = store.getState();
    adjustLife(1, -1);
    adjustLife(1, -1);
    adjustLife(1, -10);
    expect(pendingDelta(store.getState(), 1)).toBe(-12);
    expect(displayedLife(store.getState(), 1)).toBe(28);
    expect(store.getState().game.seats[0]?.life).toBe(40);
    expect(timers.count()).toBe(1);
    expect(timers.delays()).toEqual([1200]);
    expect(lifeEvents(store)).toHaveLength(0);

    timers.runAll();
    expect(lifeEvents(store).map((e) => e.payload)).toEqual([{ seat: 1, delta: -12 }]);
    expect(store.getState().pending).toEqual([]);
    expect(displayedLife(store.getState(), 1)).toBe(28);
    await store.getState().whenSaved();
    expect(store.getState().savedSeq).toBe(store.getState().game.seq);
  });

  it('keeps a separate batch per seat', async () => {
    const store = await started(4);
    store.getState().adjustLife(1, -1);
    store.getState().adjustLife(3, 2);
    expect(timers.count()).toBe(2);
    timers.runAll();
    expect(lifeEvents(store).map((e) => e.payload)).toEqual([
      { seat: 1, delta: -1 },
      { seat: 3, delta: 2 },
    ]);
  });

  it('input that nets to zero commits nothing', async () => {
    const store = await started(2);
    store.getState().adjustLife(1, 1);
    store.getState().adjustLife(1, -1);
    expect(pendingDelta(store.getState(), 1)).toBe(0);
    timers.runAll();
    expect(lifeEvents(store)).toHaveLength(0);
    expect(pendingDelta(store.getState(), 1)).toBeNull();
  });

  it('flush commits now: one seat or all', async () => {
    const store = await started(3);
    store.getState().adjustLife(1, -2);
    store.getState().adjustLife(2, -3);
    store.getState().flush(2);
    expect(lifeEvents(store).map((e) => e.payload)).toEqual([{ seat: 2, delta: -3 }]);
    expect(timers.count()).toBe(1);
    store.getState().flush();
    expect(lifeEvents(store).map((e) => e.payload)).toEqual([
      { seat: 2, delta: -3 },
      { seat: 1, delta: -2 },
    ]);
    expect(timers.count()).toBe(0);
    store.getState().flush(3);
    expect(lifeEvents(store)).toHaveLength(2);
  });

  it('ignores input for unknown seats, zero, and outside a running game', async () => {
    const store = makeStore();
    store.getState().adjustLife(1, -1);
    expect(store.getState().pending).toEqual([]);
    await store.getState().startGame(setupFor(2));
    store.getState().adjustLife(5, -1);
    store.getState().adjustLife(1, 0);
    expect(store.getState().pending).toEqual([]);
    store.getState().endGame(null);
    store.getState().adjustLife(1, -1);
    expect(store.getState().pending).toEqual([]);
  });

  it('writes a snapshot every 50 events', async () => {
    const store = await started(2);
    for (let i = 0; i < 100; i++) {
      store.getState().adjustLife((i % 2) + 1, -1);
      store.getState().flush();
    }
    await store.getState().whenSaved();
    const keys = await db.snapshots.toCollection().primaryKeys();
    expect(keys.map((k) => k[1]).sort((a, b) => a - b)).toEqual([50, 100]);
    expect(replay([...store.getState().events])).toEqual(store.getState().game);
  });
});

describe('undo, revert and end', () => {
  it('undo first discards pending input, then reverts committed changes', async () => {
    const store = await started(2);
    expect(canUndo(store.getState())).toBe(false);
    store.getState().adjustLife(1, -5);
    timers.runAll();
    store.getState().adjustLife(1, -2);
    expect(canUndo(store.getState())).toBe(true);
    store.getState().undo();
    expect(store.getState().pending).toEqual([]);
    expect(timers.count()).toBe(0);
    expect(displayedLife(store.getState(), 1)).toBe(35);
    store.getState().undo();
    expect(displayedLife(store.getState(), 1)).toBe(40);
    expect(canUndo(store.getState())).toBe(false);
    store.getState().undo();
    expect(store.getState().events.at(-1)?.type).toBe('event/reverted');
    expect(store.getState().events.filter((e) => e.type === 'event/reverted')).toHaveLength(1);
  });

  it('revert commits pending input first, then reverts the chosen event', async () => {
    const store = await started(2);
    store.getState().adjustLife(1, -5);
    timers.runAll();
    const first = store.getState().events.at(-1)?.id as string;
    store.getState().adjustLife(2, -1);
    store.getState().revert(first);
    const s = store.getState();
    expect(s.game.seats.map((x) => x.life)).toEqual([40, 39]);
    expect(s.events.at(-1)).toMatchObject({ type: 'event/reverted', payload: { eventId: first } });
    // Reverting again is refused quietly.
    const count = s.events.length;
    store.getState().revert(first);
    expect(store.getState().events).toHaveLength(count);
  });

  it('end game with or without a winner, and undo reopens it', async () => {
    const store = await started(3);
    store.getState().adjustLife(2, -1);
    store.getState().endGame(2);
    expect(store.getState().game).toMatchObject({
      phase: 'ended',
      result: { reason: 'manual', winner: 2 },
    });
    expect(store.getState().game.seats[1]?.life).toBe(39);
    store.getState().undo();
    expect(store.getState().game.phase).toBe('playing');
    store.getState().endGame(null);
    expect(store.getState().game.result).toEqual({ reason: 'manual', winner: null });
    // A second end while ended is refused.
    const count = store.getState().events.length;
    store.getState().endGame(1);
    expect(store.getState().events).toHaveLength(count);
  });

  it('actions without a game do nothing', () => {
    const store = makeStore();
    store.getState().undo();
    store.getState().endGame(null);
    store.getState().setArrangement(null);
    expect(store.getState().events).toEqual([]);
    expect(store.getState().arrangement).toBeNull();
  });

  it('unexpected errors are not swallowed', async () => {
    let fail = false;
    let id = 0;
    const store = makeStore({
      newId: () => {
        if (fail) throw new Error('boom');
        return `ok-${++id}`;
      },
    });
    await store.getState().startGame(setupFor(2));
    fail = true;
    expect(() => store.getState().endGame(null)).toThrow('boom');
  });
});

describe('persistence', () => {
  it('saves the seat arrangement', async () => {
    const store = await started(2);
    const arrangement = presetLayout(2, 500, 900).seats.map((s) => ({ ...s, rotation: 45 }));
    store.getState().setArrangement(arrangement);
    expect(store.getState().arrangement).toEqual(arrangement);
    expect(store.getState().writing).toBe(1);
    await store.getState().whenSaved();
    expect(store.getState().writing).toBe(0);
    expect((await loadGame(db, store.getState().gameId as string))?.record.arrangement).toEqual(
      arrangement,
    );
    store.getState().setArrangement(null);
    await store.getState().whenSaved();
    expect((await loadGame(db, store.getState().gameId as string))?.record.arrangement).toBeNull();
  });

  it('flags a failed write', async () => {
    const store = await started(2);
    db.close();
    store.getState().adjustLife(1, -1);
    store.getState().flush();
    await store.getState().whenSaved();
    expect(store.getState().saveError).toBe(true);
    expect(store.getState().savedSeq).toBeLessThan(store.getState().game.seq);
  });

  it('marks a recovered (cut) log', async () => {
    const store = await started(2);
    store.getState().adjustLife(1, -1);
    store.getState().flush();
    await store.getState().whenSaved();
    const last = store.getState().events.at(-1);
    await db.events.put({
      ...(last as GameEvent),
      gameId: store.getState().gameId as string,
      payload: { seat: 42, delta: 1 },
    } as EventRow);
    const again = makeStore();
    await again.getState().load();
    expect(again.getState().recovered).toBe(true);
    expect(again.getState().events).toHaveLength(store.getState().events.length - 1);
  });
});

describe('commander rules (P2)', () => {
  const T = TABLE_ACTOR;

  it('apply commits pending life first, then the drafts all or nothing', async () => {
    const store = await started(3);
    store.getState().adjustLife(1, -2);
    expect(store.getState().apply([commanderDamageDraft(1, 2, 0, 5, T)])).toBe(true);
    expect(store.getState().pending).toEqual([]);
    expect(
      store
        .getState()
        .events.slice(-2)
        .map((e) => e.type),
    ).toEqual(['life/changed', 'cmdr/damage']);
    expect(store.getState().game.seats[0]?.life).toBe(33);
    const seq = store.getState().game.seq;
    // A batch with one bad draft applies nothing.
    expect(
      store.getState().apply([counterDraft(1, 'poison', 1, T), counterDraft(1, 'poison', -5, T)]),
    ).toBe(false);
    expect(store.getState().game.seq).toBe(seq);
    await store.getState().whenSaved();
    const loaded = await loadGame(db, store.getState().gameId as string);
    expect(loaded?.state).toEqual(store.getState().game);
  });

  it('confirm turns a suggestion into a knockout, then the game end', async () => {
    const store = await started(2);
    store.getState().apply([commanderDamageDraft(1, 2, 0, 21, T)]);
    const [ko] = openSuggestions(store.getState());
    expect(ko).toMatchObject({ kind: 'eliminate', seat: 1, cause: 'commander', by: 2 });
    expect(store.getState().confirm(ko as Suggestion)).toBe(true);
    expect(store.getState().game.seats[0]?.out).toMatchObject({ cause: 'commander', by: 2 });
    const [end] = openSuggestions(store.getState());
    expect(end).toMatchObject({ kind: 'end', winner: 2 });
    expect(store.getState().confirm(end as Suggestion)).toBe(true);
    expect(store.getState().game.result).toEqual({ reason: 'lastStanding', winner: 2 });
  });

  it('confirm refuses a suggestion that no longer holds', async () => {
    const store = await started(2);
    store.getState().apply([counterDraft(1, 'poison', 10, T)]);
    const [ko] = openSuggestions(store.getState());
    store.getState().apply([counterDraft(1, 'poison', -1, T)]);
    expect(store.getState().confirm(ko as Suggestion)).toBe(false);
    expect(store.getState().game.seats[0]?.out).toBeNull();
  });

  it('"Not yet" lasts until the condition changes, and survives a restart', async () => {
    const store = await started(2);
    store.getState().apply([lifeDraft(1, -40)]);
    const [ko] = openSuggestions(store.getState());
    store.getState().dismiss(ko as Suggestion);
    expect(openSuggestions(store.getState())).toEqual([]);
    await store.getState().whenSaved();
    const again = makeStore();
    await again.getState().load();
    expect(again.getState().dismissed).toEqual({ 'ko:1': 'life=0' });
    expect(openSuggestions(again.getState())).toEqual([]);
    again.getState().apply([lifeDraft(1, -1)]);
    expect(again.getState().dismissed).toEqual({});
    expect(openSuggestions(again.getState())).toHaveLength(1);
    await again.getState().whenSaved();
    expect((await db.games.get(again.getState().gameId as string))?.dismissed).toEqual({});
  });

  it('undoing a knockout revives without asking again; redo knocks out again', async () => {
    const store = await started(3);
    store.getState().apply([lifeDraft(2, -40)]);
    store.getState().confirm(openSuggestions(store.getState())[0] as Suggestion);
    expect(store.getState().game.seats[1]?.out).not.toBeNull();
    store.getState().undo();
    expect(store.getState().game.seats[1]?.out).toBeNull();
    expect(openSuggestions(store.getState())).toEqual([]);
    expect(store.getState().dismissed).toEqual({ 'ko:2': 'life=0' });
    // Undoing a plain life change does not dismiss anything.
    store.getState().apply([lifeDraft(3, -40)]);
    const lifeId = store.getState().events.at(-1)?.id as string;
    store.getState().revert(lifeId);
    store.getState().apply([lifeDraft(3, -40)]);
    expect(openSuggestions(store.getState()).map((s) => s.key)).toEqual(['ko:3']);
  });

  it('undoing a last-standing game end does not end it again right away', async () => {
    const store = await started(2);
    store.getState().apply([eliminateDraft(1, 'concede', null, T)]);
    store.getState().confirm(openSuggestions(store.getState())[0] as Suggestion);
    expect(store.getState().game.phase).toBe('ended');
    store.getState().undo();
    expect(store.getState().game.phase).toBe('playing');
    expect(openSuggestions(store.getState())).toEqual([]);
  });

  it('dismiss without a game does nothing', () => {
    const store = makeStore();
    store.getState().dismiss({ kind: 'end', key: 'end', signature: '', winner: null });
    expect(store.getState().dismissed).toEqual({});
    expect(store.getState().apply([lifeDraft(1, 1)])).toBe(false);
  });
});
