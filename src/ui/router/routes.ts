/**
 * Route table and base-path aware URL helpers. Pure: no history access here.
 *
 * Paths inside the app are written without the base ("/settings"); `toHref` adds
 * `import.meta.env.BASE_URL` ("/mtg-score/") and `matchRoute` strips it.
 */

/** A 6-digit room number, e.g. "123456". */
export const ROOM_NUMBER_PATTERN = /^\d{6}$/;

export type Route =
  | { name: 'home' }
  | { name: 'new' }
  | { name: 'game' }
  | { name: 'settings' }
  /** Create a room: this device hosts it (becomes /r/<number> once it has a number). */
  | { name: 'host' }
  | { name: 'room'; room: string; display: boolean }
  | { name: 'notFound'; path: string };

export type RouteName = Route['name'];

export function isRoomNumber(value: string): boolean {
  return ROOM_NUMBER_PATTERN.test(value);
}

/** Normalises a base like "/mtg-score" or "/mtg-score/" to "/mtg-score/". */
export function normalizeBase(base: string): string {
  const withLead = base.startsWith('/') ? base : `/${base}`;
  return withLead.endsWith('/') ? withLead : `${withLead}/`;
}

/** Strips the base from a pathname; returns null when the path is outside the app. */
export function stripBase(pathname: string, base: string): string | null {
  const b = normalizeBase(base);
  if (pathname === b.slice(0, -1)) return '/';
  if (!pathname.startsWith(b)) return null;
  return `/${pathname.slice(b.length)}`;
}

/** Turns an in-app path ("/r/123456?display") into a full href under `base`. */
export function toHref(path: string, base: string): string {
  return normalizeBase(base) + path.replace(/^\/+/, '');
}

/** Matches a browser location to a route. Trailing slashes are ignored. */
export function matchRoute(pathname: string, search: string, base: string): Route {
  const inApp = stripBase(pathname, base);
  if (inApp === null) return { name: 'notFound', path: pathname };
  const path = inApp.length > 1 ? inApp.replace(/\/+$/, '') : inApp;
  const params = new URLSearchParams(search);

  if (path === '/' || path === '/index.html') return { name: 'home' };
  if (path === '/new') return { name: 'new' };
  if (path === '/game') return { name: 'game' };
  if (path === '/settings') return { name: 'settings' };
  if (path === '/host') return { name: 'host' };

  const room = /^\/r\/([^/]+)$/.exec(path)?.[1];
  if (room !== undefined && isRoomNumber(room)) {
    return { name: 'room', room, display: params.has('display') };
  }
  return { name: 'notFound', path: inApp };
}

/** Builds the in-app path for a route (inverse of `matchRoute` for known routes). */
export function pathFor(route: Exclude<Route, { name: 'notFound' }>): string {
  switch (route.name) {
    case 'home':
      return '/';
    case 'new':
      return '/new';
    case 'game':
      return '/game';
    case 'settings':
      return '/settings';
    case 'host':
      return '/host';
    case 'room':
      return `/r/${route.room}${route.display ? '?display' : ''}`;
  }
}
