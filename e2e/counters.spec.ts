import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { closePanel, historyTexts, newGame, openPanel, step, waitSaved } from './game';

const BASIC = [
  ['poison', 'Poison'],
  ['energy', 'Energy'],
  ['experience', 'Experience'],
  ['rad', 'Rad'],
  ['tickets', 'Tickets'],
  ['storm', 'Storm'],
] as const;

const MANA = [
  ['W', 'White mana'],
  ['U', 'Blue mana'],
  ['B', 'Black mana'],
  ['R', 'Red mana'],
  ['G', 'Green mana'],
  ['C', 'Colourless mana'],
] as const;

const customRow = (page: Page, name: string) =>
  page.locator(`[data-testid="panel-custom-row"][data-name="${name}"]`);

test.describe('counters drawer', () => {
  test('every built-in counter goes up and down and shows on the seat', async ({ page }) => {
    await newGame(page, { players: 2 });
    const panel = await openPanel(page, 1, 'counters');
    for (const [key] of BASIC) {
      await step(panel, `panel-counter-${key}`, 'plus', 3);
      await step(panel, `panel-counter-${key}`, 'minus', 1);
      await expect(panel.getByTestId(`panel-counter-${key}-value`)).toHaveText('2');
    }
    await closePanel(page);
    for (const [key, label] of BASIC) {
      await expect(page.getByTestId(`seat-1-chip-${key}`)).toHaveText(`${label}: 2`);
      await expect(page.getByTestId(`seat-2-chip-${key}`)).toHaveCount(0);
    }
    // Counters never go below 0.
    const again = await openPanel(page, 1, 'counters');
    await step(again, 'panel-counter-poison', 'minus', 2);
    await expect(again.getByTestId('panel-counter-poison-minus')).toBeDisabled();
    await closePanel(page);
    await expect(page.getByTestId('seat-1-chip-poison')).toHaveCount(0);
    expect((await historyTexts(page))[0]).toBe('Player 1: −2 Poison (now 0)');
  });

  test('mana pool: each colour', async ({ page }) => {
    await newGame(page, { players: 2 });
    const panel = await openPanel(page, 2, 'counters');
    for (const [i, [color]] of MANA.entries()) {
      await step(panel, `panel-counter-mana-${color}`, 'plus', i + 1);
    }
    await closePanel(page);
    for (const [i, [color, label]] of MANA.entries()) {
      await expect(page.getByTestId(`seat-2-chip-mana-${color}`)).toHaveText(`${label}: ${i + 1}`);
    }
    // Spend some: one change per colour, then undo restores the last one.
    const spend = await openPanel(page, 2, 'counters');
    await step(spend, 'panel-counter-mana-G', 'minus', 5);
    await closePanel(page);
    await expect(page.getByTestId('seat-2-chip-mana-G')).toHaveCount(0);
    await page.getByTestId('game-undo').click();
    await expect(page.getByTestId('seat-2-chip-mana-G')).toHaveText('Green mana: 5');
  });

  test('custom counters: create, count, rename, remove, undo the removal', async ({ page }) => {
    await newGame(page, { players: 2, names: ['Anna', 'Bas'] });
    const panel = await openPanel(page, 1, 'counters');
    // An empty name is refused.
    await panel.getByTestId('panel-custom-new').fill('   ');
    await panel.getByTestId('panel-custom-add').click();
    await expect(panel.getByTestId('panel-custom-error')).toHaveText('Use 1–24 characters.');
    await panel.getByTestId('panel-custom-new').fill('Clue');
    await panel.getByTestId('panel-custom-add').click();
    await expect(panel.getByTestId('panel-custom-error')).toHaveCount(0);
    await expect(panel.getByTestId('panel-custom-new')).toHaveValue('');
    await panel.getByTestId('panel-custom-new').fill('Treasure');
    await panel.getByTestId('panel-custom-new').press('Enter');
    await expect(panel.getByTestId('panel-custom-row')).toHaveCount(2);
    const clue = customRow(page, 'Clue');
    await clue.locator('[data-testid$="-plus"]').click();
    await clue.locator('[data-testid$="-plus"]').click();
    await panel.getByTestId('panel-apply').click();
    await expect(clue.locator('[data-testid$="-value"]')).toHaveText('2');
    // Rename (cancel first, then save).
    await clue.getByTestId('panel-custom-rename').click();
    await panel.getByTestId('panel-custom-cancel').click();
    await customRow(page, 'Clue').getByTestId('panel-custom-rename').click();
    await panel.getByTestId('panel-custom-name').fill('Food');
    await panel.getByTestId('panel-custom-save').click();
    await expect(customRow(page, 'Food')).toHaveCount(1);
    await expect(customRow(page, 'Food').locator('[data-testid$="-value"]')).toHaveText('2');
    await closePanel(page);
    await expect(page.locator('[data-testid^="seat-1-chip-custom-"]')).toHaveText('Food: 2');
    // Remove it, then undo the removal: it comes back with its value.
    await openPanel(page, 1, 'counters');
    await customRow(page, 'Food').getByTestId('panel-custom-remove').click();
    await expect(customRow(page, 'Food')).toHaveCount(0);
    await closePanel(page);
    await expect(page.locator('[data-testid^="seat-1-chip-custom-"]')).toHaveCount(0);
    expect((await historyTexts(page)).slice(0, 4)).toEqual([
      'Anna removed the counter “Food”',
      'Anna renamed “Clue” to “Food”',
      'Anna: +2 Clue (now 2)',
      'Anna added the counter “Treasure”',
    ]);
    await page.getByTestId('game-undo').click();
    await expect(page.locator('[data-testid^="seat-1-chip-custom-"]')).toHaveText('Food: 2');
  });

  test('counters survive a reload', async ({ page }) => {
    await newGame(page, { players: 2 });
    const panel = await openPanel(page, 2, 'counters');
    await step(panel, 'panel-counter-energy', 'plus', 4);
    await step(panel, 'panel-counter-mana-U', 'plus', 2);
    await panel.getByTestId('panel-custom-new').fill('Oil');
    await panel.getByTestId('panel-custom-add').click();
    await closePanel(page);
    await waitSaved(page);
    await page.reload();
    await expect(page.getByTestId('seat-2-chip-energy')).toHaveText('Energy: 4');
    await expect(page.getByTestId('seat-2-chip-mana-U')).toHaveText('Blue mana: 2');
    const after = await openPanel(page, 2, 'counters');
    await expect(customRow(page, 'Oil')).toHaveCount(1);
    await expect(after.getByTestId('panel-counter-energy-value')).toHaveText('4');
  });
});
