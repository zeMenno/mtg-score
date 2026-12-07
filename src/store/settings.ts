/**
 * Device settings (language, theme, relay override), persisted per key in localStorage.
 * Read synchronously at startup so the first render already has the right language and theme.
 */
import { create } from 'zustand';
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
  setLanguage: (language: LanguagePreference) => void;
  setTheme: (theme: Theme) => void;
  setRelays: (relays: string[]) => void;
  setAutoConfirm: (on: boolean) => void;
};

export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

export function loadSettings(): Pick<
  SettingsState,
  'language' | 'theme' | 'relays' | 'autoConfirm'
> {
  const language = readPref(PREF_KEYS.language);
  const theme = readPref(PREF_KEYS.theme);
  return {
    language: isLocale(language) ? language : 'auto',
    theme: isTheme(theme) ? theme : 'dark',
    relays: parseRelayOverride(readPref(PREF_KEYS.relays)),
    autoConfirm: readPref(PREF_KEYS.autoConfirm) === '1',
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
}));
