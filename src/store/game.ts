/**
 * The game store: holds the event log of the current game and the state derived from it by the
 * core reducer, plus the not-yet-committed life input (the delta bubbles). Every committed event
 * is written to IndexedDB straight away, in order.
 *
 * Components read derived values only (`game`, `pending`, selectors below); they change the game
 * through the actions, which turn input into events.
 */
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { appendLocal, type EventDraft } from '../core/game/log';
import { GameEventError } from '../core/game/reducer';
import { shouldSnapshot, takeSnapshot, type Snapshot } from '../core/game/replay';
import { setupDrafts, type GameSetup } from '../core/game/setup';
import { initialState, type GameState } from '../core/game/state';
import { TABLE_ACTOR, type GameEvent, type SeatId } from '../core/game/types';
import { canRevert, revertDraft, undoDraft, undoTarget } from '../core/game/undo';
import {
  COMMIT_DELAY_MS,
  addInput,
  pendingFor,
  takeAll,
  takeBatch,
  type LifeChange,
  type PendingBatches,
} from '../core/input/batch';
import type { SeatPlacement } from '../core/table/layout';
import { getDb, type MtgScoreDb } from '../data/db';
import { appendEvents, createGame, loadCurrentGame, saveArrangement } from '../data/games';
import { touchFriends } from '../data/roster';
import { newId } from './ids';

export type GameStoreStatus = 'idle' | 'loading' | 'none' | 'ready';

export type GameStoreDeps = {
  db: () => MtgScoreDb;
  now: () => number;
  newId: () => string;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  commitDelay: number;
};

export type GameStore = {
  status: GameStoreStatus;
  gameId: string | null;
  /** The full log of the current game (history, persistence). */
  events: readonly GameEvent[];
  /** State derived from `events` by the reducer. */
  game: GameState;
  /** Seat arrangement from the table editor (null = preset layout). */
  arrangement: readonly SeatPlacement[] | null;
  /** Life input waiting for a pause before it becomes one event per seat. */
  pending: PendingBatches;
  /** Seq of the newest event known to be in IndexedDB. */
  savedSeq: number;
  saveError: boolean;
  /** Writes queued or running (0 = everything is in IndexedDB). */
  writing: number;
  /** The stored log was damaged and cut at the last valid event. */
  recovered: boolean;

  load: () => Promise<void>;
  startGame: (setup: GameSetup) => Promise<void>;
  adjustLife: (seat: SeatId, delta: number) => void;
  /** Commits pending input now (one seat, or all). */
  flush: (seat?: SeatId) => void;
  cancelPending: () => void;
  /** Discards pending input if there is any, otherwise reverts the newest change. */
  undo: () => void;
  revert: (eventId: string) => void;
  endGame: (winner: SeatId | null) => void;
  setArrangement: (arrangement: readonly SeatPlacement[] | null) => void;
  /** Resolves when every write queued so far has finished. */
  whenSaved: () => Promise<void>;
};

const EMPTY: Pick<
  GameStore,
  'gameId' | 'events' | 'game' | 'arrangement' | 'pending' | 'savedSeq' | 'saveError' | 'recovered'
> = {
  gameId: null,
  events: [],
  game: initialState(),
  arrangement: null,
  pending: [],
  savedSeq: 0,
  saveError: false,
  recovered: false,
};

