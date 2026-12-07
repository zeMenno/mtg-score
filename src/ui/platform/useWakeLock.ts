import { useEffect, useState, useSyncExternalStore } from 'react';
import { createWakeLock, type WakeLockState } from './wakeLock';

/** Keeps the screen on while `enabled` is true and the component is mounted. */
export function useWakeLock(enabled: boolean): WakeLockState {
  const [controller] = useState(() => createWakeLock({ navigator, document }));
  const state = useSyncExternalStore(controller.subscribe, () => controller.state);

  useEffect(() => {
    if (!enabled) return undefined;
    void controller.enable();
    return () => {
      void controller.disable();
    };
  }, [controller, enabled]);

  return state;
}
