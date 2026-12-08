/**
 * Device settings (language, theme, relay override, feel), persisted per key in localStorage.
 * Read synchronously at startup so the first render already has the right language and theme.
 */
import { create } from 'zustand';
import {
  DEFAULT_THRESHOLDS,
  normalizeThresholds,
  type DangerThresholds,
} from '../core/rules/danger';
import { PREF_KEYS, readPref, writePref } from '../data/prefs';
import { isLocale, type Locale } from '../i18n/translate';
import { parseRelayOverride } from '../net/relays';

export const THEMES = ['dark', 'oled'] as const;
export type Theme = (typeof THEMES)[number];
export type LanguagePreference = Locale | 'auto';

export type SettingsState = {
  language: LanguagePreference;
  theme: Theme;
  /** Custom relay URLs; empty means "use the default relays". */
  relays: string[];
  /** Table setting: knockout suggestions confirm themselves when the countdown runs out. */
  autoConfirm: boolean;
  /** Calm mode: no shake, particles or pulsing (also forced by prefers-reduced-motion). */
  calm: boolean;
  /** Sound effects (off by default). */
  sound: boolean;
  /** Vibration where supported (Android); on by default. */
  vibration: boolean;
  /** Danger level thresholds (Settings → Feel). */
  danger: DangerThresholds;
  setLanguage: (language: LanguagePreference) => void;
  setTheme: (theme: Theme) => void;
  setRelays: (relays: string[]) => void;
  setAutoConfirm: (on: boolean) => void;
  setCalm: (on: boolean) => void;
  setSound: (on: boolean) => void;
  setVibration: (on: boolean) => void;
  /** Stores valid thresholds (normalized); `null` resets to the defaults. */
  setDanger: (thresholds: DangerThresholds | null) => void;
};

export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

function parseDanger(raw: string | null): DangerThresholds {
  if (raw === null) return DEFAULT_THRESHOLDS;
  try {
    return normalizeThresholds(JSON.parse(raw));
  } catch {
    return DEFAULT_THRESHOLDS;
  }
}

export function loadSettings(): Pick<
  SettingsState,
  'language' | 'theme' | 'relays' | 'autoConfirm' | 'calm' | 'sound' | 'vibration' | 'danger'
> {
  const language = readPref(PREF_KEYS.language);
  const theme = readPref(PREF_KEYS.theme);
  return {
    language: isLocale(language) ? language : 'auto',
    theme: isTheme(theme) ? theme : 'dark',
    relays: parseRelayOverride(readPref(PREF_KEYS.relays)),
    autoConfirm: readPref(PREF_KEYS.autoConfirm) === '1',
    calm: readPref(PREF_KEYS.calm) === '1',
    sound: readPref(PREF_KEYS.sound) === '1',
    vibration: readPref(PREF_KEYS.vibration) !== '0',
    danger: parseDanger(readPref(PREF_KEYS.danger)),
  };
}

export const useSettings = create<SettingsState>()((set) => ({
  ...loadSettings(),
  setLanguage: (language) => {
    writePref(PREF_KEYS.language, language === 'auto' ? null : language);
    set({ language });
  },
  setTheme: (theme) => {
    writePref(PREF_KEYS.theme, theme);
    set({ theme });
  },
  setRelays: (relays) => {
    writePref(PREF_KEYS.relays, relays.length > 0 ? JSON.stringify(relays) : null);
    set({ relays });
  },
  setAutoConfirm: (autoConfirm) => {
    writePref(PREF_KEYS.autoConfirm, autoConfirm ? '1' : null);
    set({ autoConfirm });
  },
  setCalm: (calm) => {
    writePref(PREF_KEYS.calm, calm ? '1' : null);
    set({ calm });
  },
  setSound: (sound) => {
    writePref(PREF_KEYS.sound, sound ? '1' : null);
    set({ sound });
  },
  setVibration: (vibration) => {
    writePref(PREF_KEYS.vibration, vibration ? null : '0');
    set({ vibration });
  },
  setDanger: (thresholds) => {
    const danger = thresholds === null ? DEFAULT_THRESHOLDS : normalizeThresholds(thresholds);
    writePref(PREF_KEYS.danger, thresholds === null ? null : JSON.stringify(danger));
    set({ danger });
  },
}));
