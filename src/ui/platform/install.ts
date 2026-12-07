/**
 * Install support.
 *
 * - Chromium browsers fire `beforeinstallprompt` when the app is installable. We keep the event
 *   (it can fire before React mounts, so `listenForInstallPrompt` runs at startup) and show an
 *   "Install app" button that calls `prompt()`.
 * - iOS/iPadOS has no install prompt: we show a short "Share → Add to Home Screen" hint instead,
 *   unless the app already runs standalone or the hint was dismissed.
 */
import { create } from 'zustand';

export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

type InstallState = {
  /** The captured event, or null when the browser hasn't offered installation. */
  deferred: BeforeInstallPromptEvent | null;
  installed: boolean;
};

export const useInstallStore = create<InstallState>()(() => ({ deferred: null, installed: false }));

function isInstallPromptEvent(event: Event): event is BeforeInstallPromptEvent {
  return typeof (event as Partial<BeforeInstallPromptEvent>).prompt === 'function';
}

/** Starts capturing install events on `target` (normally `window`). Returns a cleanup. */
export function listenForInstallPrompt(
  target: Pick<Window, 'addEventListener' | 'removeEventListener'>,
) {
  const onPrompt = (event: Event) => {
    if (!isInstallPromptEvent(event)) return;
    event.preventDefault(); // keep the mini-infobar away; we show our own button
    useInstallStore.setState({ deferred: event });
  };
  const onInstalled = () => useInstallStore.setState({ deferred: null, installed: true });
  target.addEventListener('beforeinstallprompt', onPrompt);
  target.addEventListener('appinstalled', onInstalled);
  return () => {
    target.removeEventListener('beforeinstallprompt', onPrompt);
    target.removeEventListener('appinstalled', onInstalled);
  };
}

/**
 * Shows the browser's install dialog. The event can only be used once, so it is cleared
 * whatever the outcome. Resolves to the outcome, or 'unavailable' when there is no event.
 */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const { deferred } = useInstallStore.getState();
  if (!deferred) return 'unavailable';
  useInstallStore.setState({ deferred: null });
  try {
    await deferred.prompt();
    const choice = await deferred.userChoice;
    if (choice.outcome === 'accepted') useInstallStore.setState({ installed: true });
    return choice.outcome;
  } catch {
    return 'dismissed';
  }
}

export type PlatformInfo = { userAgent: string; platform: string; maxTouchPoints: number };

/** iPhone, iPod or iPad (iPadOS reports itself as a Mac with touch). */
export function isIos({ userAgent, platform, maxTouchPoints }: PlatformInfo): boolean {
  return /iPad|iPhone|iPod/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1);
}

/** Whether the app runs as an installed app (home screen / standalone window). */
export function isStandalone(
  win: Pick<Window, 'matchMedia'> & { navigator: { standalone?: boolean } },
): boolean {
  return win.matchMedia('(display-mode: standalone)').matches || win.navigator.standalone === true;
}
