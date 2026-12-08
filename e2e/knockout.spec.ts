import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
  changeCounter,
  commanderDamage,
  historyTexts,
  koPrompt,
  life,
  lifeChange,
  newGame,
  openPanel,
  pausedClock,
  setAutoConfirm,
  waitSaved,
} from './game';

const ko = (page: Page, n: number) => page.getByTestId(`seat-${n}-ko`);

test.describe('knockout suggestions', () => {
  test('life at 0 asks; ✓ knocks the player out with KO order and cause', async ({ page }) => {
    await pausedClock(page);
    await newGame(page, { players: 3, life: 20, names: ['Anna', 'Bas', 'Kim'] });
    await lifeChange(page, 2, -19);
    await expect(koPrompt(page, 2)).toHaveCount(0);
    await lifeChange(page, 2, -1);
    await expect(koPrompt(page, 2)).toBeVisible();
    await expect(koPrompt(page, 2)).toHaveAttribute('data-cause', 'life');
    await expect(page.getByTestId('seat-2-ko-reason')).toHaveText('0 life');
    await page.getByTestId('seat-2-ko-yes').click();
    await expect(koPrompt(page, 2)).toHaveCount(0);
    await expect(ko(page, 2)).toHaveText('Out · #1');
    await expect(ko(page, 2)).toHaveAttribute('data-cause', 'life');
    await expect(page.getByTestId('seat-2-ko-cause')).toHaveText('no life left');
    await expect(page.getByTestId('seat-2-minus')).toBeDisabled();
    await expect(page.getByTestId('seat-2-open')).toHaveCount(0);
    expect((await historyTexts(page))[0]).toBe('Bas is out: no life left (#1)');
  });

  test('10 poison asks with cause poison (9 does not)', async ({ page }) => {
    await pausedClock(page);
    await newGame(page, { players: 3 });
    await changeCounter(page, 1, 'panel-counter-poison', 9);
    await expect(koPrompt(page, 1)).toHaveCount(0);
    await changeCounter(page, 1, 'panel-counter-poison', 1);
    await expect(koPrompt(page, 1)).toHaveAttribute('data-cause', 'poison');
    await expect(page.getByTestId('seat-1-ko-reason')).toHaveText('10 poison');
    await page.getByTestId('seat-1-ko-yes').click();
    await expect(page.getByTestId('seat-1-ko-cause')).toHaveText('10 poison');
  });

  test('21 commander damage asks with the attacker (20 does not)', async ({ page }) => {
    await pausedClock(page);
    await newGame(page, { players: 3, life: 30, names: ['Anna', 'Bas', 'Kim'] });
    await commanderDamage(page, 3, 1, 20);
    await expect(koPrompt(page, 3)).toHaveCount(0);
    await commanderDamage(page, 3, 1, 1);
    await expect(koPrompt(page, 3)).toHaveAttribute('data-cause', 'commander');
    await page.getByTestId('seat-3-ko-yes').click();
    await expect(page.getByTestId('seat-3-ko-cause')).toHaveText('21 commander damage from Anna');
  });

  test('"Not yet" dismisses until the condition changes again', async ({ page }) => {
    await pausedClock(page);
    await newGame(page, { players: 3, life: 5 });
    await lifeChange(page, 1, -5);
    await page.getByTestId('seat-1-ko-no').click();
    await expect(koPrompt(page, 1)).toHaveCount(0);
    // Other seats changing does not bring it back, nor does time passing.
    await lifeChange(page, 2, -1);
    await page.clock.runFor(10_000);
    await expect(koPrompt(page, 1)).toHaveCount(0);
    // Still dismissed after a reload.
    await waitSaved(page);
    await page.reload();
    await expect(life(page, 1)).toHaveText('0');
    await expect(koPrompt(page, 1)).toHaveCount(0);
    // Losing more life asks again.
    await lifeChange(page, 1, -1);
    await expect(koPrompt(page, 1)).toBeVisible();
    // Back above 0 and down to the same value asks again too.
    await page.getByTestId('seat-1-ko-no').click();
    await lifeChange(page, 1, 2);
    await expect(koPrompt(page, 1)).toHaveCount(0);
    await lifeChange(page, 1, -2);
    await expect(koPrompt(page, 1)).toBeVisible();
  });

  test('timeout: after 3 seconds the prompt calms down and still waits for an answer', async ({
    page,
  }) => {
    await pausedClock(page);
    await newGame(page, { players: 2, life: 1 });
    await lifeChange(page, 2, -1);
    await expect(koPrompt(page, 2)).toHaveAttribute('data-state', 'asking');
    await expect(page.getByTestId('seat-2-ko-countdown')).toHaveCount(0);
    await page.clock.runFor(2900);
    await expect(koPrompt(page, 2)).toHaveAttribute('data-state', 'asking');
    await page.clock.runFor(200);
    await expect(koPrompt(page, 2)).toHaveAttribute('data-state', 'waiting');
    await page.clock.runFor(60_000);
    // Nothing happens by itself: the player is still in until someone answers.
    await expect(ko(page, 2)).toHaveCount(0);
    await page.getByTestId('seat-2-ko-yes').click();
    await expect(ko(page, 2)).toBeVisible();
  });

  test('auto-confirm: the countdown knocks out after 3 seconds; "Not yet" stops it', async ({
    page,
  }) => {
    await pausedClock(page);
    await newGame(page, { players: 3, life: 1 });
    await setAutoConfirm(page, true);
    await lifeChange(page, 1, -1);
    await expect(page.getByTestId('seat-1-ko-countdown')).toHaveText('Confirms in 3 s');
    await page.clock.runFor(1000);
    await expect(page.getByTestId('seat-1-ko-countdown')).toHaveText('Confirms in 2 s');
    await page.getByTestId('seat-1-ko-no').click();
    await page.clock.runFor(5000);
    await expect(ko(page, 1)).toHaveCount(0);
    await lifeChange(page, 3, -1);
    await expect(koPrompt(page, 3)).toBeVisible();
    await page.clock.runFor(3000);
    await expect(ko(page, 3)).toHaveText('Out · #1');
    // The setting is a device setting: it survives a reload and shows in Settings.
    await waitSaved(page);
    await page.reload();
    await page.getByTestId('game-menu').click();
    await page.getByTestId('nav-settings').click();
    await expect(page.getByTestId('settings-autoconfirm')).toBeChecked();
    await page.getByTestId('settings-autoconfirm').uncheck();
    await page.goBack();
    await page.getByTestId('game-table').click();
    await expect(page.getByTestId('table-autoconfirm')).not.toBeChecked();
  });

  test('concede from the seat panel (with a cancel first)', async ({ page }) => {
    await newGame(page, { players: 3, names: ['Anna', 'Bas', 'Kim'] });
    const panel = await openPanel(page, 1);
    await panel.getByTestId('panel-concede').click();
    await expect(panel.getByTestId('panel-concede-ask')).toHaveText(/Does Anna concede\?/);
    await panel.getByTestId('panel-concede-no').click();
    await panel.getByTestId('panel-concede').click();
    await panel.getByTestId('panel-concede-yes').click();
    await expect(page.getByTestId('seat-panel')).toHaveCount(0);
    await expect(ko(page, 1)).toHaveAttribute('data-cause', 'concede');
    await expect(page.getByTestId('seat-1-ko-cause')).toHaveText('conceded');
  });

  test('undo of a knockout revives without asking again; the revive button too', async ({
    page,
  }) => {
    await pausedClock(page);
    await newGame(page, { players: 3, life: 2 });
    await lifeChange(page, 1, -2);
    await page.getByTestId('seat-1-ko-yes').click();
    await expect(ko(page, 1)).toBeVisible();
    await page.getByTestId('game-undo').click();
    await expect(ko(page, 1)).toHaveCount(0);
    await expect(life(page, 1)).toHaveText('0');
    await page.clock.runFor(5000);
    await expect(koPrompt(page, 1)).toHaveCount(0);
    // Knock out again by hand (concede) and bring back with the button.
    const panel = await openPanel(page, 2);
    await panel.getByTestId('panel-concede').click();
    await panel.getByTestId('panel-concede-yes').click();
    await page.getByTestId('seat-2-revive').click();
    await expect(ko(page, 2)).toHaveCount(0);
    await expect(page.getByTestId('seat-2-open')).toBeVisible();
    expect((await historyTexts(page)).slice(0, 3)).toEqual([
      'Player 2 is back in the game',
      'Player 2 is out: conceded (#1)',
      'Undid: Player 1 is out: no life left (#1)',
    ]);
  });

  test('KO order and knockouts survive a reload', async ({ page }) => {
    await pausedClock(page);
    await newGame(page, { players: 4, life: 1 });
    await lifeChange(page, 3, -1);
    await page.getByTestId('seat-3-ko-yes').click();
    await lifeChange(page, 1, -1);
    await page.getByTestId('seat-1-ko-yes').click();
    await waitSaved(page);
    await page.reload();
    await expect(ko(page, 3)).toHaveText('Out · #1');
    await expect(ko(page, 1)).toHaveText('Out · #2');
  });
});

