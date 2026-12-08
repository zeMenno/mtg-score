/**
 * The real environment of a room session: the device clock, intervals, the browser's online
 * state and page visibility.
 */
import type { SessionEnv } from './session';

export function browserEnv(random: () => number, newId: () => string): SessionEnv {
  return {
    now: () => Date.now(),
    every: (ms, fn) => {
      const handle = setInterval(fn, ms);
      return () => clearInterval(handle);
    },
    online: () => navigator.onLine,
    watch: (handlers) => {
      const online = () => handlers.online();
      const offline = () => handlers.offline();
      const onVisibility = () => {
        if (document.visibilityState === 'visible') handlers.visible();
      };
      window.addEventListener('online', online);
      window.addEventListener('offline', offline);
      document.addEventListener('visibilitychange', onVisibility);
      return () => {
        window.removeEventListener('online', online);
        window.removeEventListener('offline', offline);
        document.removeEventListener('visibilitychange', onVisibility);
      };
    },
    random,
    newId,
  };
}
