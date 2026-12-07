import type { Page } from '@playwright/test';
import { app, expect, expectNoConsoleErrors, test } from './fixtures';

declare global {
  interface Window {
    __wakeLock: { requests: number; releases: number; types: string[] };
    __setVisibility: (state: 'visible' | 'hidden') => void;
    __fullscreenCalls: number;
  }
}

/**
 * Starts a game through the home and setup screens and opens the board menu, where the wake lock
 * status is shown. (A first-visit deep link is served by 404.html, which Chromium logs as a
 * failed resource; console-error tests must avoid that.)
 */
async function openGameFromHome(page: Page) {
  await page.goto(app());
  await page.getByTestId('home-new-game').click();
  await page.getByTestId('setup-start').click();
  await expect(page.getByTestId('game-screen')).toBeVisible();
  await page.getByTestId('game-menu').click();
  await expect(page.getByTestId('game-menu-panel')).toBeVisible();
}

/**
 * Replaces navigator.wakeLock with a recording fake and makes document.visibilityState
 * controllable, emulating what browsers do: hiding the page releases the lock.
 */
async function stubWakeLock(page: Page, options: { reject?: boolean } = {}) {
  await page.addInitScript((reject) => {
    const sentinels: (EventTarget & { released: boolean })[] = [];
    window.__wakeLock = { requests: 0, releases: 0, types: [] };
    const release = (s: EventTarget & { released: boolean }) => {
      if (s.released) return;
      s.released = true;
      window.__wakeLock.releases++;
      s.dispatchEvent(new Event('release'));
    };
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request(type: string) {
          window.__wakeLock.requests++;
          window.__wakeLock.types.push(type);
          if (reject) return Promise.reject(new DOMException('Battery saver', 'NotAllowedError'));
          const sentinel = Object.assign(new EventTarget(), {
            released: false,
            type,
            release() {
              release(sentinel);
              return Promise.resolve();
            },
          });
          sentinels.push(sentinel);
          return Promise.resolve(sentinel);
        },
      },
    });
    let visibility: 'visible' | 'hidden' = 'visible';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => visibility === 'hidden',
    });
    window.__setVisibility = (state) => {
      visibility = state;
      if (state === 'hidden') sentinels.forEach(release);
      document.dispatchEvent(new Event('visibilitychange'));
    };
  }, options.reject ?? false);
}

const wakeLockStats = (page: Page) => page.evaluate(() => ({ ...window.__wakeLock }));

