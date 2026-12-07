/**
 * The saved friends roster, loaded from IndexedDB and kept in sync after every change.
 */
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { getDb, type MtgScoreDb, type RosterRow } from '../data/db';
import {
  addFriend,
  listFriends,
  removeFriend,
  updateFriend,
  type FriendInput,
  type RosterError,
} from '../data/roster';
import { newId } from './ids';

export type RosterStore = {
  status: 'idle' | 'loading' | 'ready' | 'error';
  friends: readonly RosterRow[];
  load: () => Promise<void>;
  add: (input: FriendInput) => Promise<RosterError | RosterRow>;
  update: (id: string, input: FriendInput) => Promise<RosterError | null>;
  remove: (id: string) => Promise<void>;
};

export type RosterStoreDeps = { db: () => MtgScoreDb; now: () => number; newId: () => string };

export function createRosterStore(deps: RosterStoreDeps): UseBoundStore<StoreApi<RosterStore>> {
  return create<RosterStore>()((set, get) => {
    const refresh = async () => {
      set({ friends: await listFriends(deps.db()), status: 'ready' });
    };
    return {
      status: 'idle',
      friends: [],
      load: async () => {
        if (get().status === 'loading') return;
        set({ status: 'loading' });
        try {
          await refresh();
        } catch {
          set({ status: 'error' });
        }
      },
      add: async (input) => {
        const result = await addFriend(deps.db(), deps.newId(), input, deps.now());
        if (typeof result !== 'string') await refresh();
        return result;
      },
      update: async (id, input) => {
        const error = await updateFriend(deps.db(), id, input, deps.now());
        if (error === null) await refresh();
        return error;
      },
      remove: async (id) => {
        await removeFriend(deps.db(), id);
        await refresh();
      },
    };
  });
}

export const useRoster = createRosterStore({ db: getDb, now: () => Date.now(), newId });