test.describe('last player standing', () => {
  test('ends the game and shows the winner', async ({ page }) => {
    await pausedClock(page);
    await newGame(page, { players: 3, life: 1, names: ['Anna', 'Bas', 'Kim'] });
    await lifeChange(page, 1, -1);
    await page.getByTestId('seat-1-ko-yes').click();
    await expect(page.getByTestId('ko-end')).toHaveCount(0);
    await lifeChange(page, 3, -1);
    await page.getByTestId('seat-3-ko-yes').click();
    await expect(page.getByTestId('ko-end-text')).toHaveText(
      'Bas is the last player standing. End the game?',
    );
    await page.getByTestId('ko-end-yes').click();
    await expect(page.getByTestId('game-screen')).toHaveAttribute('data-phase', 'ended');
    await expect(page.getByTestId('game-over-result')).toHaveText('Bas wins!');
    await page.getByTestId('game-over-history').click();
    await expect(page.getByTestId('history-entry-text').first()).toHaveText(
      'Game over: Bas is the last player standing',
    );
  });

  test('"Not yet" keeps playing; undoing the end does not end it again', async ({ page }) => {
    await pausedClock(page);
    await newGame(page, { players: 2, life: 1 });
    await lifeChange(page, 2, -1);
    await page.getByTestId('seat-2-ko-yes').click();
    await page.getByTestId('ko-end-no').click();
    await expect(page.getByTestId('ko-end')).toHaveCount(0);
    await expect(page.getByTestId('game-screen')).toHaveAttribute('data-phase', 'playing');
    // Undoing the knockout and confirming it again asks again.
    await page.getByTestId('game-undo').click();
    await expect(ko(page, 2)).toHaveCount(0);
    await lifeChange(page, 2, -1);
    await page.getByTestId('seat-2-ko-yes').click();
    await page.getByTestId('ko-end-yes').click();
    await expect(page.getByTestId('game-over-result')).toHaveText('Player 1 wins!');
    await page.getByTestId('game-over-reopen').click();
    await expect(page.getByTestId('game-screen')).toHaveAttribute('data-phase', 'playing');
    await page.clock.runFor(5000);
    await expect(page.getByTestId('ko-end')).toHaveCount(0);
  });

  test('auto-confirm ends the game after the countdown', async ({ page }) => {
    await pausedClock(page);
    await newGame(page, { players: 2, life: 1 });
    await setAutoConfirm(page, true);
    await lifeChange(page, 1, -1);
    await page.clock.runFor(3000);
    await expect(ko(page, 1)).toBeVisible();
    await expect(page.getByTestId('ko-end-countdown')).toHaveText('Confirms in 3 s');
    await page.clock.runFor(3000);
    await expect(page.getByTestId('game-over-result')).toHaveText('Player 2 wins!');
  });
});
