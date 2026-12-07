import { beforeEach, describe, expect, it } from 'vitest';
import { isTheme, loadSettings, useSettings } from './settings';

describe('loadSettings', () => {
  it('defaults to auto language, dark theme and default relays', () => {
    expect(loadSettings()).toEqual({
      language: 'auto',
      theme: 'dark',
      relays: [],
      autoConfirm: false,
    });
  });

  it('reads stored values', () => {
    localStorage.setItem('mtgscore.lang', 'nl');
    localStorage.setItem('mtgscore.theme', 'oled');
    localStorage.setItem('mtgscore.relays', JSON.stringify(['ws://localhost:7777']));
    localStorage.setItem('mtgscore.autoConfirm', '1');
    expect(loadSettings()).toEqual({
      language: 'nl',
      theme: 'oled',
      relays: ['ws://localhost:7777'],
      autoConfirm: true,
    });
  });

  it('ignores garbage', () => {
    localStorage.setItem('mtgscore.lang', 'klingon');
    localStorage.setItem('mtgscore.theme', 'neon');
    localStorage.setItem('mtgscore.relays', '[');
    localStorage.setItem('mtgscore.autoConfirm', 'yes');
    expect(loadSettings()).toEqual({
      language: 'auto',
      theme: 'dark',
      relays: [],
      autoConfirm: false,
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
});

describe('isTheme', () => {
  it('validates theme names', () => {
    expect(isTheme('dark')).toBe(true);
    expect(isTheme('oled')).toBe(true);
    expect(isTheme('light')).toBe(false);
    expect(isTheme(undefined)).toBe(false);
  });
});
