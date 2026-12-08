import { expect, expectNoConsoleErrors, test } from './fixtures';
import {
  closePanel,
  closeTable,
  koPrompt,
  lifeChange,
  newCommanderGame,
  openPanel,
  openTable,
  pausedClock,
  step,
} from './game';

test.describe('commander rules in Dutch', () => {
  test.use({ locale: 'nl-NL' });

  test('panel, chips, prompt, end and history render in Dutch', async ({ page }) => {
    await pausedClock(page);
    await newCommanderGame(page, {
      players: 2,
      life: 20,
      names: ['Anna', 'Bas'],
      commanders: [['Krenko'], ['Thrasios', 'Tymna']],
    });
    const panel = await openPanel(page, 1);
    await expect(panel.getByTestId('panel-tab-damage')).toHaveText('Schade');
    await expect(panel.getByTestId('panel-tab-attack')).toHaveText('Aanvallen');
    await step(panel, 'panel-dmg-2-1', 'plus', 3);
    await expect(panel.getByTestId('panel-pending')).toHaveText('1 wijziging nog niet toegepast');
    await panel.getByTestId('panel-tab-counters').click();
    await expect(panel.getByTestId('panel-counter-poison')).toContainText('Gif');
    await expect(panel.getByTestId('panel-counter-mana-U')).toContainText('Blauw mana');
    await panel.getByTestId('panel-tab-tokens').click();
    await panel.getByTestId('panel-monarch-take').click();
    await expect(panel.getByTestId('panel-monarch-status')).toHaveText('Anna heeft het');
    await closePanel(page);
    await expect(page.getByTestId('seat-1-chip-cmdr-2-1')).toHaveAttribute(
      'aria-label',
      '3 commanderschade van Tymna van Bas',
    );
    const table = await openTable(page);
    await table.getByTestId('table-day').click();
    await expect(table.getByTestId('table-daynight-status')).toHaveText('Dag');
    await closeTable(page);
    await lifeChange(page, 1, -17);
    await expect(koPrompt(page, 1)).toContainText('Anna is uit?');
    await expect(page.getByTestId('seat-1-ko-no')).toHaveText('Nog niet');
    await page.getByTestId('seat-1-ko-yes').click();
    await expect(page.getByTestId('seat-1-ko')).toHaveText('Uit · #1');
    await expect(page.getByTestId('seat-1-ko-cause')).toHaveText('geen levens meer');
    await expect(page.getByTestId('ko-end-text')).toHaveText(
      'Bas is als enige over. Spel beëindigen?',
    );
    await page.getByTestId('ko-end-yes').click();
    await page.getByTestId('game-over-history').click();
    const lines = await page.getByTestId('history-entry-text').allTextContents();
    expect(lines.slice(0, 5)).toEqual([
      'Spel voorbij: Bas blijft als laatste over',
      'Anna is uit: geen levens meer (#1)',
      'Anna verloor 17 levenspunten (nu 0)',
      'Het werd dag',
      'Anna werd de monarch',
    ]);
    expect(lines[5]).toBe('Tymna van Bas deed 3 commanderschade bij Anna (nu 3, levens 17)');
  });
});

test('a whole commander game without console errors', async ({ page, consoleLog }) => {
  await pausedClock(page);
  await newCommanderGame(page, {
    players: 3,
    life: 20,
    names: ['Anna', 'Bas', 'Kim'],
    commanders: [['Krenko'], ['Thrasios', 'Tymna']],
  });
  let panel = await openPanel(page, 2, 'attack');
  await panel.getByTestId('panel-attack-with-1').click();
  await step(panel, 'panel-attack-1', 'plus', 5);
  await panel.getByTestId('action-kind-drain').click();
  await panel.getByTestId('action-do').click();
  await panel.getByTestId('panel-tab-counters').click();
  await step(panel, 'panel-tax-0', 'plus');
  await panel.getByTestId('panel-custom-new').fill('Clue');
  await panel.getByTestId('panel-custom-add').click();
  await panel.getByTestId('panel-tab-tokens').click();
  await panel.getByTestId('panel-initiative-take').click();
  await panel.getByTestId('panel-speed-up').click();
  await closePanel(page);
  panel = await openPanel(page, 3);
  await panel.getByTestId('panel-concede').click();
  await panel.getByTestId('panel-concede-yes').click();
  await lifeChange(page, 1, -14);
  await page.getByTestId('seat-1-ko-yes').click();
  await page.getByTestId('ko-end-yes').click();
  await expect(page.getByTestId('game-over-result')).toHaveText('Bas wins!');
  await page.getByTestId('game-over-history').click();
  // started, cmdr + drain, tax + new counter, initiative, speed, concede, life, KO, end.
  await expect(page.getByTestId('history-entry')).toHaveCount(11);
  expectNoConsoleErrors(consoleLog);
});
