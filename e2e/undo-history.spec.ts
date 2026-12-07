import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
  historyTexts,
  life,
  lives,
  newGame,
  openHistory,
  pausedClock,
  pending,
  tap,
  waitCommitted,
} from './game';

const COMMIT_DELAY = 1200;

/** Makes one committed life change (taps, then the pause passes on the paused clock). */
async function change(page: Page, seat: number, zone: 'plus' | 'minus', times = 1) {
  await tap(page, seat, zone, times);
  await page.clock.runFor(COMMIT_DELAY);
  await waitCommitted(page);
}

const entry = (page: Page, text: string, kind = 'life') =>
  page.locator(`[data-testid="history-entry"][data-kind="${kind}"]`).filter({ hasText: text });

test.describe('undo', () => {
  test('nothing to undo at the start', async ({ page }) => {
    await newGame(page, { players: 2 });
    await expect(page.getByTestId('game-undo')).toBeDisabled();
  });

  test('undo one change', async ({ page }) => {
    await pausedClock(page);
    await newGame(page, { players: 2 });
    await change(page, 1, 'minus', 3);
    await expect(life(page, 1)).toHaveText('37');
    await page.getByTestId('game-undo').click();
    await expect(life(page, 1)).toHaveText('40');
    await expect(page.getByTestId('game-undo')).toBeDisabled();
    expect(await historyTexts(page)).toEqual([
      'Undid: Player 1 lost 3 life (now 40)',
      'Player 1 lost 3 life (now 37)',
      'Game started: 2 players, 40 life',
    ]);
  });

  test('undo many changes, newest first, across seats', async ({ page }) => {
    await pausedClock(page);
    await newGame(page, { players: 3, life: 20 });
    await change(page, 1, 'minus', 2);
    await change(page, 2, 'plus', 1);
    await change(page, 3, 'minus', 5);
    await change(page, 1, 'minus', 1);
    expect(await lives(page, 3)).toEqual([17, 21, 15]);
    const undo = page.getByTestId('game-undo');
    await undo.click();
    expect(await lives(page, 3)).toEqual([18, 21, 15]);
    await undo.click();
    expect(await lives(page, 3)).toEqual([18, 21, 20]);
    await undo.click();
    await undo.click();
    expect(await lives(page, 3)).toEqual([20, 20, 20]);
    await expect(undo).toBeDisabled();
  });

  test('undo while a change is pending discards just the pending input', async ({ page }) => {
    await pausedClock(page);
    await newGame(page, { players: 2 });
    await change(page, 1, 'minus', 2);
    await tap(page, 1, 'minus', 4);
    await expect(pending(page, 1)).toHaveText('−4');
    await page.getByTestId('game-undo').click();
    await expect(pending(page, 1)).toHaveCount(0);
    await expect(life(page, 1)).toHaveText('38');
    await page.clock.runFor(COMMIT_DELAY * 2);
    await expect(life(page, 1)).toHaveText('38');
    expect(await historyTexts(page)).toEqual([
      'Player 1 lost 2 life (now 38)',
      'Game started: 2 players, 40 life',
    ]);
  });
});

test.describe('history', () => {
  test('lists changes in plain language, newest first, with an empty state', async ({ page }) => {
    await pausedClock(page);
    await newGame(page, { players: 2, names: ['Anna', 'Menno'] });
    const panel = await openHistory(page);
    await expect(panel.getByTestId('history-empty')).toHaveText('No changes yet.');
    await page.getByTestId('history-close').click();

    await change(page, 1, 'minus', 1);
    await change(page, 2, 'plus', 3);
    expect(await historyTexts(page)).toEqual([
      'Menno gained 3 life (now 43)',
      'Anna lost 1 life (now 39)',
      'Game started: 2 players, 40 life',
    ]);
  });

  test('tap an older entry to revert it; later changes stay', async ({ page }) => {
    await pausedClock(page);
    await newGame(page, { players: 2, names: ['Anna', 'Bas'] });
    await change(page, 1, 'minus', 5);
    await change(page, 2, 'minus', 2);
    await change(page, 1, 'minus', 1);
    expect(await lives(page, 2)).toEqual([34, 38]);

    await openHistory(page);
    const target = entry(page, 'Anna lost 5 life');
    await target.getByRole('button').first().click();
    await expect(target.getByTestId('history-confirm')).toContainText('Undo this change?');
    // "Keep" closes the question without changing anything.
    await target.getByTestId('history-confirm-cancel').click();
    await expect(page.getByTestId('history-confirm')).toHaveCount(0);
    await target.getByRole('button').first().click();
    await target.getByTestId('history-confirm-revert').click();

    await expect(target).toHaveAttribute('data-active', 'false');
    await expect(target.getByTestId('history-entry-undone')).toHaveText('Undone');
    await expect(page.getByTestId('history-entry').first()).toContainText(
      'Undid: Anna lost 5 life (now 39)',
    );
    // The undone line cannot be undone again; setup cannot be undone at all.
    await expect(target.getByRole('button').first()).toBeDisabled();
    await expect(entry(page, 'Game started', 'started').getByRole('button')).toBeDisabled();
    await page.getByTestId('history-close').click();
    expect(await lives(page, 2)).toEqual([39, 38]);
  });

  test('redo: reverting an undo line re-applies the change', async ({ page }) => {
    await pausedClock(page);
    await newGame(page, { players: 2 });
    await change(page, 2, 'minus', 4);
    await page.getByTestId('game-undo').click();
    await expect(life(page, 2)).toHaveText('40');

    await openHistory(page);
    const undoLine = entry(page, 'Undid: Player 2 lost 4 life', 'revert');
    await undoLine.getByRole('button').first().click();
    await expect(undoLine.getByTestId('history-confirm')).toContainText('Redo this change?');
    await undoLine.getByTestId('history-confirm-revert').click();
    await expect(page.getByTestId('history-entry').first()).toContainText(
      'Redid: Player 2 lost 4 life (now 36)',
    );
    await page.getByTestId('history-close').click();
    await expect(life(page, 2)).toHaveText('36');
    // And plain undo takes it away again.
    await page.getByTestId('game-undo').click();
    await expect(life(page, 2)).toHaveText('40');
  });

  test('the history dialog closes with Escape and returns focus', async ({ page }) => {
    await newGame(page, { players: 2 });
    const button = page.getByTestId('game-history');
    await button.click();
    await expect(page.getByTestId('history-panel')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('history-panel')).toHaveCount(0);
    await expect(button).toBeFocused();
  });
});
