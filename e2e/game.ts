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

// ---- P2: seat panel, table panel, knockouts ----

export type PanelTab = 'damage' | 'attack' | 'counters' | 'tokens';

/** Opens a seat's panel (optionally on a tab) and returns it. */
export async function openPanel(page: Page, n: number, tab?: PanelTab): Promise<Locator> {
  await page.getByTestId(`seat-${n}-open`).click();
  const panel = page.getByTestId('seat-panel');
  await expect(panel).toBeVisible();
  if (tab !== undefined) await panel.getByTestId(`panel-tab-${tab}`).click();
  return panel;
}

/** Taps a stepper's − or + `times` times (test id of the stepper row). */
export async function step(
  scope: Page | Locator,
  testId: string,
  zone: 'plus' | 'minus',
  times = 1,
): Promise<void> {
  const button = scope.getByTestId(`${testId}-${zone}`);
  for (let i = 0; i < times; i++) await button.click();
}

/** Closes the seat panel (which applies pending changes) and waits until it is gone. */
export async function closePanel(page: Page): Promise<void> {
  await page.getByTestId('panel-close').click();
  await expect(page.getByTestId('seat-panel')).toHaveCount(0);
}

/** Adds commander damage from the defender's panel and closes it. */
export async function commanderDamage(
  page: Page,
  target: number,
  from: number,
  amount: number,
  commanderIdx = 0,
): Promise<void> {
  const panel = await openPanel(page, target, 'damage');
  await step(
    panel,
    `panel-dmg-${from}-${commanderIdx}`,
    amount > 0 ? 'plus' : 'minus',
    Math.abs(amount),
  );
  await closePanel(page);
}

/** Changes a counter in a seat's panel and closes it. */
export async function changeCounter(
  page: Page,
  n: number,
  testId: string,
  delta: number,
): Promise<void> {
  const panel = await openPanel(page, n, 'counters');
  await step(panel, testId, delta > 0 ? 'plus' : 'minus', Math.abs(delta));
  await closePanel(page);
}

export async function openTable(page: Page): Promise<Locator> {
  await page.getByTestId('game-table').click();
  const panel = page.getByTestId('table-panel');
  await expect(panel).toBeVisible();
  return panel;
}

export async function closeTable(page: Page): Promise<void> {
  await page.getByTestId('table-close').click();
  await expect(page.getByTestId('table-panel')).toHaveCount(0);
}

/** Commits a life change by tapping and letting the pause pass (on a paused clock). */
export async function lifeChange(page: Page, n: number, delta: number): Promise<void> {
  await tap(page, n, delta < 0 ? 'minus' : 'plus', Math.abs(delta));
  await page.clock.runFor(1200);
  await waitCommitted(page);
}

export const koPrompt = (page: Page, n: number): Locator => page.getByTestId(`seat-${n}-ko-prompt`);

/** Turns auto-confirm on or off through the table panel. */
export async function setAutoConfirm(page: Page, on: boolean): Promise<void> {
  const panel = await openTable(page);
  const box = panel.getByTestId('table-autoconfirm');
  if (on) await box.check();
  else await box.uncheck();
  await closeTable(page);
}

/** Starts a game with commanders: `commanders[i]` = seat i+1's names (two = partners). */
export async function newCommanderGame(
  page: Page,
  options: NewGameOptions & { commanders?: readonly (readonly string[])[] },
): Promise<void> {
  await page.goto(app());
  await page.getByTestId('home-new-game').click();
  await expect(page.getByTestId('setup-screen')).toBeVisible();
  await fillSetup(page, options);
  for (const [i, names] of (options.commanders ?? []).entries()) {
    const n = i + 1;
    if (names[0] !== undefined) await page.getByTestId(`setup-seat-${n}-commander`).fill(names[0]);
    if (names.length > 1) {
      await page.getByTestId(`setup-seat-${n}-partner-add`).click();
      await page.getByTestId(`setup-seat-${n}-partner`).fill(names[1] as string);
    }
  }
  await page.getByTestId('setup-start').click();
  await expect(page.getByTestId('game-screen')).toBeVisible();
}
