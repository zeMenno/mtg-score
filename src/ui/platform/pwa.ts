/**
 * Service worker registration (vite-plugin-pwa, "prompt" strategy).
 *
 * The first install claims the page immediately (workbox clientsClaim), so the app works offline
 * after the first load. Later versions wait until the user taps "Update" — we never reload a
 * running game behind the player's back.
 */
import { registerSW } from 'virtual:pwa-register';
import { create } from 'zustand';

type PwaState = {
  offlineReady: boolean;
  needRefresh: boolean;
};

export const usePwaStore = create<PwaState>()(() => ({ offlineReady: false, needRefresh: false }));

let updateServiceWorker: ((reload?: boolean) => Promise<void>) | null = null;

/** Registers the service worker once. Safe to call when service workers are unavailable. */
export function startPwa(): void {
  if (updateServiceWorker || !('serviceWorker' in navigator)) return;
  updateServiceWorker = registerSW({
    immediate: true,
    onOfflineReady: () => usePwaStore.setState({ offlineReady: true }),
    onNeedRefresh: () => usePwaStore.setState({ needRefresh: true }),
    onRegisterError: (error: unknown) => {
      console.warn('Service worker registration failed', error);
    },
  });
}

/** Activates the waiting service worker and reloads into the new version. */
export async function applyUpdate(): Promise<void> {
  usePwaStore.setState({ needRefresh: false });
  await updateServiceWorker?.(true);
}

export function dismissPwaToast(): void {
  usePwaStore.setState({ offlineReady: false, needRefresh: false });
}

/** Test hook: forget the registration. */
export function resetPwaForTests(): void {
  updateServiceWorker = null;
  usePwaStore.setState({ offlineReady: false, needRefresh: false });
}
