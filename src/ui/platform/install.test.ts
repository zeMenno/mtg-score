import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isIos,
  isStandalone,
  listenForInstallPrompt,
  promptInstall,
  useInstallStore,
} from './install';
import { fakeInstallEvent } from '../../../test/helpers/install';

describe('listenForInstallPrompt', () => {
  beforeEach(() => {
    useInstallStore.setState({ deferred: null, installed: false });
  });

  it('captures the event and suppresses the browser mini-infobar', () => {
    const stop = listenForInstallPrompt(window);
    const { event } = fakeInstallEvent();
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(useInstallStore.getState().deferred).toBe(event);
    stop();
  });

  it('ignores look-alike events without prompt()', () => {
    const stop = listenForInstallPrompt(window);
    window.dispatchEvent(new Event('beforeinstallprompt'));
    expect(useInstallStore.getState().deferred).toBeNull();
    stop();
  });

  it('marks the app installed on appinstalled', () => {
    const stop = listenForInstallPrompt(window);
    window.dispatchEvent(fakeInstallEvent().event);
    window.dispatchEvent(new Event('appinstalled'));
    expect(useInstallStore.getState()).toEqual({ deferred: null, installed: true });
    stop();
  });

  it('stops listening after cleanup', () => {
    const stop = listenForInstallPrompt(window);
    stop();
    window.dispatchEvent(fakeInstallEvent().event);
    expect(useInstallStore.getState().deferred).toBeNull();
  });
});

describe('promptInstall', () => {
  beforeEach(() => {
    useInstallStore.setState({ deferred: null, installed: false });
  });

  it('is unavailable without a captured event', async () => {
    await expect(promptInstall()).resolves.toBe('unavailable');
  });

  it('prompts once and records acceptance', async () => {
    const { event, prompt } = fakeInstallEvent('accepted');
    useInstallStore.setState({ deferred: event });
    await expect(promptInstall()).resolves.toBe('accepted');
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(useInstallStore.getState()).toEqual({ deferred: null, installed: true });
  });

  it('clears the event when dismissed', async () => {
    useInstallStore.setState({ deferred: fakeInstallEvent('dismissed').event });
    await expect(promptInstall()).resolves.toBe('dismissed');
    expect(useInstallStore.getState()).toEqual({ deferred: null, installed: false });
  });

  it('treats a failing prompt as dismissed', async () => {
    useInstallStore.setState({
      deferred: fakeInstallEvent('accepted', { failPrompt: true }).event,
    });
    await expect(promptInstall()).resolves.toBe('dismissed');
    expect(useInstallStore.getState().deferred).toBeNull();
  });
});

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const PIXEL_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';
const MAC_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';

describe('isIos', () => {
  it.each([
    [{ userAgent: IPHONE_UA, platform: 'iPhone', maxTouchPoints: 5 }, true],
    [{ userAgent: MAC_UA, platform: 'MacIntel', maxTouchPoints: 5 }, true], // iPadOS
    [{ userAgent: MAC_UA, platform: 'MacIntel', maxTouchPoints: 0 }, false], // a real Mac
    [{ userAgent: PIXEL_UA, platform: 'Linux armv8l', maxTouchPoints: 5 }, false],
  ])('%#', (info, expected) => {
    expect(isIos(info)).toBe(expected);
  });
});

describe('isStandalone', () => {
  const win = (matches: boolean, standalone?: boolean) => ({
    matchMedia: vi.fn(() => ({ matches }) as MediaQueryList),
    navigator: standalone === undefined ? {} : { standalone },
  });

  it('detects display-mode standalone', () => {
    expect(isStandalone(win(true))).toBe(true);
  });

  it('detects iOS home-screen apps', () => {
    expect(isStandalone(win(false, true))).toBe(true);
  });

  it('is false in a browser tab', () => {
    expect(isStandalone(win(false))).toBe(false);
    expect(isStandalone(win(false, false))).toBe(false);
  });
});
