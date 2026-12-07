/**
 * Screen Wake Lock helper.
 *
 * The browser drops a wake lock whenever the page is hidden (tab switch, screen off, app switch),
 * so while the lock is wanted we re-acquire it on `visibilitychange` → visible. Missing API,
 * refused requests (battery saver, no user activation on some browsers) and release errors are
 * all handled without throwing: the screen may simply turn off.
 */

export type WakeLockState = 'unsupported' | 'inactive' | 'active' | 'error';

type Sentinel = Pick<WakeLockSentinel, 'released' | 'release' | 'addEventListener'>;
type WakeLockApi = { request(type: 'screen'): Promise<Sentinel> };

export type WakeLockEnv = {
  navigator: { wakeLock?: WakeLockApi | undefined };
  document: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
};

export interface WakeLockController {
  readonly supported: boolean;
  readonly state: WakeLockState;
  /** Wants the lock from now on: requests it now (if visible) and again whenever the page returns. */
  enable(): Promise<void>;
  /** Stops wanting the lock, releases it and stops listening for visibility changes. */
  disable(): Promise<void>;
  /** Subscribes to state changes. Stable reference, usable with `useSyncExternalStore`. */
  subscribe: (listener: () => void) => () => void;
}

export function createWakeLock(env: WakeLockEnv): WakeLockController {
  const api = env.navigator.wakeLock;
  const supported = api !== undefined && typeof api.request === 'function';
  const listeners = new Set<() => void>();
  let state: WakeLockState = supported ? 'inactive' : 'unsupported';
  let wanted = false;
  let sentinel: Sentinel | null = null;
  let pending: Promise<void> | null = null;
  // Read through a function: `wanted` can change while a request is in flight.
  const isWanted = () => wanted;

  const setState = (next: WakeLockState) => {
    if (next === state) return;
    state = next;
    listeners.forEach((listener) => {
      listener();
    });
  };

  const releaseQuietly = async (lock: Sentinel) => {
    try {
      await lock.release();
    } catch {
      // Already released by the browser; nothing to do.
    }
  };

  const request = (): Promise<void> => {
    if (!api || !supported || !wanted || (sentinel && !sentinel.released)) {
      return pending ?? Promise.resolve();
    }
    if (env.document.visibilityState !== 'visible') return Promise.resolve();
    pending ??= (async () => {
      try {
        const lock = await api.request('screen');
        if (!isWanted()) {
          await releaseQuietly(lock);
          return;
        }
        sentinel = lock;
        lock.addEventListener('release', () => {
          if (sentinel === lock) {
            sentinel = null;
            setState('inactive');
          }
        });
        setState('active');
      } catch {
        setState('error');
      } finally {
        pending = null;
      }
    })();
    return pending;
  };

  const onVisibilityChange = () => {
    if (env.document.visibilityState === 'visible') void request();
  };

  return {
    supported,
    get state() {
      return state;
    },
    enable() {
      if (!wanted) {
        wanted = true;
        env.document.addEventListener('visibilitychange', onVisibilityChange);
      }
      return request();
    },
    async disable() {
      if (wanted) env.document.removeEventListener('visibilitychange', onVisibilityChange);
      wanted = false;
      const lock = sentinel;
      sentinel = null;
      if (lock) await releaseQuietly(lock);
      if (supported) setState('inactive');
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
