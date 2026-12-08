import { app, expect, test } from './fixtures';
import {
  closePanel,
  commanderDamage,
  historyTexts,
  koPrompt,
  life,
  lives,
  newCommanderGame,
  newGame,
  openPanel,
  pausedClock,
  step,
  waitSaved,
} from './game';

test.describe('commanders in setup', () => {
  test('commander and partner names reach the board', async ({ page }) => {
    await newCommanderGame(page, {
      players: 3,
      names: ['Anna', 'Bas', 'Kim'],
      commanders: [['Krenko, Mob Boss'], ['Thrasios', 'Tymna']],
    });
    await expect(page.getByTestId('seat-1-commanders')).toHaveText('Krenko, Mob Boss');
    await expect(page.getByTestId('seat-2-commanders')).toHaveText('Thrasios + Tymna');
    // No commander typed: no commander line (still one unnamed commander slot).
    await expect(page.getByTestId('seat-3-commanders')).toHaveCount(0);
  });

  test('a partner can be added and removed again', async ({ page }) => {
    await page.goto(app());
    await page.getByTestId('home-new-game').click();
    await page.getByTestId('setup-count-2').click();
    await page.getByTestId('setup-seat-1-commander').fill('Thrasios');
    await page.getByTestId('setup-seat-1-partner-add').click();
    await page.getByTestId('setup-seat-1-partner').fill('Tymna');
    await page.getByTestId('setup-seat-1-partner-remove').click();
    await expect(page.getByTestId('setup-seat-1-partner')).toHaveCount(0);
    await page.getByTestId('setup-seat-2-partner-add').click();
    await page.getByTestId('setup-start').click();
    await expect(page.getByTestId('seat-1-commanders')).toHaveText('Thrasios');
    // A partner without names shows the default labels.
    await expect(page.getByTestId('seat-2-commanders')).toHaveText('Commander + Partner');
  });
});

test.describe('commander damage', () => {
  test('defender side: damage from an opponent lowers life in the same change', async ({
    page,
  }) => {
    await newCommanderGame(page, {
      players: 3,
      names: ['Anna', 'Bas', 'Kim'],
      commanders: [[], ['Krenko']],
    });
    const panel = await openPanel(page, 1, 'damage');
    await step(panel, 'panel-dmg-2-0', 'plus', 7);
    await expect(panel.getByTestId('panel-dmg-2-0-value')).toHaveText('7');
    await expect(panel.getByTestId('panel-dmg-2-0-pending')).toHaveText('+7');
    await expect(panel.getByTestId('panel-life-preview')).toContainText('33');
    await expect(panel.getByTestId('panel-pending')).toHaveText('1 change not applied yet');
    // Not applied yet: the board still shows 40.
    await expect(life(page, 1)).toHaveText('40');
    await panel.getByTestId('panel-apply').click();
    await expect(panel.getByTestId('panel-dmg-2-0-pending')).toHaveCount(0);
    await expect(life(page, 1)).toHaveText('33');
    await closePanel(page);
    await expect(page.getByTestId('seat-1-chip-cmdr-2-0-value')).toHaveText('7');
    expect(await historyTexts(page)).toContain(
      "Bas's Krenko dealt 7 commander damage to Anna (now 7, life 33)",
    );
  });

  test('closing the panel applies; reset discards; corrections give life back', async ({
    page,
  }) => {
    await newGame(page, { players: 2 });
    await commanderDamage(page, 2, 1, 5);
    await expect(life(page, 2)).toHaveText('35');
    let panel = await openPanel(page, 2, 'damage');
    await step(panel, 'panel-dmg-1-0', 'plus', 3);
    await panel.getByTestId('panel-reset').click();
    await expect(panel.getByTestId('panel-dmg-1-0-value')).toHaveText('5');
    await expect(panel.getByTestId('panel-apply')).toBeDisabled();
    // Correction: −2.
    await step(panel, 'panel-dmg-1-0', 'minus', 2);
    await closePanel(page);
    await expect(life(page, 2)).toHaveText('37');
    await expect(page.getByTestId('seat-2-chip-cmdr-1-0-value')).toHaveText('3');
    // Never below 0: − is disabled at 0.
    panel = await openPanel(page, 2, 'damage');
    await step(panel, 'panel-dmg-1-0', 'minus', 3);
    await expect(panel.getByTestId('panel-dmg-1-0-minus')).toBeDisabled();
    await closePanel(page);
    await expect(life(page, 2)).toHaveText('40');
    await expect(page.getByTestId('seat-2-chip-cmdr-1-0')).toHaveCount(0);
    expect((await historyTexts(page)).slice(0, 2)).toEqual([
      "Commander damage from Player 1's Commander to Player 2 corrected by +3 (now 0, life 40)",
      "Commander damage from Player 1's Commander to Player 2 corrected by +2 (now 3, life 37)",
    ]);
  });

  test('attacker side: one attack hits several opponents at once', async ({ page }) => {
    await newCommanderGame(page, {
      players: 4,
      names: ['Anna', 'Bas', 'Kim', 'Lou'],
      commanders: [[], ['Krenko']],
    });
    const panel = await openPanel(page, 2, 'attack');
    await step(panel, 'panel-attack-1', 'plus', 3);
    await step(panel, 'panel-attack-4', 'plus', 5);
    await expect(panel.getByTestId('panel-attack-1')).toContainText('Anna: 37 life');
    await closePanel(page);
    expect(await lives(page, 4)).toEqual([37, 40, 40, 35]);
    await expect(page.getByTestId('seat-1-chip-cmdr-2-0-value')).toHaveText('3');
    await expect(page.getByTestId('seat-4-chip-cmdr-2-0-value')).toHaveText('5');
    // The defender sees it in their own matrix.
    const defender = await openPanel(page, 4, 'damage');
    await expect(defender.getByTestId('panel-dmg-2-0-value')).toHaveText('5');
    await closePanel(page);
  });

  test('partners are tracked separately from either side', async ({ page }) => {
    await newCommanderGame(page, {
      players: 2,
      names: ['Anna', 'Bas'],
      commanders: [[], ['Thrasios', 'Tymna']],
    });
    const defender = await openPanel(page, 1, 'damage');
    await expect(defender.getByTestId('panel-dmg-2-0')).toContainText('Thrasios');
    await expect(defender.getByTestId('panel-dmg-2-1')).toContainText('Tymna');
    await step(defender, 'panel-dmg-2-0', 'plus', 4);
    await closePanel(page);
    const attacker = await openPanel(page, 2, 'attack');
    await attacker.getByTestId('panel-attack-with-1').click();
    await expect(attacker.getByTestId('panel-attack-with-1')).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await step(attacker, 'panel-attack-1', 'plus', 6);
    await closePanel(page);
    await expect(page.getByTestId('seat-1-chip-cmdr-2-0-value')).toHaveText('4');
    await expect(page.getByTestId('seat-1-chip-cmdr-2-1-value')).toHaveText('6');
    await expect(life(page, 1)).toHaveText('30');
  });

  test('exit criterion: 11 + 10 from partners is not lethal, 21 from one commander is', async ({
    page,
  }) => {
    await pausedClock(page);
    await newCommanderGame(page, {
      players: 2,
      life: 99,
      names: ['Anna', 'Bas'],
      commanders: [[], ['Thrasios', 'Tymna']],
    });
    const panel = await openPanel(page, 1, 'damage');
    await step(panel, 'panel-dmg-2-0', 'plus', 11);
    await step(panel, 'panel-dmg-2-1', 'plus', 10);
    await closePanel(page);
    await expect(life(page, 1)).toHaveText('78');
    await page.clock.runFor(5000);
    await expect(koPrompt(page, 1)).toHaveCount(0);
    // One more point from Tymna: 11 + 11, still no commander at 21.
    await commanderDamage(page, 1, 2, 1, 1);
    await expect(koPrompt(page, 1)).toHaveCount(0);
    // Ten more from Thrasios: 21 from one commander is lethal.
    await commanderDamage(page, 1, 2, 10, 0);
    await expect(koPrompt(page, 1)).toBeVisible();
    await expect(koPrompt(page, 1)).toHaveAttribute('data-cause', 'commander');
    await expect(page.getByTestId('seat-1-ko-reason')).toHaveText(
      "21 commander damage from Bas's Thrasios",
    );
  });

  test('undo reverts commander damage and its life loss together; survives reload', async ({
    page,
  }) => {
    await newGame(page, { players: 2 });
    await commanderDamage(page, 1, 2, 6);
    await commanderDamage(page, 1, 2, 2);
    await expect(life(page, 1)).toHaveText('32');
    await page.getByTestId('game-undo').click();
    await expect(life(page, 1)).toHaveText('34');
    await expect(page.getByTestId('seat-1-chip-cmdr-2-0-value')).toHaveText('6');
    await waitSaved(page);
    await page.reload();
    await expect(life(page, 1)).toHaveText('34');
    await expect(page.getByTestId('seat-1-chip-cmdr-2-0-value')).toHaveText('6');
    const panel = await openPanel(page, 1, 'damage');
    await expect(panel.getByTestId('panel-dmg-2-0-value')).toHaveText('6');
  });
});

