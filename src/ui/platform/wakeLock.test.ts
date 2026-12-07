import { describe, expect, it, vi } from 'vitest';
import { createWakeLock, type WakeLockEnv } from './wakeLock';

/** A fake WakeLockSentinel with a working 'release' event. */
class FakeSentinel extends EventTarget {
  released = false;
  releaseError: Error | null = null;
  release = vi.fn(() => {
    if (this.releaseError) return Promise.reject(this.releaseError);
    this.released = true;
    this.dispatchEvent(new Event('release'));
    return Promise.resolve();
  });
  /** What the browser does when the page is hidden. */
  systemRelease() {
    this.released = true;
    this.dispatchEvent(new Event('release'));
  }
}

function setup(options: { supported?: boolean; visible?: boolean } = {}) {
  const { supported = true } = options;
  let visibility: DocumentVisibilityState = options.visible === false ? 'hidden' : 'visible';
  const doc = new EventTarget() as EventTarget & { visibilityState: DocumentVisibilityState };
  Object.defineProperty(doc, 'visibilityState', { get: () => visibility });
  const sentinels: FakeSentinel[] = [];
  const request = vi.fn((type: 'screen') => {
    expect(type).toBe('screen');
    const sentinel = new FakeSentinel();
    sentinels.push(sentinel);
    return Promise.resolve(sentinel);
  });
  const env: WakeLockEnv = {
    navigator: supported ? { wakeLock: { request } } : {},
    document: doc,
  };
  const setVisible = (visible: boolean) => {
    visibility = visible ? 'visible' : 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
  };
  return { env, request, sentinels, setVisible };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('createWakeLock', () => {
  it('reports unsupported and never throws when the API is missing', async () => {
    const { env } = setup({ supported: false });
    const lock = createWakeLock(env);
    expect(lock.supported).toBe(false);
    expect(lock.state).toBe('unsupported');
    await lock.enable();
    await lock.disable();
    expect(lock.state).toBe('unsupported');
  });

  it('treats a wakeLock object without request() as unsupported', () => {
    const { env } = setup();
    const lock = createWakeLock({ ...env, navigator: { wakeLock: {} as never } });
    expect(lock.supported).toBe(false);
  });

  it('requests a screen lock on enable', async () => {
    const { env, request } = setup();
    const lock = createWakeLock(env);
    expect(lock.state).toBe('inactive');
    await lock.enable();
    expect(request).toHaveBeenCalledTimes(1);
    expect(lock.state).toBe('active');
  });

  it('does not request twice while active or while a request is pending', async () => {
    const { env, request } = setup();
    const lock = createWakeLock(env);
    const first = lock.enable();
    const second = lock.enable();
    await Promise.all([first, second]);
    await lock.enable();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('re-acquires after the browser releases it when the page becomes visible again', async () => {
    const { env, request, sentinels, setVisible } = setup();
    const lock = createWakeLock(env);
    await lock.enable();
    setVisible(false);
    sentinels[0]?.systemRelease();
    expect(lock.state).toBe('inactive');
    setVisible(true);
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
    expect(lock.state).toBe('active');
  });

  it('ignores visibilitychange to hidden', async () => {
    const { env, request, setVisible } = setup();
    const lock = createWakeLock(env);
    await lock.enable();
    setVisible(false);
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('waits for visibility when enabled in a hidden page', async () => {
    const { env, request, setVisible } = setup({ visible: false });
    const lock = createWakeLock(env);
    await lock.enable();
    expect(request).not.toHaveBeenCalled();
    setVisible(true);
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('reports error when the request is refused, and retries on the next visibility change', async () => {
    const { env, request, setVisible } = setup();
    request.mockRejectedValueOnce(new DOMException('battery saver', 'NotAllowedError'));
    const lock = createWakeLock(env);
    await expect(lock.enable()).resolves.toBeUndefined();
    expect(lock.state).toBe('error');
    setVisible(true);
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
    expect(lock.state).toBe('active');
  });

  it('releases on disable and stops re-acquiring', async () => {
    const { env, request, sentinels, setVisible } = setup();
    const lock = createWakeLock(env);
    await lock.enable();
    await lock.disable();
    expect(sentinels[0]?.release).toHaveBeenCalledTimes(1);
    expect(lock.state).toBe('inactive');
    setVisible(true);
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('releases a lock that arrives after disable', async () => {
    const { env, sentinels } = setup();
    const lock = createWakeLock(env);
    const enabling = lock.enable();
    await lock.disable();
    await enabling;
    expect(sentinels[0]?.release).toHaveBeenCalledTimes(1);
    expect(lock.state).toBe('inactive');
  });

  it('swallows errors from release()', async () => {
    const { env, sentinels } = setup();
    const lock = createWakeLock(env);
    await lock.enable();
    (sentinels[0] as FakeSentinel).releaseError = new Error('already released');
    await expect(lock.disable()).resolves.toBeUndefined();
    expect(lock.state).toBe('inactive');
  });

  it('ignores release events from a lock it no longer holds', async () => {
    const { env, sentinels } = setup();
    const lock = createWakeLock(env);
    await lock.enable();
    await lock.disable();
    await lock.enable();
    expect(lock.state).toBe('active');
    sentinels[0]?.systemRelease();
    expect(lock.state).toBe('active');
  });

  it('notifies subscribers of changes until they unsubscribe', async () => {
    const { env } = setup();
    const lock = createWakeLock(env);
    const listener = vi.fn();
    const unsubscribe = lock.subscribe(listener);
    await lock.enable();
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    await lock.disable();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('can be disabled without ever being enabled', async () => {
    const { env } = setup();
    const lock = createWakeLock(env);
    await lock.disable();
    expect(lock.state).toBe('inactive');
  });
});
