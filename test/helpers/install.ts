import { vi } from 'vitest';
import type { BeforeInstallPromptEvent } from '../../src/ui/platform/install';

/** A synthetic `beforeinstallprompt` event like Chromium's. */
export function fakeInstallEvent(
  outcome: 'accepted' | 'dismissed' = 'accepted',
  options: { failPrompt?: boolean } = {},
) {
  const event = new Event('beforeinstallprompt', { cancelable: true }) as BeforeInstallPromptEvent;
  const prompt = vi.fn(() =>
    options.failPrompt ? Promise.reject(new Error('already shown')) : Promise.resolve(),
  );
  Object.assign(event, { prompt, userChoice: Promise.resolve({ outcome, platform: 'web' }) });
  return { event, prompt };
}
