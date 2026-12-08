/**
 * The room's game behind the same interface as the device's own game store, so the board
 * components (seat panel, history, prompts) work in rooms too. Changes become intents for the
 * host (src/store/room.ts); life taps are batched here first, like on the shared tablet.
 */
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import type { EventDraft } from '../core/game/log';
import { canRevert, entriesNewestFirst, revertDraft } from '../core/game/undo';
import { TABLE_ACTOR, type SeatId } from '../core/game/types';
import { involvedSeats } from '../core/room/permissions';
import { addInput, takeAll, takeBatch, type LifeChange } from '../core/input/batch';
import {
  confirmDraft,
  dismiss as dismissSuggestion,
  pendingSuggestions,
  pruneDismissals,
} from '../core/rules/knockout';
import type { GameStore } from './game';
import type { RoomState } from './room';

export type RoomGameDeps = {
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  commitDelay: number;
};

const NOOP_ASYNC = () => Promise.resolve();

export function createRoomGameStore(
  room: UseBoundStore<StoreApi<RoomState>>,
  deps: RoomGameDeps,
): UseBoundStore<StoreApi<GameStore>> {
  const store = create<GameStore>()((set, get) => {
    const timers = new Map<SeatId, unknown>();

    const stopTimer = (seat: SeatId) => {
      if (timers.has(seat)) deps.clearTimer(timers.get(seat));
      timers.delete(seat);
    };

    const commit = (changes: readonly LifeChange[]) => {
      if (changes.length === 0) return true;
      const drafts: EventDraft[] = changes.map((c) => ({
        type: 'life/changed',
        actor: TABLE_ACTOR,
        payload: { ...c },
      }));
      return room.getState().submit(drafts) !== null;
    };

    const flush = (seat?: SeatId) => {
      const { pending } = get();
      if (seat === undefined) {
        for (const s of [...timers.keys()]) stopTimer(s);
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
      for (const s of [...timers.keys()]) stopTimer(s);
      set({ pending: [] });
    };

    const submit = (drafts: readonly EventDraft[]) => room.getState().submit(drafts) !== null;

    return {
      status: 'ready',
      gameId: null,
      events: [],
      quietSeq: 0,
      game: room.getState().game,
      arrangement: null,
      pending: [],
      savedSeq: 0,
      saveError: false,
      writing: 0,
      recovered: false,
      dismissed: {},

      load: NOOP_ASYNC,
      startGame: NOOP_ASYNC,
      whenSaved: NOOP_ASYNC,
      setArrangement: () => undefined,

      adjustLife: (seat, delta) => {
        const { game, pending } = get();
        if (game.phase !== 'playing' || delta === 0) return;
        if (!game.seats.some((s) => s.id === seat)) return;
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

      apply: (drafts) => {
        flush();
        return submit(drafts);
      },

      confirm: (suggestion) => {
        flush();
        const current = pendingSuggestions(get().game, {}).find(
          (s) => s.key === suggestion.key && s.signature === suggestion.signature,
        );
        return current !== undefined && submit([confirmDraft(current, TABLE_ACTOR)]);
      },

      dismiss: (suggestion) =>
        set((s) => ({ dismissed: dismissSuggestion(s.dismissed, suggestion) })),

      undo: () => {
        if (get().pending.length > 0) {
          cancelPending();
          return;
        }
        // Undo the newest change this device may undo (its own seat's, or anything as host).
        const { game, seat, isHost } = room.getState();
        const target = entriesNewestFirst(game).find((e) => {
          if (e.blockers !== 0 || e.event.type === 'event/reverted') return false;
          if (!canRevert(game, e.event.id)) return false;
          return isHost || (seat !== null && involvedSeats(e.event).includes(seat));
        });
        if (target !== undefined) submit([revertDraft(target.event.id, TABLE_ACTOR)]);
      },

      revert: (eventId) => {
        flush();
        const { game } = room.getState();
        if (game.entries[eventId] === undefined || !canRevert(game, eventId)) return;
        submit([revertDraft(eventId, TABLE_ACTOR)]);
      },

      endGame: (winner) => {
        flush();
        submit([
          {
            type: 'game/ended',
            actor: TABLE_ACTOR,
            payload: winner === null ? { reason: 'manual' } : { reason: 'manual', winner },
          },
        ]);
      },
    };
  });

  // Follow the room: its game, log and seq.
  const follow = (state: RoomState) =>
    store.setState((s) => ({
      game: state.game,
      events: state.events,
      quietSeq: state.quietSeq,
      gameId: state.game.gameId,
      savedSeq: state.game.seq,
      dismissed: pruneDismissals(state.game, s.dismissed),
    }));
  follow(room.getState());
  room.subscribe(follow);
  return store;
}
