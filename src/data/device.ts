/**
 * Who this device is in rooms: a stable device id (also the tie-breaker in host elections) and
 * the player name it shows. Both live in localStorage.
 */
import { MAX_NAME_LENGTH } from '../core/game/types';
import { PREF_KEYS, readPref, writePref } from './prefs';

const DEVICE_ID = /^[0-9A-Za-z_-]{4,64}$/;

/** The device id, created (with `newId`) and stored on first use. */
export function getDeviceId(newId: () => string): string {
  const stored = readPref(PREF_KEYS.deviceId);
  if (stored !== null && DEVICE_ID.test(stored)) return stored;
  const id = newId();
  writePref(PREF_KEYS.deviceId, id);
  return id;
}

export function getPlayerName(): string {
  return (readPref(PREF_KEYS.playerName) ?? '').slice(0, MAX_NAME_LENGTH);
}

export function setPlayerName(name: string): void {
  const clean = name.trim().slice(0, MAX_NAME_LENGTH).trim();
  writePref(PREF_KEYS.playerName, clean === '' ? null : clean);
}

/** Test seam: the next forced room number (see PREF_KEYS.roomNumbers), consumed once. */
export function takeForcedRoomNumber(): string | null {
  const raw = readPref(PREF_KEYS.roomNumbers);
  if (raw === null) return null;
  let list: unknown;
  try {
    list = JSON.parse(raw);
  } catch {
    list = null;
  }
  if (!Array.isArray(list)) {
    writePref(PREF_KEYS.roomNumbers, null);
    return null;
  }
  const [first, ...rest] = list as unknown[];
  writePref(PREF_KEYS.roomNumbers, rest.length === 0 ? null : JSON.stringify(rest));
  return typeof first === 'string' && /^\d{6}$/.test(first) ? first : null;
}
