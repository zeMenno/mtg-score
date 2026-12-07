/**
 * P1 exit criteria as e2e: a 4-player 40-life game survives a forced reload (and closing and
 * reopening the page) with identical state; undo works across 100 events back to the start.
 * Plus resuming from the home screen and ending a game.
 */
import type { Page } from '@playwright/test';
import { app, expect, test } from './fixtures';
import {
  historyTexts,
  life,
  lives,
  newGame,
  openMenu,
  pausedClock,
  tap,
  waitCommitted,
  waitSaved,
} from './game';

const COMMIT_DELAY = 1200;
const NAMES = ['Anna', 'Bas', 'Kim', 'Menno'];

/** Everything a player can see about the game. */
async function snapshot(page: Page) {
  return {
    lives: await lives(page, 4),
    names: await page.locator('[data-testid$="-name"][data-testid^="seat-"]').allTextContents(),
    rotations: await page
      .locator('[data-testid^="seat-"][data-facing]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-rotation'))),
    seq: await page.getByTestId('game-screen').getAttribute('data-seq'),
    history: await historyTexts(page),
  };
}

async function playSomeTurns(page: Page) {
  await tap(page, 1, 'minus', 7);
  await tap(page, 2, 'minus', 3);
  await waitCommitted(page);
  await tap(page, 3, 'plus', 2);
  await waitCommitted(page);
  await page.getByTestId('game-undo').click();
  await tap(page, 4, 'minus', 12);
  await waitCommitted(page);
  await tap(page, 1, 'minus', 1);
  await waitCommitted(page);
}

test.describe('exit criteria', () => {
  test('a 4-player 40-life game survives a forced reload mid-game', async ({ page }) => {
    await newGame(page, { players: 4, life: 40, names: NAMES });
    await playSomeTurns(page);
    await waitSaved(page);
    const before = await snapshot(page);
    expect(before.lives).toEqual([32, 37, 40, 28]);

    await page.reload();
    await expect(page.getByTestId('game-screen')).toBeVisible();
    expect(await snapshot(page)).toEqual(before);

    // Keeps working after the reload, and survives a second one.
    await tap(page, 2, 'minus', 2);
    await waitCommitted(page);
    await waitSaved(page);
    const second = await snapshot(page);
    await page.reload();
    expect(await snapshot(page)).toEqual(second);
    expect(second.lives).toEqual([32, 35, 40, 28]);
  });

  test('survives closing the page and opening the app again', async ({ page, context }) => {
    await newGame(page, { players: 4, life: 40, names: NAMES });
    await playSomeTurns(page);
    await waitSaved(page);
    const before = await snapshot(page);
    await page.close();

    const reopened = await context.newPage();
    await reopened.goto(app());
    await expect(reopened.getByTestId('home-resume')).toBeVisible();
    await reopened.getByTestId('home-resume-continue').click();
    await expect(reopened.getByTestId('game-screen')).toBeVisible();
    expect(await snapshot(reopened)).toEqual(before);
  });

  test('pending input is saved when the page is hidden (app switch, screen lock)', async ({
    page,
  }) => {
    await newGame(page, { players: 4, life: 40 });
    await tap(page, 3, 'minus', 4);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitCommitted(page);
    await waitSaved(page);
    await page.reload();
    await expect(life(page, 3)).toHaveText('36');
  });

  test('undo works across 100 events back to the start, also after a reload', async ({ page }) => {
    test.setTimeout(120_000);
    await pausedClock(page);
    await newGame(page, { players: 4, life: 40, names: NAMES });
    const screen = page.getByTestId('game-screen');
    const startSeq = Number(await screen.getAttribute('data-seq'));

    // 100 separate life changes (each committed after the pause), cycling the seats.
    for (let i = 0; i < 100; i++) {
      await tap(page, (i % 4) + 1, i % 5 === 0 ? 'plus' : 'minus');
      await page.clock.runFor(COMMIT_DELAY);
    }
    await expect(screen).toHaveAttribute('data-seq', String(startSeq + 100));
    // 25 changes per seat: 5 gains and 20 losses each → 40 + 5 − 20 = 25.
    expect(await lives(page, 4)).toEqual([25, 25, 25, 25]);
    await waitSaved(page);

    // Reload in the middle: snapshots (every 50 events) restore the same state.
    await page.reload();
    expect(await lives(page, 4)).toEqual([25, 25, 25, 25]);

    const undo = page.getByTestId('game-undo');
    for (let i = 0; i < 100; i++) {
      await expect(undo).toBeEnabled();
      await undo.click();
    }
    await expect(screen).toHaveAttribute('data-seq', String(startSeq + 200));
    expect(await lives(page, 4)).toEqual([40, 40, 40, 40]);
    await expect(undo).toBeDisabled();
    await waitSaved(page);

    await page.reload();
    expect(await lives(page, 4)).toEqual([40, 40, 40, 40]);
    await expect(page.getByTestId('game-undo')).toBeDisabled();
    const history = await historyTexts(page);
    expect(history).toHaveLength(201);
    expect(history.filter((line) => line.startsWith('Undid: '))).toHaveLength(100);
    expect(history.at(-1)).toBe('Game started: 4 players, 40 life');
  });
});

