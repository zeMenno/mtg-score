import { app, expect, test } from './fixtures';

test.describe('routing and the GitHub Pages 404 fallback (online, first visit)', () => {
  test('deep link /r/123456 is served by 404.html and routes to the room', async ({ page }) => {
    const response = await page.goto(app('r/123456'));
    // Same as GitHub Pages: unknown path → 404.html (a copy of index.html) with status 404.
    expect(response?.status()).toBe(404);
    await expect(page.getByTestId('room-screen')).toBeVisible();
    await expect(page.getByTestId('room-number')).toHaveText('123456');
    await expect(page.getByTestId('room-screen')).toHaveAttribute('data-role', 'player');
    await expect(page).toHaveTitle('Room 123456 · MTG Score');
  });

  test('?display opens the room as a display', async ({ page }) => {
    await page.goto(app('r/654321?display'));
    await expect(page.getByTestId('room-screen')).toHaveAttribute('data-role', 'display');
    await expect(page.getByTestId('room-display-badge')).toBeVisible();
  });

  test('a trailing slash still routes', async ({ page }) => {
    await page.goto(app('r/123456/'));
    await expect(page.getByTestId('room-number')).toHaveText('123456');
  });

  for (const [path, testId] of [
    ['settings', 'settings-screen'],
    ['new', 'setup-screen'],
    // Without a game in progress /game sends you to the setup (see persistence.spec.ts).
    ['game', 'setup-screen'],
  ] as const) {
    test(`deep link /${path} routes to its screen`, async ({ page }) => {
      await page.goto(app(path));
      await expect(page.getByTestId(testId)).toBeVisible();
    });
  }

  for (const path of ['r/12345', 'r/abcdef', 'r/1234567', 'does/not/exist']) {
    test(`invalid path /${path} shows the not-found screen with a way home`, async ({ page }) => {
      await page.goto(app(path));
      await expect(page.getByTestId('not-found-screen')).toBeVisible();
      await page.getByTestId('not-found-home').click();
      await expect(page).toHaveURL(app());
      await expect(page.getByTestId('home-screen')).toBeVisible();
    });
  }

  test('the bare base path redirects to the base with a slash', async ({ page }) => {
    await page.goto('/mtg-score');
    await expect(page).toHaveURL(app());
    await expect(page.getByTestId('home-screen')).toBeVisible();
  });

  test('a room link opened from a fresh tab works after the first visit too', async ({ page }) => {
    await page.goto(app());
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await page.goto(app('r/000042'));
    await expect(page.getByTestId('room-number')).toHaveText('000042');
  });
});
