import { beforeEach, describe, expect, it, vi } from 'vitest';
import { stubNavigator } from '../../../test/helpers/navigator';
import { lastOptions, registerSW, updateSW } from '../../../test/mocks/pwa-register';
import { applyUpdate, dismissPwaToast, resetPwaForTests, startPwa, usePwaStore } from './pwa';

describe('pwa', () => {
  beforeEach(() => {
    resetPwaForTests();
    registerSW.mockClear();
    updateSW.mockClear();
    stubNavigator('serviceWorker', {});
  });

  it('registers the service worker once, immediately', () => {
    startPwa();
    startPwa();
    expect(registerSW).toHaveBeenCalledTimes(1);
    expect(lastOptions?.immediate).toBe(true);
  });

  it('skips registration without service worker support', () => {
    vi.stubGlobal('navigator', {});
    startPwa();
    expect(registerSW).not.toHaveBeenCalled();
  });

  it('exposes offline-ready and update-available states', () => {
    startPwa();
    lastOptions?.onOfflineReady?.();
    expect(usePwaStore.getState().offlineReady).toBe(true);
    lastOptions?.onNeedRefresh?.();
    expect(usePwaStore.getState().needRefresh).toBe(true);
    dismissPwaToast();
    expect(usePwaStore.getState()).toEqual({ offlineReady: false, needRefresh: false });
  });

  it('logs registration errors without throwing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    startPwa();
    lastOptions?.onRegisterError?.(new Error('boom'));
    expect(warn).toHaveBeenCalledWith('Service worker registration failed', expect.any(Error));
  });

  it('applies an update by activating the waiting worker and reloading', async () => {
    startPwa();
    usePwaStore.setState({ needRefresh: true });
    await applyUpdate();
    expect(updateSW).toHaveBeenCalledWith(true);
    expect(usePwaStore.getState().needRefresh).toBe(false);
  });

  it('applyUpdate is a no-op before registration', async () => {
    await applyUpdate();
    expect(updateSW).not.toHaveBeenCalled();
  });
});
