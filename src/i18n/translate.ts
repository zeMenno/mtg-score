/**
 * Framework-free translation helpers. React components use `useT()` from `./index`; everything
 * user-visible goes through a message key, never a hard-coded string.
 *
 * Messages are flat `"area.name": "Text with {param}"` maps. Plurals use CLDR suffixes
 * (`key_one`, `key_other`, …) selected with `Intl.PluralRules` from the `count` parameter.
 */
import type en from './en.json';

export const LOCALES = ['en', 'nl'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';

export type Messages = Record<string, string>;
type PluralSuffix = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';
type StripPlural<K> = K extends `${infer Base}_${PluralSuffix}` ? Base : K;
/** Every key in en.json, with plural variants collapsed to their base key. */
export type MessageKey = StripPlural<keyof typeof en>;
export type MessageParams = Record<string, string | number>;

const PLACEHOLDER = /\{(\w+)\}/g;

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/** Replaces `{name}` placeholders; unknown placeholders are left as they are. */
export function interpolate(template: string, params: MessageParams = {}): string {
  return template.replace(PLACEHOLDER, (match, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : match,
  );
}

/** Lists the `{placeholder}` names in a template, sorted and unique. */
export function placeholders(template: string): string[] {
  return [...new Set([...template.matchAll(PLACEHOLDER)].map((m) => m[1] as string))].sort();
}

function lookup(
  messages: Messages,
  key: string,
  locale: Locale,
  count: number | undefined,
): string | undefined {
  if (count !== undefined) {
    const category = new Intl.PluralRules(locale).select(count);
    const plural = messages[`${key}_${category}`] ?? messages[`${key}_other`];
    if (plural !== undefined) return plural;
  }
  return messages[key];
}

/**
 * Translates `key` for `locale`, falling back to `fallback` (English) and finally to the key
 * itself, so a missing string is visible but never crashes the UI.
 */
export function translate(
  messages: Messages,
  fallback: Messages,
  locale: Locale,
  key: string,
  params?: MessageParams,
): string {
  const count = typeof params?.count === 'number' ? params.count : undefined;
  const template =
    lookup(messages, key, locale, count) ?? lookup(fallback, key, DEFAULT_LOCALE, count) ?? key;
  return interpolate(template, params);
}

/**
 * Picks the UI locale: an explicit choice wins; "auto" takes the first supported language from
 * the browser's preference list (`nl-BE` → `nl`), else English.
 */
export function resolveLocale(
  preference: Locale | 'auto',
  browserLanguages: readonly string[],
): Locale {
  if (preference !== 'auto') return preference;
  for (const tag of browserLanguages) {
    const base = tag.toLowerCase().split('-')[0];
    if (isLocale(base)) return base;
  }
  return DEFAULT_LOCALE;
}
