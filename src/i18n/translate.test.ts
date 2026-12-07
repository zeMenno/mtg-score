import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCALE,
  interpolate,
  isLocale,
  placeholders,
  resolveLocale,
  translate,
} from './translate';

describe('interpolate', () => {
  it('replaces known placeholders, including repeated ones', () => {
    expect(interpolate('{a} and {b} and {a}', { a: 1, b: 'two' })).toBe('1 and two and 1');
  });

  it('leaves unknown placeholders and plain text alone', () => {
    expect(interpolate('Hi {name}!')).toBe('Hi {name}!');
    expect(interpolate('No params')).toBe('No params');
  });

  it('does not read inherited properties', () => {
    expect(interpolate('{toString}', {})).toBe('{toString}');
  });
});

describe('placeholders', () => {
  it('lists unique sorted names', () => {
    expect(placeholders('{b} {a} {b}')).toEqual(['a', 'b']);
    expect(placeholders('none')).toEqual([]);
  });
});

describe('translate', () => {
  const en = {
    hello: 'Hello {name}',
    only_en: 'English only',
    items_one: '{count} item',
    items_other: '{count} items',
  };
  const nl = { hello: 'Hallo {name}', items_one: '{count} ding', items_other: '{count} dingen' };

  it('uses the locale messages', () => {
    expect(translate(nl, en, 'nl', 'hello', { name: 'Anna' })).toBe('Hallo Anna');
  });

  it('falls back to English, then to the key', () => {
    expect(translate(nl, en, 'nl', 'only_en')).toBe('English only');
    expect(translate(nl, en, 'nl', 'missing.key')).toBe('missing.key');
  });

  it('selects plural forms by count', () => {
    expect(translate(en, en, 'en', 'items', { count: 1 })).toBe('1 item');
    expect(translate(en, en, 'en', 'items', { count: 0 })).toBe('0 items');
    expect(translate(nl, en, 'nl', 'items', { count: 3 })).toBe('3 dingen');
  });

  it('falls back to _other when the category has no form', () => {
    expect(translate({ x_other: '{count} x' }, {}, 'en', 'x', { count: 1 })).toBe('1 x');
  });

  it('uses a plain key when count is given but no plural forms exist', () => {
    expect(translate(en, en, 'en', 'hello', { count: 2, name: 'B' })).toBe('Hello B');
  });

  it('ignores a non-numeric count', () => {
    expect(translate({ y: 'plain', y_other: 'plural' }, {}, 'en', 'y', { count: 'many' })).toBe(
      'plain',
    );
  });

  it('falls back to English plural forms', () => {
    expect(translate({}, en, 'nl', 'items', { count: 2 })).toBe('2 items');
  });
});

describe('resolveLocale', () => {
  it('honours an explicit choice', () => {
    expect(resolveLocale('nl', ['en-US'])).toBe('nl');
    expect(resolveLocale('en', ['nl-NL'])).toBe('en');
  });

  it('picks the first supported browser language in auto mode', () => {
    expect(resolveLocale('auto', ['nl-BE', 'en'])).toBe('nl');
    expect(resolveLocale('auto', ['de-DE', 'NL'])).toBe('nl');
    expect(resolveLocale('auto', ['en-GB', 'nl'])).toBe('en');
  });

  it('defaults to English', () => {
    expect(resolveLocale('auto', ['fr-FR'])).toBe(DEFAULT_LOCALE);
    expect(resolveLocale('auto', [])).toBe('en');
  });
});

describe('isLocale', () => {
  it('accepts only supported locales', () => {
    expect(isLocale('en')).toBe(true);
    expect(isLocale('nl')).toBe(true);
    expect(isLocale('de')).toBe(false);
    expect(isLocale(null)).toBe(false);
  });
});
