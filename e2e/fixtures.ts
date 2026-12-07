import { test as base, expect, type Page } from '@playwright/test';

export { expect };

/** Base path of the app, as on GitHub Pages. */
export const BASE = '/mtg-score/';

/** URL path for an in-app route: app('r/123456') → '/mtg-score/r/123456'. */
export function app(path = ''): string {
  return BASE + path.replace(/^\/+/, '');
}

export type ConsoleLog = { type: string; text: string; url: string | undefined };

type Fixtures = {
  /** Console errors/warnings and uncaught page errors collected during the test. */
  consoleLog: ConsoleLog[];
};

/**
 * Every test fails on an uncaught exception in the page. Console messages are recorded for tests
 * that assert on them (`expectNoConsoleErrors`).
 */
export const test = base.extend<Fixtures>({
  consoleLog: [
    async ({ page }, use) => {
      const log: ConsoleLog[] = [];
      const pageErrors: Error[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error' || message.type() === 'warning') {
          log.push({ type: message.type(), text: message.text(), url: message.location().url });
        }
      });
      page.on('pageerror', (error) => pageErrors.push(error));
      await use(log);
      expect(pageErrors, 'uncaught errors in the page').toEqual([]);
    },
    { auto: true },
  ],
});

export function expectNoConsoleErrors(log: ConsoleLog[]): void {
  expect(log.filter((entry) => entry.type === 'error')).toEqual([]);
}

/** Waits until a service worker controls the page (precache finished, clients claimed). */
export async function waitForServiceWorker(page: Page): Promise<void> {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, {
    timeout: 20_000,
  });
}
