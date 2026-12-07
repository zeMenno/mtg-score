import { app, expect, test } from './fixtures';

test.describe('settings', () => {
  test('switches EN → NL and back, persisting across reloads', async ({ page }) => {
    await page.goto(app('settings'));
    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toHaveText('Settings');

    await page.getByTestId('settings-language').selectOption('nl');
    await expect(heading).toHaveText('Instellingen');
    await expect(page.locator('html')).toHaveAttribute('lang', 'nl');
    await expect(page).toHaveTitle('Instellingen · MTG Score');
    expect(await page.evaluate(() => localStorage.getItem('mtgscore.lang'))).toBe('nl');

    await page.reload();
    await expect(heading).toHaveText('Instellingen');
    await expect(page.getByTestId('settings-language')).toHaveValue('nl');
    await page.getByTestId('nav-home').click();
    await expect(page.getByTestId('home-new-game')).toHaveText('Nieuw spel');

    await page.getByTestId('nav-settings').click();
    await page.getByTestId('settings-language').selectOption('en');
    await expect(heading).toHaveText('Settings');
    await page.reload();
    await expect(heading).toHaveText('Settings');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });

  test('automatic language follows the browser (nl-NL)', async ({ browser }) => {
    const context = await browser.newContext({ locale: 'nl-NL' });
    const page = await context.newPage();
    await page.goto(app());
    await expect(page.getByTestId('home-new-game')).toHaveText('Nieuw spel');
    await page.getByTestId('nav-settings').click();
    await expect(page.getByTestId('settings-language')).toHaveValue('auto');
    await page.getByTestId('settings-language').selectOption('en');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings');
    await context.close();
  });

  test('OLED theme turns the canvas black and persists', async ({ page }) => {
    await page.goto(app('settings'));
    await page.getByTestId('settings-theme').selectOption('oled');
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'oled');
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#000000');
    const bg = () =>
      page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
    expect(await bg()).toBe('rgb(0, 0, 0)');
    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'oled');
    expect(await bg()).toBe('rgb(0, 0, 0)');
    await page.getByTestId('settings-theme').selectOption('dark');
    expect(await bg()).toBe('rgb(11, 13, 18)');
  });

  test('relay override: validates, saves to mtgscore.relays, survives reload, resets', async ({
    page,
  }) => {
    await page.goto(app('settings'));
    const relays = page.getByTestId('settings-relays');
    await expect(page.getByTestId('settings-relays-summary')).toHaveText(
      'Using the default relays.',
    );

    await relays.fill('ws://localhost:7777\nhttps://not-a-relay.example');
    await page.getByTestId('settings-relays-save').click();
    await expect(page.getByTestId('settings-relays-error')).toContainText(
      'https://not-a-relay.example',
    );
    await expect(relays).toHaveAttribute('aria-invalid', 'true');
    expect(await page.evaluate(() => localStorage.getItem('mtgscore.relays'))).toBeNull();

    await relays.fill('ws://localhost:7777\n\nwss://relay.example.org');
    await page.getByTestId('settings-relays-save').click();
    await expect(page.getByTestId('settings-relays-saved')).toBeVisible();
    expect(
      JSON.parse((await page.evaluate(() => localStorage.getItem('mtgscore.relays'))) ?? 'null'),
    ).toEqual(['ws://localhost:7777', 'wss://relay.example.org']);

    await page.reload();
    await expect(relays).toHaveValue('ws://localhost:7777\nwss://relay.example.org');
    await expect(page.getByTestId('settings-relays-summary')).toHaveText('Using 2 custom relays.');

    await page.getByTestId('settings-relays-reset').click();
    await expect(relays).toHaveValue('');
    expect(await page.evaluate(() => localStorage.getItem('mtgscore.relays'))).toBeNull();
  });

  test('a relay override seeded before load (as P3 tests do) is picked up', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('mtgscore.relays', JSON.stringify(['ws://127.0.0.1:7777']));
    });
    await page.goto(app('settings'));
    await expect(page.getByTestId('settings-relays')).toHaveValue('ws://127.0.0.1:7777');
    await expect(page.getByTestId('settings-relays-summary')).toHaveText('Using 1 custom relay.');
  });

  test('shows the app version', async ({ page }) => {
    await page.goto(app('settings'));
    await expect(page.getByTestId('app-version')).toHaveText(/^Version \d+\.\d+\.\d+/);
  });
});