export function createGameStore(deps: GameStoreDeps): UseBoundStore<StoreApi<GameStore>> {
  return create<GameStore>()((set, get) => {
    const timers = new Map<SeatId, unknown>();
    let queue: Promise<void> = Promise.resolve();
    let loading: Promise<void> | null = null;

    /** Queues a write; `seq` of game `gameId` counts as saved once it finishes. */
    const persist = (write: () => Promise<void>, gameId: string, seq: number) => {
      set((s) => ({ writing: s.writing + 1 }));
      queue = queue
        .then(write)
        .then(
          () => set((s) => (s.gameId === gameId ? { savedSeq: Math.max(s.savedSeq, seq) } : {})),
          () => set((s) => (s.gameId === gameId ? { saveError: true } : {})),
        )
        .finally(() => set((s) => ({ writing: s.writing - 1 })));
    };

    const stopTimer = (seat: SeatId) => {
      if (timers.has(seat)) deps.clearTimer(timers.get(seat));
      timers.delete(seat);
    };

    const stopAllTimers = () => {
      for (const seat of [...timers.keys()]) stopTimer(seat);
    };

    /** Applies drafts as new events; false when the game no longer allows them. */
    const dispatch = (drafts: readonly EventDraft[]): boolean => {
      const { game, events, gameId } = get();
      if (gameId === null || drafts.length === 0) return false;
      let state = game;
      const added: GameEvent[] = [];
      const snapshots: Snapshot[] = [];
      try {
        for (const draft of drafts) {
          const result = appendLocal(state, draft, { id: deps.newId(), at: deps.now() });
          state = result.state;
          added.push(result.event);
          if (shouldSnapshot(result.event.seq)) snapshots.push(takeSnapshot(state));
        }
      } catch (error) {
        if (error instanceof GameEventError) return false;
        throw error;
      }
      set({ game: state, events: [...events, ...added] });
      const at = deps.now();
      persist(
        () => appendEvents(deps.db(), gameId, added, state, snapshots, at),
        gameId,
        state.seq,
      );
      return true;
    };

    const commit = (changes: readonly LifeChange[]) =>
      dispatch(
        changes.map((c) => ({ type: 'life/changed', actor: TABLE_ACTOR, payload: { ...c } })),
      );

    const flush = (seat?: SeatId) => {
      const { pending } = get();
      if (seat === undefined) {
        stopAllTimers();
        set({ pending: [] });
        commit(takeAll(pending));
        return;
      }
      stopTimer(seat);
      const { rest, change } = takeBatch(pending, seat);
      set({ pending: rest });
      if (change) commit([change]);
    };

    const cancelPending = () => {
      stopAllTimers();
      set({ pending: [] });
    };

    const load = () => {
      // 'idle' means "not loaded": tests reset the store to it.
      if (loading && get().status !== 'idle') return loading;
      set({ status: 'loading' });
      loading = Promise.resolve()
        .then(() => loadCurrentGame(deps.db()))
        .then(
          (loaded) => {
            if (get().status !== 'loading') return; // a new game was started meanwhile
            if (loaded === null) {
              set({ status: 'none' });
              return;
            }
            set({
              ...EMPTY,
              status: 'ready',
              gameId: loaded.record.id,
              events: loaded.events,
              game: loaded.state,
              arrangement: loaded.record.arrangement,
              savedSeq: loaded.state.seq,
              recovered: loaded.recovered,
            });
          },
          () => {
            if (get().status === 'loading') set({ status: 'none', saveError: true });
          },
        );
      return loading;
    };

    return {
      status: 'idle',
      writing: 0,
      ...EMPTY,

      load,

      startGame: async (setup) => {
        if (get().status === 'idle' || get().status === 'loading') await load();
        flush();
        if (get().game.phase === 'playing') {
          dispatch([{ type: 'game/ended', actor: TABLE_ACTOR, payload: { reason: 'abandoned' } }]);
        }
        let state = initialState();
        const events: GameEvent[] = [];
        for (const draft of setupDrafts(setup)) {
          const result = appendLocal(state, draft, { id: deps.newId(), at: deps.now() });
          state = result.state;
          events.push(result.event);
        }
        cancelPending();
        set({ ...EMPTY, status: 'ready', gameId: state.gameId, events, game: state });
        const at = deps.now();
        const rosterIds = setup.seats.flatMap((s) =>
          s.rosterId === undefined ? [] : [s.rosterId],
        );
        const created = state;
        persist(
          async () => {
            await createGame(deps.db(), events, created, at);
            await touchFriends(deps.db(), rosterIds, at);
          },
          created.gameId as string,
          state.seq,
        );
        await queue;
      },

      adjustLife: (seat, delta) => {
        const { game, pending } = get();
        if (game.phase !== 'playing' || !game.seats.some((s) => s.id === seat) || delta === 0) {
          return;
        }
        set({ pending: addInput(pending, seat, delta, deps.now()) });
        stopTimer(seat);
        timers.set(
          seat,
          deps.setTimer(() => {
            timers.delete(seat);
            flush(seat);
          }, deps.commitDelay),
        );
      },

      flush,
      cancelPending,

      undo: () => {
        if (get().pending.length > 0) {
          cancelPending();
          return;
        }
        const draft = undoDraft(get().game, TABLE_ACTOR);
        if (draft) dispatch([draft]);
      },

      revert: (eventId) => {
        flush();
        if (canRevert(get().game, eventId)) dispatch([revertDraft(eventId, TABLE_ACTOR)]);
      },

      endGame: (winner) => {
        flush();
        dispatch([
          {
            type: 'game/ended',
            actor: TABLE_ACTOR,
            payload: winner === null ? { reason: 'manual' } : { reason: 'manual', winner },
          },
        ]);
      },

      setArrangement: (arrangement) => {
        const { gameId, game } = get();
        if (gameId === null) return;
        set({ arrangement });
        persist(() => saveArrangement(deps.db(), gameId, arrangement), gameId, game.seq);
      },

      whenSaved: () => queue,
    };
  });
}

// ---- Selectors (derived values for components) ----

/** Life shown on a seat: committed life plus the pending input. */
export function displayedLife(store: Pick<GameStore, 'game' | 'pending'>, seat: SeatId): number {
  const committed = store.game.seats.find((s) => s.id === seat)?.life ?? 0;
  return committed + (pendingFor(store.pending, seat)?.delta ?? 0);
}

export function pendingDelta(store: Pick<GameStore, 'pending'>, seat: SeatId): number | null {
  return pendingFor(store.pending, seat)?.delta ?? null;
}

export function canUndo(store: Pick<GameStore, 'game' | 'pending'>): boolean {
  return store.pending.length > 0 || undoTarget(store.game) !== null;
}

export const useGame = createGameStore({
  db: getDb,
  now: () => Date.now(),
  newId,
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  commitDelay: COMMIT_DELAY_MS,
});
