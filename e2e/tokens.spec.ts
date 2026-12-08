import { expect, test } from './fixtures';
import {
  closePanel,
  closeTable,
  historyTexts,
  newGame,
  openPanel,
  openTable,
  waitSaved,
} from './game';

test.describe('Monarch and Initiative', () => {
  for (const token of ['monarch', 'initiative'] as const) {
    test(`${token}: take, move, remove from the seat panel; one holder at a time`, async ({
      page,
    }) => {
      await newGame(page, { players: 3, names: ['Anna', 'Bas', 'Kim'] });
      let panel = await openPanel(page, 1, 'tokens');
      await expect(panel.getByTestId(`panel-${token}-status`)).toHaveText('Nobody');
      await panel.getByTestId(`panel-${token}-take`).click();
      await expect(panel.getByTestId(`panel-${token}-status`)).toHaveText('Anna has it');
      await closePanel(page);
      await expect(page.getByTestId(`seat-1-chip-${token}`)).toBeVisible();
      panel = await openPanel(page, 3, 'tokens');
      await expect(panel.getByTestId(`panel-${token}-status`)).toHaveText('Anna has it');
      await panel.getByTestId(`panel-${token}-take`).click();
      await closePanel(page);
      await expect(page.getByTestId(`seat-3-chip-${token}`)).toBeVisible();
      await expect(page.getByTestId(`seat-1-chip-${token}`)).toHaveCount(0);
      panel = await openPanel(page, 3, 'tokens');
      await panel.getByTestId(`panel-${token}-remove`).click();
      await closePanel(page);
      await expect(page.locator(`[data-testid$="-chip-${token}"]`)).toHaveCount(0);
      // Undo walks it back: Kim, then Anna.
      await page.getByTestId('game-undo').click();
      await expect(page.getByTestId(`seat-3-chip-${token}`)).toBeVisible();
      await page.getByTestId('game-undo').click();
      await expect(page.getByTestId(`seat-1-chip-${token}`)).toBeVisible();
      await expect(page.getByTestId(`seat-3-chip-${token}`)).toHaveCount(0);
    });

    test(`${token}: move and remove from the table panel`, async ({ page }) => {
      await newGame(page, { players: 3, names: ['Anna', 'Bas', 'Kim'] });
      const table = await openTable(page);
      await table.getByTestId(`table-${token}-2`).check();
      await expect(table.getByTestId(`table-${token}-2`)).toBeChecked();
      await table.getByTestId(`table-${token}-3`).check();
      await closeTable(page);
      await expect(page.getByTestId(`seat-3-chip-${token}`)).toBeVisible();
      const again = await openTable(page);
      await again.getByTestId(`table-${token}-none`).check();
      await closeTable(page);
      await expect(page.locator(`[data-testid$="-chip-${token}"]`)).toHaveCount(0);
      const text = (await historyTexts(page)).slice(0, 3);
      expect(text).toEqual(
        token === 'monarch'
          ? ['Nobody is the monarch', 'Kim became the monarch', 'Bas became the monarch']
          : ['Nobody has the initiative', 'Kim took the initiative', 'Bas took the initiative'],
      );
    });
  }
});

test.describe('day and night', () => {
  test('starts as neither, toggles, shows on the board, undoes', async ({ page }) => {
    await newGame(page, { players: 2 });
    await expect(page.getByTestId('board-daynight')).toHaveCount(0);
    const table = await openTable(page);
    await expect(table.getByTestId('table-daynight-status')).toHaveAttribute('data-state', 'none');
    await table.getByTestId('table-day').click();
    await expect(table.getByTestId('table-daynight-status')).toHaveAttribute('data-state', 'day');
    await expect(table.getByTestId('table-day')).toBeDisabled();
    await table.getByTestId('table-night').click();
    await expect(table.getByTestId('table-daynight-status')).toHaveAttribute('data-state', 'night');
    await closeTable(page);
    await expect(page.getByTestId('board-daynight')).toHaveAttribute('data-state', 'night');
    await page.getByTestId('game-undo').click();
    await expect(page.getByTestId('board-daynight')).toHaveAttribute('data-state', 'day');
    await page.getByTestId('game-undo').click();
    await expect(page.getByTestId('board-daynight')).toHaveCount(0);
  });
});

test.describe("City's Blessing and speed", () => {
  test("City's Blessing is per seat and can be removed as a correction", async ({ page }) => {
    await newGame(page, { players: 2, names: ['Anna', 'Bas'] });
    let panel = await openPanel(page, 2, 'tokens');
    await panel.getByTestId('panel-blessing-get').click();
    await expect(panel.getByTestId('panel-blessing-status')).toHaveAttribute('data-state', 'true');
    await closePanel(page);
    await expect(page.getByTestId('seat-2-chip-blessing')).toBeVisible();
    await expect(page.getByTestId('seat-1-chip-blessing')).toHaveCount(0);
    panel = await openPanel(page, 2, 'tokens');
    await panel.getByTestId('panel-blessing-remove').click();
    await closePanel(page);
    await expect(page.getByTestId('seat-2-chip-blessing')).toHaveCount(0);
    expect((await historyTexts(page)).slice(0, 2)).toEqual([
      "Bas's City's Blessing was removed",
      "Bas got the City's Blessing",
    ]);
  });

  test('speed goes up to 4, can be lowered as a correction, and undone', async ({ page }) => {
    await newGame(page, { players: 2, names: ['Anna', 'Bas'] });
    const panel = await openPanel(page, 1, 'tokens');
    await expect(panel.getByTestId('panel-speed-down')).toBeDisabled();
    for (let speed = 1; speed <= 4; speed++) {
      await panel.getByTestId('panel-speed-up').click();
      await expect(panel.getByTestId('panel-speed-value')).toHaveText(String(speed));
    }
    await expect(panel.getByTestId('panel-speed-up')).toBeDisabled();
    await panel.getByTestId('panel-speed-down').click();
    await expect(panel.getByTestId('panel-speed-value')).toHaveText('3');
    await closePanel(page);
    await expect(page.getByTestId('seat-1-chip-speed')).toHaveText('Speed 3');
    await page.getByTestId('game-undo').click();
    await expect(page.getByTestId('seat-1-chip-speed')).toHaveText('Speed 4');
    expect((await historyTexts(page)).slice(1, 3)).toEqual([
      "Anna's speed: 4 → 3",
      "Anna's speed: 3 → 4",
    ]);
  });

  test('tokens survive a reload', async ({ page }) => {
    await newGame(page, { players: 3 });
    const panel = await openPanel(page, 2, 'tokens');
    await panel.getByTestId('panel-monarch-take').click();
    await panel.getByTestId('panel-initiative-take').click();
    await panel.getByTestId('panel-blessing-get').click();
    await panel.getByTestId('panel-speed-up').click();
    await closePanel(page);
    const table = await openTable(page);
    await table.getByTestId('table-night').click();
    await closeTable(page);
    await waitSaved(page);
    await page.reload();
    for (const chip of ['monarch', 'initiative', 'blessing', 'speed']) {
      await expect(page.getByTestId(`seat-2-chip-${chip}`)).toBeVisible();
    }
    await expect(page.getByTestId('board-daynight')).toHaveAttribute('data-state', 'night');
  });
});
