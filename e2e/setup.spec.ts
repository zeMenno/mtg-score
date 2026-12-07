import { app, expect, test } from './fixtures';
import { fillSetup, lives, newGame, seat, tap, waitSaved } from './game';

test.describe('new game setup', () => {
  test('defaults to 4 players and 40 life', async ({ page }) => {
    await page.goto(app());
    await page.getByTestId('home-new-game').click();
    await expect(page).toHaveURL(app('new'));
    await expect(page.getByTestId('setup-count-4')).toBeChecked();
    await expect(page.getByTestId('setup-life-40')).toBeChecked();
    await expect(page.getByTestId('setup-seat-4')).toBeVisible();
    await expect(page.getByTestId('setup-seat-5')).toHaveCount(0);
    await expect(page.getByTestId('setup-seat-1-name')).toHaveAttribute('placeholder', 'Player 1');
    await expect(page.getByTestId('setup-replace-warning')).toHaveCount(0);
    await expect(page).toHaveTitle('New game · MTG Score');
  });

  for (const players of [1, 2, 3, 4, 5, 6, 7, 8]) {
    test(`starts a game with ${players} player${players > 1 ? 's' : ''}`, async ({ page }) => {
      await newGame(page, { players });
      await expect(page.locator('[data-testid^="seat-"][data-facing]')).toHaveCount(players);
      expect(await lives(page, players)).toEqual(Array<number>(players).fill(40));
      for (let n = 1; n <= players; n++) {
        await expect(page.getByTestId(`seat-${n}-name`)).toHaveText(`Player ${n}`);
      }
    });
  }

  for (const life of [20, 30, 40]) {
    test(`starting life ${life}`, async ({ page }) => {
      await newGame(page, { players: 2, life });
      expect(await lives(page, 2)).toEqual([life, life]);
    });
  }

  test('custom starting life', async ({ page }) => {
    await newGame(page, { players: 3, life: '25' });
    expect(await lives(page, 3)).toEqual([25, 25, 25]);
  });

  test('custom starting life limits 1 and 999', async ({ page }) => {
    await newGame(page, { players: 1, life: ' 999 ' });
    expect(await lives(page, 1)).toEqual([999]);
    await newGame(page, { players: 1, life: '1' });
    expect(await lives(page, 1)).toEqual([1]);
  });

  test('invalid custom values block the start with a message', async ({ page }) => {
    await page.goto(app());
    await page.getByTestId('home-new-game').click();
    await page.getByTestId('setup-life-custom').click();
    const input = page.getByTestId('setup-life-custom-input');
    const error = page.getByTestId('setup-life-error');
    const start = page.getByTestId('setup-start');
    await expect(input).toBeFocused();

    const cases: [string, string][] = [
      ['', 'Enter a starting life.'],
      ['abc', 'Use a whole number.'],
      ['2.5', 'Use a whole number.'],
      ['0', 'Starting life must be at least 1.'],
      ['-5', 'Starting life must be at least 1.'],
      ['1000', 'Starting life can be at most 999.'],
    ];
    for (const [value, message] of cases) {
      await input.fill(value);
      await expect(error).toHaveText(message);
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      await expect(start).toBeDisabled();
    }
    await input.fill('60');
    await expect(error).toHaveCount(0);
    await expect(start).toBeEnabled();
    // Going back to a preset makes the custom field irrelevant.
    await input.fill('x');
    await page.getByTestId('setup-life-20').click();
    await expect(start).toBeEnabled();
    await start.click();
    expect(await lives(page, 4)).toEqual([20, 20, 20, 20]);
  });

  test('names and colours carry over to the board; empty names use the default', async ({
    page,
  }) => {
    await page.goto(app());
    await page.getByTestId('home-new-game').click();
    await fillSetup(page, { players: 3, names: ['  Anna ', '', 'Kim'] });
    await page.getByTestId('setup-seat-1-color').click();
    await expect(page.getByTestId('setup-seat-1-palette')).toBeVisible();
    await expect(page.getByTestId('setup-seat-1-color-red')).toBeChecked();
    // Seat 3 has yellow; giving it to seat 1 swaps: seat 3 gets red.
    await page.getByTestId('setup-seat-1-color-yellow').click();
    await expect(page.getByTestId('setup-seat-1-palette')).toHaveCount(0);
    await expect(page.getByTestId('setup-seat-1-color')).toHaveAttribute('data-color', 'yellow');
    await expect(page.getByTestId('setup-seat-3-color')).toHaveAttribute('data-color', 'red');
    await page.getByTestId('setup-start').click();

    await expect(page.getByTestId('seat-1-name')).toHaveText('Anna');
    await expect(page.getByTestId('seat-2-name')).toHaveText('Player 2');
    await expect(page.getByTestId('seat-3-name')).toHaveText('Kim');
    await expect(seat(page, 1)).toHaveAttribute('data-color', 'yellow');
    await expect(seat(page, 2)).toHaveAttribute('data-color', 'sky');
    await expect(seat(page, 3)).toHaveAttribute('data-color', 'red');
    // Seat colours really render (border uses the seat token).
    const border = await seat(page, 1)
      .locator('div')
      .first()
      .evaluate((el) => getComputedStyle(el).borderTopColor);
    expect(border).toBe('rgb(255, 241, 112)');
  });

  test('names longer than the limit are cut', async ({ page }) => {
    await newGame(page, { players: 1, names: ['x'.repeat(40)] });
    await expect(page.getByTestId('seat-1-name')).toHaveText('x'.repeat(24));
  });

  test('fewer players keeps the names typed for the remaining seats', async ({ page }) => {
    await page.goto(app());
    await page.getByTestId('home-new-game').click();
    await fillSetup(page, { players: 4, names: ['A', 'B', 'C', 'D'] });
    await page.getByTestId('setup-count-2').click();
    await expect(page.getByTestId('setup-seat-3')).toHaveCount(0);
    await page.getByTestId('setup-count-4').click();
    await expect(page.getByTestId('setup-seat-4-name')).toHaveValue('D');
  });

  test('a new game while one is running warns, then ends the old one', async ({ page }) => {
    await newGame(page, { players: 2 });
    await tap(page, 1, 'minus', 3);
    await page.getByTestId('game-menu').click();
    await page.getByTestId('nav-home').click();
    await page.getByTestId('home-new-game').click();
    await expect(page.getByTestId('setup-replace-warning')).toBeVisible();
    await page.getByTestId('setup-count-3').click();
    await page.getByTestId('setup-start').click();
    await expect(page.getByTestId('game-screen')).toHaveAttribute('data-phase', 'playing');
    expect(await lives(page, 3)).toEqual([40, 40, 40]);
    await waitSaved(page);
    // The browser back button does not return to the setup screen.
    await page.goBack();
    await expect(page.getByTestId('home-screen')).toBeVisible();
  });
});
