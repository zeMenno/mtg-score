import { describe, expect, it, vi } from 'vitest';
import { PREF_KEYS, readPref, writePref } from './prefs';

describe('prefs', () => {
  it('uses the documented localStorage keys', () => {
    expect(PREF_KEYS).toEqual({
      language: 'mtgscore.lang',
      theme: 'mtgscore.theme',
      relays: 'mtgscore.relays',
      iosHintDismissed: 'mtgscore.iosHintDismissed',
      autoConfirm: 'mtgscore.autoConfirm',
      calm: 'mtgscore.calm',
      sound: 'mtgscore.sound',
      vibration: 'mtgscore.vibration',
      danger: 'mtgscore.danger',
      deviceId: 'mtgscore.deviceId',
      playerName: 'mtgscore.playerName',
      roomNumbers: 'mtgscore.roomNumbers',
    });
  });

  it('writes, reads and removes values', () => {
    expect(readPref(PREF_KEYS.theme)).toBeNull();
    expect(writePref(PREF_KEYS.theme, 'oled')).toBe(true);
    expect(localStorage.getItem('mtgscore.theme')).toBe('oled');
    expect(readPref(PREF_KEYS.theme)).toBe('oled');
    expect(writePref(PREF_KEYS.theme, null)).toBe(true);
    expect(readPref(PREF_KEYS.theme)).toBeNull();
  });

  it('survives storage that throws on use (quota, privacy mode)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(readPref(PREF_KEYS.language)).toBeNull();
    expect(writePref(PREF_KEYS.language, 'nl')).toBe(false);
  });

  it('survives storage that throws on access', () => {
    vi.spyOn(globalThis, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(readPref(PREF_KEYS.language)).toBeNull();
    expect(writePref(PREF_KEYS.language, 'nl')).toBe(false);
  });

  it('handles a missing localStorage', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(readPref(PREF_KEYS.language)).toBeNull();
    expect(writePref(PREF_KEYS.language, 'nl')).toBe(false);
  });
});
