import { devices, type Page } from '@playwright/test';
import { app, expect, test } from './fixtures';

declare global {
  interface Window {
    __installPrompts?: number;
  }
}

/** Dispatches a synthetic `beforeinstallprompt` like Chromium does when the app is installable. */
async function offerInstall(page: Page, outcome: 'accepted' | 'dismissed') {
  await page.evaluate((choice) => {
    window.__installPrompts = 0;
    const event = new Event('beforeinstallprompt', { cancelable: true });
    Object.assign(event, {
      prompt: () => {
        window.__installPrompts = (window.__installPrompts ?? 0) + 1;
        return Promise.resolve();
      },
      userChoice: Promise.resolve({ outcome: choice, platform: 'web' }),
    });
    window.dispatchEvent(event);
  }, outcome);
}

test.describe('install button (beforeinstallprompt)', () => {
  test('is hidden when the browser has not offered installation', async ({ page }) => {
    await page.goto(app());
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(page.getByTestId('install-button')).toHaveCount(0);
    await expect(page.getByTestId('ios-install-hint')).toHaveCount(0);
  });

  test('appears on beforeinstallprompt, prompts on click and hides after acceptance', async ({
    page,
  }) => {
    await page.goto(app());
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await offerInstall(page, 'accepted');
    const button = page.getByTestId('install-button');
    await expect(button).toBeVisible();
    await expect(button).toHaveText('Install app');
    await button.click();
    await expect(button).toHaveCount(0);
    expect(await page.evaluate(() => window.__installPrompts)).toBe(1);
  });

  test('hides after the user dismisses the browser dialog (the event is single-use)', async ({
    page,
  }) => {
    await page.goto(app());
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await offerInstall(page, 'dismissed');
    await page.getByTestId('install-button').click();
    await expect(page.getByTestId('install-button')).toHaveCount(0);
    // The browser may offer again later.
    await offerInstall(page, 'accepted');
    await expect(page.getByTestId('install-button')).toBeVisible();
  });

  test('hides when the app gets installed another way (appinstalled)', async ({ page }) => {
    await page.goto(app());
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await offerInstall(page, 'accepted');
    await expect(page.getByTestId('install-button')).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
    await expect(page.getByTestId('install-button')).toHaveCount(0);
  });

  test('is captured even when the event fires before the UI renders', async ({ page }) => {
    await page.addInitScript(() => {
      // Fire as soon as the app's listener is attached (main.tsx runs it before rendering).
      const original = window.addEventListener.bind(window);
      window.addEventListener = ((type: string, listener: EventListener, options?: unknown) => {
        original(type, listener, options as AddEventListenerOptions);
        if (type === 'beforeinstallprompt') {
          const event = new Event('beforeinstallprompt', { cancelable: true });
          Object.assign(event, {
            prompt: () => Promise.resolve(),
            userChoice: Promise.resolve({ outcome: 'accepted', platform: 'web' }),
          });
          listener(event);
        }
      }) as typeof window.addEventListener;
    });
    await page.goto(app());
    await expect(page.getByTestId('install-button')).toBeVisible();
  });
});

test.describe('iOS "Add to Home Screen" hint', () => {
  test('shows on an iPhone and stays dismissed', async ({ browser }) => {
    const context = await browser.newContext({ ...devices['iPhone 14'] });
    const page = await context.newPage();
    await page.goto(app());
    const hint = page.getByTestId('ios-install-hint');
    await expect(hint).toBeVisible();
    await expect(hint).toContainText('Add to Home Screen');
    await expect(page.getByTestId('install-button')).toHaveCount(0);
    await page.getByTestId('ios-install-hint-dismiss').click();
    await expect(hint).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(hint).toHaveCount(0);
    await context.close();
  });

  test('shows on an iPad', async ({ browser }) => {
    const context = await browser.newContext({ ...devices['iPad Pro 11'] });
    const page = await context.newPage();
    await page.goto(app());
    await expect(page.getByTestId('ios-install-hint')).toBeVisible();
    await context.close();
  });

  test('shows on iPadOS in desktop mode (Mac user agent with touch)', async ({ browser }) => {
    const context = await browser.newContext({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
      hasTouch: true,
    });
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'platform', { configurable: true, get: () => 'MacIntel' });
      Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, get: () => 5 });
    });
    const page = await context.newPage();
    await page.goto(app());
    await expect(page.getByTestId('ios-install-hint')).toBeVisible();
    await context.close();
  });

  test('is not shown on a real Mac', async ({ browser }) => {
    const context = await browser.newContext({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
    });
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'platform', { configurable: true, get: () => 'MacIntel' });
      Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, get: () => 0 });
    });
    const page = await context.newPage();
    await page.goto(app());
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(page.getByTestId('ios-install-hint')).toHaveCount(0);
    await context.close();
  });

  test('is in Dutch when the UI is Dutch', async ({ browser }) => {
    const context = await browser.newContext({ ...devices['iPhone 14'], locale: 'nl-NL' });
    const page = await context.newPage();
    await page.goto(app());
    await expect(page.getByTestId('ios-install-hint')).toContainText('Zet op beginscherm');
    await context.close();
  });

  test('is not shown when already running as a home-screen app', async ({ browser }) => {
    const context = await browser.newContext({ ...devices['iPhone 14'] });
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
    });
    const page = await context.newPage();
    await page.goto(app());
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(page.getByTestId('ios-install-hint')).toHaveCount(0);
    await context.close();
  });
});
