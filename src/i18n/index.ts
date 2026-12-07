/**
 * React side of i18n: `useT()` returns a `t(key, params)` bound to the current locale, which is
 * derived from the language setting and the browser's languages.
 */
import { useMemo } from 'react';
import { useSettings } from '../store/settings';
import en from './en.json';
import nl from './nl.json';
import {
  translate,
  resolveLocale,
  type Locale,
  type MessageKey,
  type MessageParams,
  type Messages,
} from './translate';

export type { Locale, MessageKey, MessageParams } from './translate';

export const MESSAGES: Record<Locale, Messages> = { en, nl };

export type TFunction = (key: MessageKey, params?: MessageParams) => string;

export function browserLanguages(): readonly string[] {
  if (typeof navigator === 'undefined') return [];
  return navigator.languages.length > 0 ? navigator.languages : [navigator.language];
}

/** Creates a `t` for a fixed locale (usable outside React). */
export function createT(locale: Locale): TFunction {
  return (key, params) => translate(MESSAGES[locale], MESSAGES.en, locale, key, params);
}

/** The locale currently in effect. */
export function useLocale(): Locale {
  const preference = useSettings((s) => s.language);
  return resolveLocale(preference, browserLanguages());
}

/** Returns `t` for the current locale; re-renders when the language changes. */
export function useT(): TFunction {
  const locale = useLocale();
  return useMemo(() => createT(locale), [locale]);
}
