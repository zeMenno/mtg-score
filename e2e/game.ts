/**
 * Helpers for game e2e tests: start a game through the real setup screen, read the board, wait
 * for IndexedDB writes.
 */
import type { Locator, Page } from '@playwright/test';
import { app, expect } from './fixtures';

export type NewGameOptions = {
  players?: number;
  /** 20 / 30 / 40, or a string typed into the custom field. */
  life?: number | string;
  names?: readonly string[];
};

/** Opens the setup from the home screen (no 404 deep link), fills it in and starts. */
export async function newGame(page: Page, options: NewGameOptions = {}): Promise<void> {
  await page.goto(app());
  await page.getByTestId('home-new-game').click();
  await expect(page.getByTestId('setup-screen')).toBeVisible();
  await fillSetup(page, options);
  await page.getByTestId('setup-start').click();
  await expect(page.getByTestId('game-screen')).toBeVisible();
  await expect(page).toHaveURL(app('game'));
}

export async function fillSetup(page: Page, options: NewGameOptions): Promise<void> {
  if (options.players !== undefined) {
    await page.getByTestId(`setup-count-${options.players}`).click();
  }
  if (typeof options.life === 'number' && [20, 30, 40].includes(options.life)) {
    await page.getByTestId(`setup-life-${options.life}`).click();
  } else if (options.life !== undefined) {
    await page.getByTestId('setup-life-custom').click();
    await page.getByTestId('setup-life-custom-input').fill(String(options.life));
  }
  for (const [i, name] of (options.names ?? []).entries()) {
    await page.getByTestId(`setup-seat-${i + 1}-name`).fill(name);
  }
}

export const seat = (page: Page, n: number): Locator => page.getByTestId(`seat-${n}`);
export const life = (page: Page, n: number): Locator => page.getByTestId(`seat-${n}-life`);
export const pending = (page: Page, n: number): Locator => page.getByTestId(`seat-${n}-pending`);

/** Life totals of seats 1…count as numbers. */
export async function lives(page: Page, count: number): Promise<number[]> {
  const out: number[] = [];
  for (let n = 1; n <= count; n++) out.push(Number(await life(page, n).textContent()));
  return out;
}

/** Waits until no delta bubble is showing (every batch committed). */
export async function waitCommitted(page: Page): Promise<void> {
  await expect(page.locator('[data-testid$="-pending"]')).toHaveCount(0);
}

/** Waits until every committed event (and the seat arrangement) is in IndexedDB. */
export async function waitSaved(page: Page): Promise<void> {
  const screen = page.getByTestId('game-screen');
  await expect
    .poll(async () => {
      const seq = await screen.getAttribute('data-seq');
      const saved = await screen.getAttribute('data-saved-seq');
      const writing = await screen.getAttribute('data-writing');
      return seq !== null && seq === saved && writing === '0';
    })
    .toBe(true);
}

/** Taps − or + `times` times on a seat. */
export async function tap(page: Page, n: number, zone: 'plus' | 'minus', times = 1): Promise<void> {
  const button = page.getByTestId(`seat-${n}-${zone}`);
  for (let i = 0; i < times; i++) await button.click();
}

export async function openHistory(page: Page): Promise<Locator> {
  await page.getByTestId('game-history').click();
  const panel = page.getByTestId('history-panel');
  await expect(panel).toBeVisible();
  return panel;
}

/** History lines, newest first. */
export async function historyTexts(page: Page): Promise<string[]> {
  const panel = await openHistory(page);
  const texts = await panel.getByTestId('history-entry-text').allTextContents();
  await page.getByTestId('history-close').click();
  await expect(panel).toBeHidden();
  return texts;
}

export async function openMenu(page: Page): Promise<Locator> {
  await page.getByTestId('game-menu').click();
  const panel = page.getByTestId('game-menu-panel');
  await expect(panel).toBeVisible();
  return panel;
}

/** Centre of an element in page coordinates. */
export async function center(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('element has no box');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Screen direction of the seat's own "up" for a CSS rotation (degrees clockwise). */
export function localUp(rotation: number): { x: number; y: number } {
  const rad = (rotation * Math.PI) / 180;
  return { x: Math.round(Math.sin(rad)), y: Math.round(-Math.cos(rad)) };
}

/** Rotation from an element's computed transform matrix, degrees in [0, 360). */
export async function computedRotation(locator: Locator): Promise<number> {
  const transform = await locator.evaluate((el) => getComputedStyle(el).transform);
  const match = /matrix\(([^)]+)\)/.exec(transform);
  if (match === null) return 0;
  const [a, b] = (match[1] as string).split(',').map(Number) as [number, number];
  const deg = Math.round((Math.atan2(b, a) * 180) / Math.PI);
  return ((deg % 360) + 360) % 360;
}

/**
 * Fake timers with time standing still: only `page.clock.runFor` moves it, so delays such as
 * the commit pause and hold-to-repeat are exact.
 */
export async function pausedClock(page: Page): Promise<void> {
  const start = new Date('2026-12-07T20:00:00Z').getTime();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + 1000);
}
