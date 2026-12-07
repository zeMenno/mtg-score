import { app, expect, expectNoConsoleErrors, test, waitForServiceWorker } from './fixtures';
import { historyTexts, newGame, openMenu, tap, waitCommitted } from './game';

test.describe('Dutch board', () => {
  test.use({ locale: 'nl-NL' });

  test('setup, board, menu and history render in Dutch', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mtgscore.lang', 'nl'));
    await newGame(page, { players: 2, life: 20 });
    await expect(page).toHaveTitle('Spel · MTG Score');
    await expect(page.getByTestId('seat-1-name')).toHaveText('Speler 1');
    await expect(page.getByTestId('seat-1')).toHaveAccessibleName('Speler 1: 20 levenspunten');
    await expect(page.getByTestId('seat-1-minus')).toHaveAccessibleName(
      'Speler 1: 1 levenspunt eraf, ingedrukt houden voor 10',
    );
    await expect(page.getByTestId('game-undo')).toHaveAccessibleName('Ongedaan maken');
    await expect(page.getByTestId('game-history')).toHaveAccessibleName('Geschiedenis');

    await tap(page, 1, 'minus', 3);
    await tap(page, 2, 'plus', 1);
    await waitCommitted(page);
    expect(await historyTexts(page)).toEqual([
      'Speler 2 kreeg 1 levenspunt (nu 21)',
      'Speler 1 verloor 3 levenspunten (nu 17)',
      'Spel gestart: 2 spelers, 20 levenspunten',
    ]);
    await page.getByTestId('game-undo').click();
    expect((await historyTexts(page))[0]).toBe(
      'Ongedaan gemaakt: Speler 2 kreeg 1 levenspunt (nu 20)',
    );

    const menu = await openMenu(page);
    await expect(menu.getByTestId('menu-end-game')).toHaveText('Spel beëindigen');
    await menu.getByTestId('menu-end-game').click();
    await page.getByTestId('end-winner-1').check();
    await page.getByTestId('end-confirm').click();
    await expect(page.getByTestId('game-over-result')).toHaveText('Speler 1 wint!');
  });

  test('setup errors in Dutch', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mtgscore.lang', 'nl'));
    await page.goto(app());
    await page.getByTestId('home-new-game').click();
    await expect(page.getByTestId('screen-title')).toHaveText('Nieuw spel');
    await page.getByTestId('setup-life-custom').click();
    await page.getByTestId('setup-life-custom-input').fill('0');
    await expect(page.getByTestId('setup-life-error')).toHaveText('Minimaal 1 levenspunt.');
  });
});

test('a whole game flow logs no console errors', async ({ page, consoleLog }) => {
  await newGame(page, { players: 4, names: ['Anna'] });
  await tap(page, 1, 'minus', 2);
  await waitCommitted(page);
  await page.getByTestId('game-undo').click();
  await historyTexts(page);
  const menu = await openMenu(page);
  await menu.getByTestId('menu-arrange').click();
  await page.getByTestId('table-editor-done').click();
  await (await openMenu(page)).getByTestId('menu-end-game').click();
  await page.getByTestId('end-confirm').click();
  await page.getByTestId('game-over-reopen').click();
  // Reload once the service worker serves /game (a first-visit deep link is a GitHub Pages 404).
  await waitForServiceWorker(page);
  await page.reload();
  await expect(page.getByTestId('game-screen')).toBeVisible();
  expectNoConsoleErrors(consoleLog);
});
