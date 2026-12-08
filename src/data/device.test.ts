import { afterEach, describe, expect, it } from 'vitest';
import { getDeviceId, getPlayerName, setPlayerName, takeForcedRoomNumber } from './device';
import { PREF_KEYS } from './prefs';

afterEach(() => localStorage.clear());

describe('device identity', () => {
  it('creates a device id once and keeps it; a bad stored id is replaced', () => {
    expect(getDeviceId(() => 'DEVICE01')).toBe('DEVICE01');
    expect(getDeviceId(() => 'OTHER001')).toBe('DEVICE01');
    localStorage.setItem(PREF_KEYS.deviceId, 'bad id!');
    expect(getDeviceId(() => 'NEW00001')).toBe('NEW00001');
  });

  it('remembers the player name (trimmed, max 24)', () => {
    expect(getPlayerName()).toBe('');
    setPlayerName('  Menno  ');
    expect(getPlayerName()).toBe('Menno');
    setPlayerName('x'.repeat(30));
    expect(getPlayerName()).toHaveLength(24);
    setPlayerName('   ');
    expect(localStorage.getItem(PREF_KEYS.playerName)).toBeNull();
  });

  it('hands out forced room numbers once, in order (test seam)', () => {
    expect(takeForcedRoomNumber()).toBeNull();
    localStorage.setItem(PREF_KEYS.roomNumbers, JSON.stringify(['111111', 'nope', '222222']));
    expect(takeForcedRoomNumber()).toBe('111111');
    expect(takeForcedRoomNumber()).toBeNull();
    expect(takeForcedRoomNumber()).toBe('222222');
    expect(localStorage.getItem(PREF_KEYS.roomNumbers)).toBeNull();
    localStorage.setItem(PREF_KEYS.roomNumbers, '{broken');
    expect(takeForcedRoomNumber()).toBeNull();
    expect(localStorage.getItem(PREF_KEYS.roomNumbers)).toBeNull();
  });
});