test.describe('commander tax', () => {
  test('+2 per cast per commander, correctable, shown on the seat', async ({ page }) => {
    await newCommanderGame(page, {
      players: 2,
      commanders: [['Krenko'], ['Thrasios', 'Tymna']],
    });
    let panel = await openPanel(page, 1, 'counters');
    await expect(panel.getByTestId('panel-tax-1')).toHaveCount(0);
    await step(panel, 'panel-tax-0', 'plus', 2);
    await expect(panel.getByTestId('panel-tax-0-value')).toHaveText('4');
    await closePanel(page);
    await expect(page.getByTestId('seat-1-chip-tax-0')).toHaveText('Tax Krenko: 4');
    panel = await openPanel(page, 1, 'counters');
    await step(panel, 'panel-tax-0', 'minus');
    await closePanel(page);
    await expect(page.getByTestId('seat-1-chip-tax-0')).toHaveText('Tax Krenko: 2');
    // Partners each have their own tax.
    panel = await openPanel(page, 2, 'counters');
    await step(panel, 'panel-tax-1', 'plus');
    await expect(panel.getByTestId('panel-tax-0-value')).toHaveText('0');
    await expect(panel.getByTestId('panel-tax-0-minus')).toBeDisabled();
    await closePanel(page);
    await expect(page.getByTestId('seat-2-chip-tax-1')).toHaveText('Tax Tymna: 2');
    await expect(page.getByTestId('seat-2-chip-tax-0')).toHaveCount(0);
    expect((await historyTexts(page)).slice(0, 3)).toEqual([
      'Player 2: +2 commander tax (Tymna) (now 2)',
      'Player 1: −2 commander tax (Krenko) (now 2)',
      'Player 1: +4 commander tax (Krenko) (now 4)',
    ]);
    await page.getByTestId('game-undo').click();
    await expect(page.getByTestId('seat-2-chip-tax-1')).toHaveCount(0);
  });
});
