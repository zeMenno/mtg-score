import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  isRoomNumber,
  matchRoute,
  normalizeBase,
  pathFor,
  stripBase,
  toHref,
  type Route,
} from './routes';

const BASE = '/mtg-score/';

describe('normalizeBase', () => {
  it.each([
    ['/mtg-score/', '/mtg-score/'],
    ['/mtg-score', '/mtg-score/'],
    ['mtg-score', '/mtg-score/'],
    ['/', '/'],
  ])('%s → %s', (input, output) => {
    expect(normalizeBase(input)).toBe(output);
  });
});

describe('stripBase', () => {
  it('strips the base', () => {
    expect(stripBase('/mtg-score/', BASE)).toBe('/');
    expect(stripBase('/mtg-score', BASE)).toBe('/');
    expect(stripBase('/mtg-score/r/123456', BASE)).toBe('/r/123456');
    expect(stripBase('/settings', '/')).toBe('/settings');
  });

  it('returns null outside the base', () => {
    expect(stripBase('/other/', BASE)).toBeNull();
    expect(stripBase('/mtg-scoreboard', BASE)).toBeNull();
  });
});

describe('toHref', () => {
  it('prefixes the base', () => {
    expect(toHref('/', BASE)).toBe('/mtg-score/');
    expect(toHref('/settings', BASE)).toBe('/mtg-score/settings');
    expect(toHref('r/123456?display', BASE)).toBe('/mtg-score/r/123456?display');
    expect(toHref('/game', '/')).toBe('/game');
  });
});

describe('matchRoute', () => {
  it.each<[string, string, Route]>([
    ['/mtg-score/', '', { name: 'home' }],
    ['/mtg-score', '', { name: 'home' }],
    ['/mtg-score/index.html', '', { name: 'home' }],
    ['/mtg-score/new', '', { name: 'new' }],
    ['/mtg-score/game', '', { name: 'game' }],
    ['/mtg-score/game/', '', { name: 'game' }],
    ['/mtg-score/settings', '', { name: 'settings' }],
    ['/mtg-score/host', '', { name: 'host' }],
    ['/mtg-score/r/123456', '', { name: 'room', room: '123456', display: false }],
    ['/mtg-score/r/000001/', '', { name: 'room', room: '000001', display: false }],
    ['/mtg-score/r/123456', '?display', { name: 'room', room: '123456', display: true }],
    ['/mtg-score/r/123456', '?display=1&x=2', { name: 'room', room: '123456', display: true }],
  ])('%s%s', (pathname, search, route) => {
    expect(matchRoute(pathname, search, BASE)).toEqual(route);
  });

  it.each([
    ['/mtg-score/r/12345', '/r/12345'],
    ['/mtg-score/r/1234567', '/r/1234567'],
    ['/mtg-score/r/abcdef', '/r/abcdef'],
    ['/mtg-score/r/', '/r/'],
    ['/mtg-score/r/123456/extra', '/r/123456/extra'],
    ['/mtg-score/nope', '/nope'],
  ])('%s is not found', (pathname, path) => {
    expect(matchRoute(pathname, '', BASE)).toEqual({ name: 'notFound', path });
  });

  it('reports paths outside the base as not found', () => {
    expect(matchRoute('/elsewhere', '', BASE)).toEqual({ name: 'notFound', path: '/elsewhere' });
  });

  it('works with the root base used in dev tests', () => {
    expect(matchRoute('/settings', '', '/')).toEqual({ name: 'settings' });
  });
});

describe('pathFor', () => {
  it('builds paths that match back to the same route', () => {
    const routes: Exclude<Route, { name: 'notFound' }>[] = [
      { name: 'home' },
      { name: 'new' },
      { name: 'game' },
      { name: 'settings' },
      { name: 'host' },
      { name: 'room', room: '654321', display: false },
      { name: 'room', room: '654321', display: true },
    ];
    for (const route of routes) {
      const [path = '', query = ''] = pathFor(route).split('?');
      const search = query ? `?${query}` : '';
      expect(matchRoute(toHref(path, BASE), search, BASE)).toEqual(route);
    }
  });

  it('property: every 6-digit room round-trips', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 999_999 }), fc.boolean(), (n, display) => {
        const room = String(n).padStart(6, '0');
        const [path = '', query] = pathFor({ name: 'room', room, display }).split('?');
        expect(
          matchRoute(toHref(path, BASE), query === undefined ? '' : `?${query}`, BASE),
        ).toEqual({ name: 'room', room, display });
      }),
    );
  });
});

describe('isRoomNumber', () => {
  it('accepts exactly six digits', () => {
    expect(isRoomNumber('123456')).toBe(true);
    expect(isRoomNumber('12345')).toBe(false);
    expect(isRoomNumber('12345a')).toBe(false);
    expect(isRoomNumber(' 123456')).toBe(false);
  });
});
