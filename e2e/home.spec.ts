import { app, expect, expectNoConsoleErrors, test } from './fixtures';

test.describe('home screen', () => {
  test('renders the app shell with its entry points', async ({ page }) => {
    await page.goto(app());
    await expect(page).toHaveTitle('MTG Score');
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('MTG Score');
    await expect(page.getByTestId('home-new-game')).toHaveText('New game');
    await expect(page.getByTestId('home-join-input')).toBeVisible();
    await expect(page.getByTestId('home-join-submit')).toBeDisabled();
    await expect(page.getByTestId('nav-settings')).toHaveAccessibleName('Settings');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });

  test('loads without console errors or warnings', async ({ page, consoleLog }) => {
    await page.goto(app());
    await expect(page.getByTestId('home-screen')).toBeVisible();
    // Let the service worker install and the "offline ready" toast appear, then check the log.
    await expect(page.getByTestId('pwa-offline-ready-toast')).toBeVisible();
    expectNoConsoleErrors(consoleLog);
    expect(consoleLog).toEqual([]);
  });

  test('fits the viewport without horizontal scrolling', async ({ page }) => {
    await page.goto(app());
    await expect(page.getByTestId('home-screen')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('every control is at least 44×44 px', async ({ page }) => {
    await page.goto(app());
    await expect(page.getByTestId('home-screen')).toBeVisible();
    const controls = page.locator('button:visible, a:visible, input:visible, select:visible');
    const count = await controls.count();
    expect(count).toBeGreaterThan(3);
    for (let i = 0; i < count; i++) {
      const box = await controls.nth(i).boundingBox();
      const label = await controls.nth(i).evaluate((el) => el.outerHTML.slice(0, 80));
      expect(box, label).not.toBeNull();
      expect(box!.height, label).toBeGreaterThanOrEqual(44);
      expect(box!.width, label).toBeGreaterThanOrEqual(44);
    }
  });

  test('"New game" opens the setup, and starting goes to the game route', async ({ page }) => {
    await page.goto(app());
    await page.getByTestId('home-new-game').click();
    await expect(page).toHaveURL(app('new'));
    await expect(page.getByTestId('setup-screen')).toBeVisible();
    await expect(page).toHaveTitle('New game · MTG Score');
    await page.getByTestId('setup-start').click();
    await expect(page).toHaveURL(app('game'));
    await expect(page.getByTestId('game-screen')).toBeVisible();
    await expect(page).toHaveTitle('Game · MTG Score');
  });

  test('"Join room" accepts only a 6-digit number and opens the room', async ({ page }) => {
    await page.goto(app());
    const input = page.getByTestId('home-join-input');
    await input.fill('12ab34');
    await expect(input).toHaveValue('1234');
    await expect(page.getByTestId('home-join-submit')).toBeDisabled();
    await input.press('Enter');
    await expect(page).toHaveURL(app());
    await input.pressSequentially('5678');
    await expect(input).toHaveValue('123456');
    await expect(page.getByTestId('home-join-submit')).toBeEnabled();
    await page.getByTestId('home-join-submit').click();
    await expect(page).toHaveURL(app('r/123456'));
    await expect(page.getByTestId('room-number')).toHaveText('123456');
  });

  test('settings and back, with browser history', async ({ page }) => {
    await page.goto(app());
    await page.getByTestId('nav-settings').click();
    await expect(page).toHaveURL(app('settings'));
    await expect(page.getByTestId('settings-screen')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await page.goBack();
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await page.goForward();
    await expect(page.getByTestId('settings-screen')).toBeVisible();
    await page.getByTestId('nav-home').click();
    await expect(page).toHaveURL(app());
    await expect(page.getByTestId('home-screen')).toBeVisible();
  });

  test('each screen loads without console errors', async ({ page, consoleLog }) => {
    await page.goto(app());
    for (const [nav, screen] of [
      ['nav-settings', 'settings-screen'],
      ['nav-home', 'home-screen'],
      ['home-new-game', 'setup-screen'],
      ['setup-start', 'game-screen'],
    ] as const) {
      await page.getByTestId(nav).click();
      await expect(page.getByTestId(screen)).toBeVisible();
    }
    expectNoConsoleErrors(consoleLog);
  });
});
