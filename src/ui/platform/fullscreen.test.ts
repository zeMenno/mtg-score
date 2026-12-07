import { describe, expect, it, vi } from 'vitest';
import {
  isFullscreen,
  isFullscreenSupported,
  toggleFullscreen,
  type FullscreenDoc,
} from './fullscreen';

function fakeDoc(options: { enabled?: boolean; request?: boolean; fail?: boolean } = {}) {
  const { enabled = true, request = true, fail = false } = options;
  const element = {} as Element;
  const doc = {
    fullscreenEnabled: enabled,
    fullscreenElement: null as Element | null,
    documentElement: {} as HTMLElement,
    exitFullscreen: vi.fn(() => {
      doc.fullscreenElement = null;
      return Promise.resolve();
    }),
  };
  const requestFullscreen = vi.fn((_options?: FullscreenOptions) => {
    if (fail) return Promise.reject(new TypeError('denied'));
    doc.fullscreenElement = element;
    return Promise.resolve();
  });
  if (request) doc.documentElement.requestFullscreen = requestFullscreen;
  return Object.assign(doc as typeof doc & FullscreenDoc, { requestFullscreen });
}

describe('fullscreen', () => {
  it('detects support', () => {
    expect(isFullscreenSupported(fakeDoc())).toBe(true);
    expect(isFullscreenSupported(fakeDoc({ enabled: false }))).toBe(false);
    expect(isFullscreenSupported(fakeDoc({ request: false }))).toBe(false);
  });

  it('toggles in and out', async () => {
    const doc = fakeDoc();
    expect(isFullscreen(doc)).toBe(false);
    await expect(toggleFullscreen(doc)).resolves.toBe(true);
    expect(doc.requestFullscreen).toHaveBeenCalledWith({ navigationUI: 'hide' });
    await expect(toggleFullscreen(doc)).resolves.toBe(false);
    expect(doc.exitFullscreen).toHaveBeenCalledTimes(1);
  });

  it('keeps the current state when the request is denied', async () => {
    await expect(toggleFullscreen(fakeDoc({ fail: true }))).resolves.toBe(false);
  });

  it('defaults to the real document (jsdom: unsupported)', async () => {
    expect(isFullscreenSupported()).toBe(false);
    expect(isFullscreen()).toBe(false);
    await expect(toggleFullscreen()).resolves.toBe(false);
  });
});
