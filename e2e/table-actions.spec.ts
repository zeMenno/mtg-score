import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { closePanel, historyTexts, lives, newGame, openPanel, step, waitSaved } from './game';

async function actionForm(page: Page, caster: number): Promise<Locator> {
  const panel = await openPanel(page, caster, 'attack');
  await expect(panel.getByTestId('action-form')).toBeVisible();
  return panel;
}

/** Sets the amount (starts at 1). */
async function amount(panel: Locator, value: number) {
  await step(panel, 'action-amount', 'plus', value - 1);
  await expect(panel.getByTestId('action-amount-value')).toHaveText(String(value));
}

test.describe('table actions', () => {
  test('each opponent loses X, one undo reverts all of it', async ({ page }) => {
    await newGame(page, { players: 4, names: ['Anna', 'Bas', 'Kim', 'Lou'] });
    const panel = await actionForm(page, 2);
    await expect(panel.getByTestId('action-kind-eachOpponent')).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await amount(panel, 3);
    await expect(panel.getByTestId('action-preview')).toHaveText(
      'Life after: Anna 37, Kim 37, Lou 37',
    );
    await panel.getByTestId('action-do').click();
    await closePanel(page);
    expect(await lives(page, 4)).toEqual([37, 40, 37, 37]);
    expect((await historyTexts(page))[0]).toBe(
      'Bas: each opponent loses 3 (Anna −3, Kim −3, Lou −3)',
    );
    await page.getByTestId('game-undo').click();
    expect(await lives(page, 4)).toEqual([40, 40, 40, 40]);
  });

  test('drain: the caster gains the total actually lost; knocked-out targets count for nothing', async ({
    page,
  }) => {
    await newGame(page, { players: 4, names: ['Anna', 'Bas', 'Kim', 'Lou'] });
    // Kim concedes first.
    const kim = await openPanel(page, 3);
    await kim.getByTestId('panel-concede').click();
    await kim.getByTestId('panel-concede-yes').click();
    const panel = await actionForm(page, 1);
    await panel.getByTestId('action-kind-drain').click();
    await amount(panel, 2);
    await expect(panel.getByTestId('action-preview')).toHaveText(
      'Life after: Anna 44, Bas 38, Lou 38',
    );
    await panel.getByTestId('action-do').click();
    await closePanel(page);
    const all = await lives(page, 4);
    expect([all[0], all[1], all[3]]).toEqual([44, 38, 38]);
    expect(all[2]).toBe(40);
    expect((await historyTexts(page))[0]).toBe(
      'Anna drained 2 from each opponent and gained 4 (Anna +4, Bas −2, Lou −2)',
    );
    await page.getByTestId('game-undo').click();
    const back = await lives(page, 4);
    expect([back[0], back[1], back[3]]).toEqual([40, 40, 40]);
  });

  test('lifelink: chosen targets take X, the caster gains the damage dealt', async ({ page }) => {
    await newGame(page, { players: 3, names: ['Anna', 'Bas', 'Kim'] });
    const panel = await actionForm(page, 3);
    await panel.getByTestId('action-kind-lifelink').click();
    await expect(panel.getByTestId('action-do')).toBeDisabled();
    await expect(panel.getByTestId('action-preview')).toHaveText(
      'Pick at least one player still in the game.',
    );
    await amount(panel, 4);
    await panel.getByTestId('action-target-1').check();
    await panel.getByTestId('action-target-2').check();
    await expect(panel.getByTestId('action-preview')).toHaveText(
      'Life after: Anna 36, Bas 36, Kim 48',
    );
    await panel.getByTestId('action-do').click();
    // Targets are cleared after the action.
    await expect(panel.getByTestId('action-target-1')).not.toBeChecked();
    await closePanel(page);
    expect(await lives(page, 3)).toEqual([36, 36, 48]);
    expect((await historyTexts(page))[0]).toBe(
      'Kim dealt 4 lifelink damage to Anna, Bas and gained 8 (Anna −4, Bas −4, Kim +8)',
    );
  });

  test('group damage hits only the chosen players (the caster may choose itself)', async ({
    page,
  }) => {
    await newGame(page, { players: 4 });
    const panel = await actionForm(page, 1);
    await panel.getByTestId('action-kind-group').click();
    await amount(panel, 2);
    await panel.getByTestId('action-target-1').check();
    await panel.getByTestId('action-target-4').check();
    await panel.getByTestId('action-do').click();
    await closePanel(page);
    expect(await lives(page, 4)).toEqual([38, 40, 40, 38]);
    await page.getByTestId('game-undo').click();
    expect(await lives(page, 4)).toEqual([40, 40, 40, 40]);
  });

  test('pending panel changes are applied together with the action; reload keeps it', async ({
    page,
  }) => {
    await newGame(page, { players: 2 });
    const panel = await openPanel(page, 1, 'attack');
    await step(panel, 'panel-attack-2', 'plus', 2);
    await amount(panel, 5);
    await panel.getByTestId('action-do').click();
    await expect(panel.getByTestId('panel-pending')).toHaveAttribute('data-count', '0');
    await closePanel(page);
    expect(await lives(page, 2)).toEqual([40, 33]);
    await waitSaved(page);
    await page.reload();
    expect(await lives(page, 2)).toEqual([40, 33]);
  });
});
