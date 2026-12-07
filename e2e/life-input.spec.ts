import { expect, test } from './fixtures';
import {
  center,
  pausedClock,
  historyTexts,
  life,
  localUp,
  newGame,
  pending,
  seat,
  tap,
  waitCommitted,
} from './game';

/** Commit delay (src/core/input/batch.ts) and hold timing (src/core/input/gestures.ts). */
const COMMIT_DELAY = 1200;
const HOLD_DELAY = 450;
const HOLD_INTERVAL = 400;
const SWIPE_STEP = 28;

test.describe('tap ±1', () => {
  test('tapping − and + changes life by one', async ({ page }) => {
    await newGame(page, { players: 2, life: 20 });
    await tap(page, 1, 'minus');
    await expect(life(page, 1)).toHaveText('19');
    await tap(page, 1, 'plus', 2);
    await expect(life(page, 1)).toHaveText('21');
    await tap(page, 2, 'minus');
    await expect(life(page, 2)).toHaveText('19');
  });

  test('keyboard: Enter/Space ±1, arrows ±1, Page up/down ±10', async ({ page }) => {
    await newGame(page, { players: 2, life: 40 });
    const plus = page.getByTestId('seat-1-plus');
    await plus.focus();
    await page.keyboard.press('Enter');
    await expect(life(page, 1)).toHaveText('41');
    await page.keyboard.press('Space');
    await expect(life(page, 1)).toHaveText('42');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(life(page, 1)).toHaveText('39');
    await page.keyboard.press('PageDown');
    await expect(life(page, 1)).toHaveText('29');
    await page.keyboard.press('PageUp');
    await page.keyboard.press('ArrowUp');
    await expect(life(page, 1)).toHaveText('40');
  });
});

test.describe('pending delta bubble and batching', () => {
  test('the bubble appears, accumulates and commits once as a single event', async ({ page }) => {
    await pausedClock(page);
    await newGame(page, { players: 4, life: 40 });
    await expect(pending(page, 1)).toHaveCount(0);

    await tap(page, 1, 'minus');
    await expect(pending(page, 1)).toHaveText('−1');
    await tap(page, 1, 'minus', 4);
    await expect(pending(page, 1)).toHaveText('−5');
    await tap(page, 1, 'plus');
    await expect(pending(page, 1)).toHaveText('−4');
    await expect(life(page, 1)).toHaveText('36');

    // Still pending just before the pause ends …
    await page.clock.runFor(COMMIT_DELAY - 100);
    await expect(pending(page, 1)).toHaveText('−4');
    // … another tap restarts the pause.
    await tap(page, 1, 'minus');
    await page.clock.runFor(COMMIT_DELAY - 100);
    await expect(pending(page, 1)).toHaveText('−5');
    await page.clock.runFor(100);
    await expect(pending(page, 1)).toHaveCount(0);
    await expect(life(page, 1)).toHaveText('35');

    // One batched history line, not seven.
    expect(await historyTexts(page)).toEqual([
      'Player 1 lost 5 life (now 35)',
      'Game started: 4 players, 40 life',
    ]);
  });

  test('a gain shows a plus bubble; each seat batches separately', async ({ page }) => {
    await pausedClock(page);
    await newGame(page, { players: 3, life: 30 });
    await tap(page, 2, 'plus', 3);
    await tap(page, 3, 'minus', 2);
    await expect(pending(page, 2)).toHaveText('+3');
    await expect(pending(page, 3)).toHaveText('−2');
    await page.clock.runFor(COMMIT_DELAY);
    await waitCommitted(page);
    expect(await historyTexts(page)).toEqual([
      'Player 3 lost 2 life (now 28)',
      'Player 2 gained 3 life (now 33)',
      'Game started: 3 players, 30 life',
    ]);
  });

  test('taps that cancel out leave no history line', async ({ page }) => {
    await pausedClock(page);
    await newGame(page, { players: 2 });
    await tap(page, 1, 'plus');
    await tap(page, 1, 'minus');
    await page.clock.runFor(COMMIT_DELAY);
    await waitCommitted(page);
    await expect(life(page, 1)).toHaveText('40');
    expect(await historyTexts(page)).toEqual(['Game started: 2 players, 40 life']);
  });

  test('opening the history commits pending input straight away', async ({ page }) => {
    await pausedClock(page);
    await newGame(page, { players: 2 });
    await tap(page, 2, 'minus', 2);
    expect(await historyTexts(page)).toEqual([
      'Player 2 lost 2 life (now 38)',
      'Game started: 2 players, 40 life',
    ]);
  });
});

