/**
 * The app's room stores, wired to the real transport (Trystero over Nostr, relays from Settings),
 * IndexedDB and the browser.
 */
import { COMMIT_DELAY_MS } from '../core/input/batch';
import { getDb } from '../data/db';
import { getDeviceId, takeForcedRoomNumber } from '../data/device';
import { createRoomStorage } from '../data/rooms';
import { browserEnv } from '../net/browserEnv';
import { createTrysteroTransport } from '../net/trystero';
import { cryptoRandom, newId } from './ids';
import { createRoomStore } from './room';
import { createRoomGameStore } from './roomGame';
import { useSettings } from './settings';

export const roomStorage = createRoomStorage(getDb, () => Date.now());

export const useRoom = createRoomStore({
  transport: (room) => createTrysteroTransport(room, useSettings.getState().relays),
  storage: roomStorage,
  env: browserEnv(cryptoRandom, newId),
  deviceId: () => getDeviceId(newId),
  forcedNumber: takeForcedRoomNumber,
});

export const useRoomGame = createRoomGameStore(useRoom, {
  now: () => Date.now(),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  commitDelay: COMMIT_DELAY_MS,
});
