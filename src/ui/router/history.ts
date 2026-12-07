/**
 * Minimal client-side navigation on top of the History API, exposed as an external store so
 * React can subscribe with `useSyncExternalStore`.
 */
import { toHref } from './routes';

const NAVIGATE_EVENT = 'mtgscore:navigate';

export const BASE_URL: string = import.meta.env.BASE_URL;

export type LocationSnapshot = { pathname: string; search: string };

let snapshot: LocationSnapshot | null = null;

function read(): LocationSnapshot {
  const { pathname, search } = window.location;
  if (snapshot?.pathname !== pathname || snapshot.search !== search) {
    snapshot = { pathname, search };
  }
  return snapshot;
}

export function getLocation(): LocationSnapshot {
  return read();
}

export function subscribeLocation(onChange: () => void): () => void {
  window.addEventListener('popstate', onChange);
  window.addEventListener(NAVIGATE_EVENT, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(NAVIGATE_EVENT, onChange);
  };
}

export type NavigateOptions = { replace?: boolean };

/** Navigates to an in-app path such as "/settings" or "/r/123456". */
export function navigate(path: string, options: NavigateOptions = {}): void {
  const href = toHref(path, BASE_URL);
  const current = window.location.pathname + window.location.search;
  if (href === current) return;
  if (options.replace) window.history.replaceState(null, '', href);
  else window.history.pushState(null, '', href);
  window.scrollTo(0, 0);
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
}
