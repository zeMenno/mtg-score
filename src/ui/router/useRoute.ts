import { useSyncExternalStore } from 'react';
import { BASE_URL, getLocation, subscribeLocation } from './history';
import { matchRoute, type Route } from './routes';

/** The current route; re-renders on navigation and back/forward. */
export function useRoute(): Route {
  const { pathname, search } = useSyncExternalStore(subscribeLocation, getLocation);
  return matchRoute(pathname, search, BASE_URL);
}
