import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { useShallow } from 'zustand/react/shallow';
import type { Scheduled } from '../../core/anim/schedule';
import type { SeatId } from '../../core/game/types';
import type { AnimState } from './animStore';

export type AnimContextValue = {
  store: StoreApi<AnimState>;
  /** The seat this device plays in a room (phone), or null (shared tablet, TV). */
  ownSeat: SeatId | null;
};

const IDLE: AnimContextValue = {
  store: createStore<AnimState>()(() => ({ running: [], played: {}, out: [] })),
  ownSeat: null,
};

export const AnimContext = createContext<AnimContextValue>(IDLE);

export function useAnimContext(): AnimContextValue {
  return useContext(AnimContext);
}

/** Running animations that pass `filter` (shallow-compared, so unrelated ones don't re-render). */
export function useRunning(filter: (a: Scheduled) => boolean): Scheduled[] {
  const { store } = useAnimContext();
  return useStore(
    store,
    useShallow((s: AnimState) => s.running.filter(filter)),
  );
}

/** Whether a running animation concerns `seat` (its own moments, or it knocked someone out). */
export function concernsSeat(a: Scheduled, seat: SeatId): boolean {
  switch (a.kind) {
    case 'life':
    case 'commander':
    case 'revive':
      return a.seat === seat;
    case 'defeat':
      return a.seat === seat || a.by === seat;
    default:
      return false;
  }
}
