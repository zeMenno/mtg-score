import { describe, expect, it } from 'vitest';
import en from './en.json';
import nl from './nl.json';
import { placeholders } from './translate';

const catalogs = { en, nl } as Record<string, Record<string, string>>;
const enKeys = Object.keys(en).sort();

describe('message catalogs', () => {
  it.each(Object.keys(catalogs))('%s has exactly the same keys as en', (locale) => {
    expect(Object.keys(catalogs[locale] as object).sort()).toEqual(enKeys);
  });

  it.each(Object.keys(catalogs))('%s uses the same placeholders as en for every key', (locale) => {
    const catalog = catalogs[locale] as Record<string, string>;
    for (const key of enKeys) {
      expect({ key, names: placeholders(catalog[key] as string) }).toEqual({
        key,
        names: placeholders((en as Record<string, string>)[key] as string),
      });
    }
  });

  it.each(Object.keys(catalogs))('%s has no empty messages', (locale) => {
    for (const [key, value] of Object.entries(catalogs[locale] as object)) {
      expect({ key, empty: String(value).trim() === '' }).toEqual({ key, empty: false });
    }
  });

  it('every plural group has an _other form', () => {
    const bases = enKeys
      .map((key) => /^(.*)_(zero|one|two|few|many)$/.exec(key)?.[1])
      .filter((base): base is string => base !== undefined);
    for (const base of bases) expect(enKeys).toContain(`${base}_other`);
  });

  it('keys are namespaced (area.name)', () => {
    for (const key of enKeys) expect(key).toMatch(/^[a-z][a-zA-Z]*(\.[a-zA-Z_]+)+$/);
  });
});