test.describe('resume and end', () => {
  test('home offers to continue the game in progress', async ({ page }) => {
    await newGame(page, { players: 3, life: 30, names: ['Anna', '', 'Kim'] });
    await tap(page, 2, 'minus', 5);
    const menu = await openMenu(page);
    await menu.getByTestId('nav-home').click();
    const resume = page.getByTestId('home-resume');
    await expect(resume).toBeVisible();
    await expect(page.getByTestId('home-resume-summary')).toHaveText(
      '3 players · 30 starting life',
    );
    await expect(page.getByTestId('home-resume-names')).toHaveText('Anna · Player 2 · Kim');

    await page.reload();
    await page.getByTestId('home-resume-continue').click();
    await expect(page).toHaveURL(app('game'));
    expect(await lives(page, 3)).toEqual([30, 25, 30]);
  });

  test('no resume card on a fresh device; /game without a game goes to the setup', async ({
    page,
  }) => {
    await page.goto(app());
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(page.getByTestId('home-resume')).toHaveCount(0);
    await page.goto(app('game'));
    await expect(page.getByTestId('setup-screen')).toBeVisible();
    await expect(page).toHaveURL(app('new'));
  });

  test('end the game with a winner; undo reopens it', async ({ page }) => {
    await newGame(page, { players: 3, names: ['Anna', 'Bas', 'Kim'] });
    await tap(page, 1, 'minus', 2);
    const menu = await openMenu(page);
    await menu.getByTestId('menu-end-game').click();
    const dialog = page.getByTestId('end-dialog');
    await expect(dialog.getByTestId('end-winner-none')).toBeChecked();
    // Changing your mind keeps the game going.
    await dialog.getByTestId('end-cancel').click();
    await expect(page.getByTestId('game-screen')).toHaveAttribute('data-phase', 'playing');

    await (await openMenu(page)).getByTestId('menu-end-game').click();
    await page.getByTestId('end-winner-2').check();
    await page.getByTestId('end-confirm').click();
    const over = page.getByTestId('game-over');
    await expect(over).toBeVisible();
    await expect(page.getByTestId('game-over-result')).toHaveText('Bas wins!');
    await expect(page.getByTestId('game-screen')).toHaveAttribute('data-phase', 'ended');
    // The pending taps were committed before the end; life input is off now.
    await expect(life(page, 1)).toHaveText('38');
    await expect(page.getByTestId('seat-1-minus')).toBeDisabled();

    await page.getByTestId('game-over-history').click();
    await expect(page.getByTestId('history-entry').first()).toContainText('Game over: Bas wins');
    await page.getByTestId('history-close').click();

    // Survives a reload as ended; home shows no resume card.
    await waitSaved(page);
    await page.reload();
    await expect(page.getByTestId('game-over')).toBeVisible();
    await page.getByTestId('game-over-reopen').click();
    await expect(page.getByTestId('game-over')).toHaveCount(0);
    await expect(page.getByTestId('game-screen')).toHaveAttribute('data-phase', 'playing');
    await tap(page, 1, 'minus');
    await expect(life(page, 1)).toHaveText('37');
  });

  test('end without a winner, then start a new game from the end screen', async ({ page }) => {
    await newGame(page, { players: 2 });
    await (await openMenu(page)).getByTestId('menu-end-game').click();
    await page.getByTestId('end-confirm').click();
    await expect(page.getByTestId('game-over-result')).toHaveText('The game has ended.');
    await page.getByTestId('game-over-home').click();
    await expect(page.getByTestId('home-resume')).toHaveCount(0);
    await page.goBack();
    await page.getByTestId('game-over-new').click();
    await expect(page.getByTestId('setup-screen')).toBeVisible();
    // A finished game is not "in progress".
    await expect(page.getByTestId('setup-replace-warning')).toHaveCount(0);
  });
});
