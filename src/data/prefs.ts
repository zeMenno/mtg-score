/**
 * Small device preferences kept in localStorage (games, roster and stats go to IndexedDB).
 * Keys are a public contract: e2e tests seed them with `addInitScript` before the app loads.
 */
export const PREF_KEYS = {
  /** 'auto' | 'en' | 'nl' */
  language: 'mtgscore.lang',
  /** 'dark' | 'oled' */
  theme: 'mtgscore.theme',
  /** JSON array of ws:// or wss:// relay URLs; absent = default relays (see src/net/relays.ts). */
  relays: 'mtgscore.relays',
  /** '1' once the iOS "Add to Home Screen" hint was dismissed. */
  iosHintDismissed: 'mtgscore.iosHintDismissed',
  /** '1' = knockout and game-end suggestions confirm themselves after the 3-second countdown. */
  autoConfirm: 'mtgscore.autoConfirm',
  /** '1' = Calm mode: no shake, particles or pulsing (danger shown by colour, icon and text). */
  calm: 'mtgscore.calm',
  /** '1' = sound effects on (off by default). */
  sound: 'mtgscore.sound',
  /** '0' = vibration off (on by default where the device supports it). */
  vibration: 'mtgscore.vibration',
  /** JSON danger thresholds (see src/core/rules/danger.ts); absent = defaults. */
  danger: 'mtgscore.danger',
  /** This device's stable id in rooms (generated once; e2e tests may seed it). */
  deviceId: 'mtgscore.deviceId',
  /** The player name this device uses in rooms. */
  playerName: 'mtgscore.playerName',
  /**
   * Test seam: a JSON array of room numbers to use (in order) before random ones, so e2e tests
   * can force a room-number collision. Never written by the app except to consume entries.
   */
  roomNumbers: 'mtgscore.roomNumbers',
} as const;

export type PrefKey = (typeof PREF_KEYS)[keyof typeof PREF_KEYS];

function storage(): Storage | null {
  try {
    return globalThis.localStorage;
  } catch {
    // Some browsers throw on access when storage is disabled.
    return null;
  }
}

/** Reads a preference; returns null when missing or when storage is unavailable. */
export function readPref(key: PrefKey): string | null {
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** Writes (or with `null`, removes) a preference. Returns false when storage refused it. */
export function writePref(key: PrefKey, value: string | null): boolean {
  const store = storage();
  if (!store) return false;
  try {
    if (value === null) store.removeItem(key);
    else store.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