test.describe('hold for ±10 with repeat', () => {
  test('holding + adds 10 after the delay and 10 more per interval', async ({ page }) => {
    await pausedClock(page);
    await newGame(page, { players: 2, life: 40 });
    const plus = await center(page.getByTestId('seat-1-plus'));
    await page.mouse.move(plus.x, plus.y);
    await page.mouse.down();
    await page.clock.runFor(HOLD_DELAY - 50);
    await expect(life(page, 1)).toHaveText('40');
    await page.clock.runFor(50);
    await expect(life(page, 1)).toHaveText('50');
    await expect(pending(page, 1)).toHaveText('+10');
    await page.clock.runFor(HOLD_INTERVAL);
    await expect(pending(page, 1)).toHaveText('+20');
    await page.clock.runFor(HOLD_INTERVAL * 2);
    await expect(pending(page, 1)).toHaveText('+40');
    await page.mouse.up();
    // Releasing after a hold does not add a tap's +1.
    await expect(life(page, 1)).toHaveText('80');
    await page.clock.runFor(COMMIT_DELAY);
    await waitCommitted(page);
    expect(await historyTexts(page)).toEqual([
      'Player 1 gained 40 life (now 80)',
      'Game started: 2 players, 40 life',
    ]);
  });

  test('holding − subtracts 10s; a short press is still a tap', async ({ page }) => {
    await pausedClock(page);
    await newGame(page, { players: 2, life: 40 });
    const minus = await center(page.getByTestId('seat-2-minus'));
    await page.mouse.move(minus.x, minus.y);
    await page.mouse.down();
    await page.clock.runFor(HOLD_DELAY - 1);
    await page.mouse.up();
    await expect(life(page, 2)).toHaveText('39');

    await page.mouse.down();
    await page.clock.runFor(HOLD_DELAY + HOLD_INTERVAL);
    await page.mouse.up();
    await expect(life(page, 2)).toHaveText('19');
    await expect(pending(page, 2)).toHaveText('−21');
    // No more repeats after release.
    await page.clock.runFor(HOLD_INTERVAL * 3);
    await expect(life(page, 2)).toHaveText('19');
  });
});

test.describe('swipe and wheel', () => {
  test('swiping up gains and down loses life, in each seat’s own direction', async ({ page }) => {
    await newGame(page, { players: 4, life: 40 });
    for (const n of [1, 2, 3, 4]) {
      const tile = seat(page, n);
      const rotation = Number(await tile.getAttribute('data-rotation'));
      const up = localUp(rotation);
      const start = await center(tile);
      const distance = SWIPE_STEP * 3 + 10;

      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x + up.x * distance, start.y + up.y * distance, { steps: 8 });
      await page.mouse.up();
      await expect(life(page, n)).toHaveText('43');

      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x - up.x * distance * 2, start.y - up.y * distance * 2, {
        steps: 12,
      });
      // Back and forth within one swipe nets out.
      await page.mouse.move(start.x - up.x * distance, start.y - up.y * distance, { steps: 4 });
      await page.mouse.up();
      await expect(life(page, n)).toHaveText('40');
    }
  });

  test('a short drag is neither a swipe nor a tap', async ({ page }) => {
    await newGame(page, { players: 2 });
    const start = await center(page.getByTestId('seat-1-plus'));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x, start.y + 20, { steps: 4 });
    await page.mouse.up();
    // 20 px: past the 12 px slop (no tap) but under one 28 px step.
    await expect(life(page, 1)).toHaveText('40');
  });

  test('scrolling the wheel over a seat changes its life', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Phones have no wheel (Chromium mobile emulation drops wheel events).');
    await newGame(page, { players: 2, life: 20 });
    const c = await center(seat(page, 1));
    await page.mouse.move(c.x, c.y);
    await page.mouse.wheel(0, -100);
    await expect(life(page, 1)).toHaveText('21');
    await page.mouse.wheel(0, -100);
    await page.mouse.wheel(0, 300);
    await expect(life(page, 1)).toHaveText('19');
    // Small trackpad deltas add up.
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 25);
    await expect(life(page, 1)).toHaveText('18');
    await expect(life(page, 2)).toHaveText('20');
  });
});
