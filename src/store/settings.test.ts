import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_THRESHOLDS } from '../core/rules/danger';
import { isTheme, loadSettings, useSettings } from './settings';

describe('loadSettings', () => {
  it('defaults to auto language, dark theme and default relays', () => {
    expect(loadSettings()).toEqual({
      language: 'auto',
      theme: 'dark',
      relays: [],
      autoConfirm: false,
      calm: false,
      sound: false,
      vibration: true,
      danger: DEFAULT_THRESHOLDS,
    });
  });

  it('reads stored values', () => {
    localStorage.setItem('mtgscore.lang', 'nl');
    localStorage.setItem('mtgscore.theme', 'oled');
    localStorage.setItem('mtgscore.relays', JSON.stringify(['ws://localhost:7777']));
    localStorage.setItem('mtgscore.autoConfirm', '1');
    localStorage.setItem('mtgscore.calm', '1');
    localStorage.setItem('mtgscore.sound', '1');
    localStorage.setItem('mtgscore.vibration', '0');
    localStorage.setItem(
      'mtgscore.danger',
      JSON.stringify({ warning: { lifeShare: 0.5 }, critical: { poison: 8 } }),
    );
    expect(loadSettings()).toEqual({
      language: 'nl',
      theme: 'oled',
      relays: ['ws://localhost:7777'],
      autoConfirm: true,
      calm: true,
      sound: true,
      vibration: false,
      danger: {
        warning: { ...DEFAULT_THRESHOLDS.warning, lifeShare: 0.5 },
        critical: { ...DEFAULT_THRESHOLDS.critical, poison: 8 },
      },
    });
  });

  it('ignores garbage', () => {
    localStorage.setItem('mtgscore.lang', 'klingon');
    localStorage.setItem('mtgscore.theme', 'neon');
    localStorage.setItem('mtgscore.relays', '[');
    localStorage.setItem('mtgscore.autoConfirm', 'yes');
    localStorage.setItem('mtgscore.danger', '{nope');
    expect(loadSettings()).toEqual({
      language: 'auto',
      theme: 'dark',
      relays: [],
      autoConfirm: false,
      calm: false,
      sound: false,
      vibration: true,
      danger: DEFAULT_THRESHOLDS,
    });
  });
});

describe('useSettings', () => {
  beforeEach(() => {
    useSettings.setState(loadSettings());
  });

  it('persists the language, removing the key for auto', () => {
    useSettings.getState().setLanguage('nl');
    expect(useSettings.getState().language).toBe('nl');
    expect(localStorage.getItem('mtgscore.lang')).toBe('nl');
    useSettings.getState().setLanguage('auto');
    expect(useSettings.getState().language).toBe('auto');
    expect(localStorage.getItem('mtgscore.lang')).toBeNull();
  });

  it('persists auto-confirm, removing the key when off', () => {
    useSettings.getState().setAutoConfirm(true);
    expect(useSettings.getState().autoConfirm).toBe(true);
    expect(localStorage.getItem('mtgscore.autoConfirm')).toBe('1');
    useSettings.getState().setAutoConfirm(false);
    expect(useSettings.getState().autoConfirm).toBe(false);
    expect(localStorage.getItem('mtgscore.autoConfirm')).toBeNull();
  });

  it('persists the theme', () => {
    useSettings.getState().setTheme('oled');
    expect(localStorage.getItem('mtgscore.theme')).toBe('oled');
    expect(useSettings.getState().theme).toBe('oled');
  });

  it('persists relays as a JSON array and removes the key when empty', () => {
    useSettings.getState().setRelays(['ws://localhost:7777']);
    expect(localStorage.getItem('mtgscore.relays')).toBe('["ws://localhost:7777"]');
    useSettings.getState().setRelays([]);
    expect(localStorage.getItem('mtgscore.relays')).toBeNull();
    expect(useSettings.getState().relays).toEqual([]);
  });

  it('persists Calm mode, sound and vibration (vibration stores only "off")', () => {
    const s = () => useSettings.getState();
    s().setCalm(true);
    s().setSound(true);
    s().setVibration(false);
    expect([s().calm, s().sound, s().vibration]).toEqual([true, true, false]);
    expect(localStorage.getItem('mtgscore.calm')).toBe('1');
    expect(localStorage.getItem('mtgscore.sound')).toBe('1');
    expect(localStorage.getItem('mtgscore.vibration')).toBe('0');
    s().setCalm(false);
    s().setSound(false);
    s().setVibration(true);
    expect([s().calm, s().sound, s().vibration]).toEqual([false, false, true]);
    expect(localStorage.getItem('mtgscore.calm')).toBeNull();
    expect(localStorage.getItem('mtgscore.sound')).toBeNull();
    expect(localStorage.getItem('mtgscore.vibration')).toBeNull();
  });

  it('persists normalized danger thresholds; null resets', () => {
    const custom = {
      warning: { lifeShare: 0.4, commander: 12, poison: 5 },
      critical: { lifeShare: 0.6, commander: 10, poison: 4 },
    };
    useSettings.getState().setDanger(custom);
    const stored = useSettings.getState().danger;
    // Critical can't be looser than warning.
    expect(stored.critical).toEqual({ lifeShare: 0.4, commander: 12, poison: 5 });
    expect(JSON.parse(localStorage.getItem('mtgscore.danger') ?? 'null')).toEqual(stored);
    useSettings.getState().setDanger(null);
    expect(useSettings.getState().danger).toEqual(DEFAULT_THRESHOLDS);
    expect(localStorage.getItem('mtgscore.danger')).toBeNull();
  });
});

describe('isTheme', () => {
  it('validates theme names', () => {
    expect(isTheme('dark')).toBe(true);
    expect(isTheme('oled')).toBe(true);
    expect(isTheme('light')).toBe(false);
    expect(isTheme(undefined)).toBe(false);
  });
});