test.describe('wake lock', () => {
  test('requests a screen lock on the game screen', async ({ page }) => {
    await stubWakeLock(page);
    await openGameFromHome(page);
    const status = page.getByTestId('wakelock-status');
    await expect(status).toHaveAttribute('data-state', 'active');
    await expect(status).toHaveText('Screen stays on');
    expect(await wakeLockStats(page)).toEqual({ requests: 1, releases: 0, types: ['screen'] });
  });

  test('re-requests the lock when the page becomes visible again', async ({ page }) => {
    await stubWakeLock(page);
    await openGameFromHome(page);
    const status = page.getByTestId('wakelock-status');
    await expect(status).toHaveAttribute('data-state', 'active');

    await page.evaluate(() => window.__setVisibility('hidden'));
    await expect(status).toHaveAttribute('data-state', 'inactive');
    expect((await wakeLockStats(page)).requests).toBe(1);

    await page.evaluate(() => window.__setVisibility('visible'));
    await expect(status).toHaveAttribute('data-state', 'active');
    expect(await wakeLockStats(page)).toMatchObject({ requests: 2, releases: 1 });

    // And again, for a long game with many screen-offs.
    await page.evaluate(() => window.__setVisibility('hidden'));
    await page.evaluate(() => window.__setVisibility('visible'));
    await expect.poll(async () => (await wakeLockStats(page)).requests).toBe(3);
    await expect(status).toHaveAttribute('data-state', 'active');
  });

  test('releases the lock when leaving the game screen', async ({ page }) => {
    await stubWakeLock(page);
    await openGameFromHome(page);
    await expect(page.getByTestId('wakelock-status')).toHaveAttribute('data-state', 'active');
    await page.getByTestId('nav-home').click();
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect.poll(async () => (await wakeLockStats(page)).releases).toBe(1);
    // Becoming visible again outside the game does not grab a new lock.
    await page.evaluate(() => window.__setVisibility('visible'));
    expect((await wakeLockStats(page)).requests).toBe(1);
  });

  test('does not request a lock outside the game', async ({ page }) => {
    await stubWakeLock(page);
    await page.goto(app());
    await page.getByTestId('nav-settings').click();
    await expect(page.getByTestId('settings-screen')).toBeVisible();
    // Not on the setup screen either.
    await page.getByTestId('nav-home').click();
    await page.getByTestId('home-new-game').click();
    await expect(page.getByTestId('setup-screen')).toBeVisible();
    expect((await wakeLockStats(page)).requests).toBe(0);
  });

  test('releases the lock when the game ends and takes it again when reopened', async ({
    page,
  }) => {
    await stubWakeLock(page);
    await openGameFromHome(page);
    await expect(page.getByTestId('wakelock-status')).toHaveAttribute('data-state', 'active');
    await page.getByTestId('menu-end-game').click();
    await page.getByTestId('end-confirm').click();
    await expect.poll(async () => (await wakeLockStats(page)).releases).toBe(1);
    await page.getByTestId('game-over-reopen').click();
    await expect.poll(async () => (await wakeLockStats(page)).requests).toBe(2);
  });

  test('fails gracefully when the API is missing', async ({ page, consoleLog }) => {
    await page.addInitScript(() => {
      Reflect.deleteProperty(Navigator.prototype, 'wakeLock');
    });
    await openGameFromHome(page);
    const status = page.getByTestId('wakelock-status');
    await expect(status).toHaveAttribute('data-state', 'unsupported');
    await expect(status).toHaveText("This browser can't keep the screen on");
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.getByTestId('game-screen')).toBeVisible();
    expectNoConsoleErrors(consoleLog);
  });

  test('fails gracefully when the browser refuses the lock, and retries on return', async ({
    page,
    consoleLog,
  }) => {
    await stubWakeLock(page, { reject: true });
    await openGameFromHome(page);
    const status = page.getByTestId('wakelock-status');
    await expect(status).toHaveAttribute('data-state', 'error');
    await page.evaluate(() => window.__setVisibility('visible'));
    await expect.poll(async () => (await wakeLockStats(page)).requests).toBe(2);
    expectNoConsoleErrors(consoleLog);
  });
});

test.describe('fullscreen', () => {
  test('the toggle calls requestFullscreen and exits again', async ({ page }) => {
    await page.addInitScript(() => {
      window.__fullscreenCalls = 0;
      // eslint-disable-next-line @typescript-eslint/unbound-method -- re-bound with .call below
      const original = Element.prototype.requestFullscreen;
      Element.prototype.requestFullscreen = function (this: Element, options?: FullscreenOptions) {
        window.__fullscreenCalls++;
        return original.call(this, options);
      };
    });
    await page.goto(app());
    const toggle = page.getByTestId('fullscreen-toggle');
    await expect(toggle).toHaveAccessibleName('Enter fullscreen');
    await toggle.click();
    expect(await page.evaluate(() => window.__fullscreenCalls)).toBe(1);
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(toggle).toHaveAccessibleName('Exit fullscreen');
    expect(await page.evaluate(() => document.fullscreenElement?.tagName)).toBe('HTML');

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => document.fullscreenElement)).toBeNull();
  });

  test('the toggle is available on every screen', async ({ page }) => {
    for (const path of ['', 'new', 'settings', 'r/123456']) {
      await page.goto(app(path));
      await expect(page.getByTestId('fullscreen-toggle')).toBeVisible();
    }
    // On the board it lives in the game menu.
    await openGameFromHome(page);
    await expect(page.getByTestId('fullscreen-toggle')).toBeVisible();
  });

  test('is hidden where the Fullscreen API is unavailable (iPhone Safari)', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Document.prototype, 'fullscreenEnabled', {
        configurable: true,
        get: () => false,
      });
    });
    await page.goto(app());
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(page.getByTestId('fullscreen-toggle')).toHaveCount(0);
  });

  test('a refused request leaves the app usable', async ({ page, consoleLog }) => {
    await page.addInitScript(() => {
      Element.prototype.requestFullscreen = () =>
        Promise.reject(new TypeError('Permissions check failed'));
    });
    await page.goto(app());
    const toggle = page.getByTestId('fullscreen-toggle');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expectNoConsoleErrors(consoleLog);
  });
});
