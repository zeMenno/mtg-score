import { app, BASE, expect, test, waitForServiceWorker } from './fixtures';
import { waitCommitted, waitSaved } from './game';

/** Width/height from a PNG's IHDR chunk. */
function pngSize(data: Buffer) {
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}

test.describe('web app manifest', () => {
  test('is linked, parses and has the fields needed to install', async ({ page, request }) => {
    await page.goto(app());
    const href = await page.locator('link[rel="manifest"]').getAttribute('href');
    expect(href).toBe(`${BASE}manifest.webmanifest`);
    const manifestUrl = new URL(href!, page.url());
    const response = await request.get(manifestUrl.href);
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('application/manifest+json');
    const manifest = (await response.json()) as Record<string, unknown> & {
      icons: { src: string; sizes: string; type: string; purpose?: string }[];
    };
    expect(manifest).toMatchObject({
      name: 'MTG Score',
      short_name: 'MTG Score',
      start_url: BASE,
      scope: BASE,
      display: 'standalone',
      theme_color: '#0b0d12',
      background_color: '#0b0d12',
    });
    const purposes = manifest.icons.map((i) => `${i.sizes}:${i.purpose ?? 'any'}`);
    expect(purposes).toEqual(['192x192:any', '512x512:any', '512x512:maskable']);

    for (const icon of manifest.icons) {
      const iconResponse = await request.get(new URL(icon.src, manifestUrl).href);
      expect(iconResponse.status(), icon.src).toBe(200);
      expect(iconResponse.headers()['content-type']).toBe('image/png');
      const [w, h] = icon.sizes.split('x').map(Number);
      expect(pngSize(await iconResponse.body())).toEqual({ width: w, height: h });
    }
  });

  test('favicons, apple-touch-icon and theme-color are in place', async ({ page, request }) => {
    await page.goto(app());
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#0b0d12');
    const links = await page
      .locator('link[rel="icon"], link[rel="apple-touch-icon"]')
      .evaluateAll((els) => els.map((el) => (el as HTMLLinkElement).href));
    expect(links).toHaveLength(3);
    for (const link of links) {
      const response = await request.get(link);
      expect(response.status(), link).toBe(200);
    }
    const touch = await request.get(new URL(`${BASE}apple-touch-icon.png`, page.url()).href);
    expect(pngSize(await touch.body())).toEqual({ width: 180, height: 180 });
  });
});

test.describe('service worker', () => {
  test('registers with the app scope and controls the page', async ({ page }) => {
    await page.goto(app());
    await waitForServiceWorker(page);
    const info = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return {
        scope: registration?.scope,
        script: navigator.serviceWorker.controller?.scriptURL,
        state: navigator.serviceWorker.controller?.state,
      };
    });
    expect(info.scope).toBe(new URL(BASE, page.url()).href);
    expect(info.script).toBe(new URL(`${BASE}sw.js`, page.url()).href);
    expect(info.state).toBe('activated');
  });

  test('announces that the app is ready to work offline', async ({ page }) => {
    await page.goto(app());
    await expect(page.getByTestId('pwa-offline-ready-toast')).toHaveText(/Ready to work offline/);
    await page.getByTestId('pwa-toast-close').click();
    await expect(page.getByTestId('pwa-offline-ready-toast')).toBeHidden();
  });
});

test.describe('offline after the first load', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(app());
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await waitForServiceWorker(page);
  });

  test('reloads the home screen offline', async ({ page, context }) => {
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(page.getByTestId('home-new-game')).toBeVisible();
    // Styles come from the precache too.
    const bg = await page.evaluate(
      () => getComputedStyle(document.documentElement).backgroundColor,
    );
    expect(bg).toBe('rgb(11, 13, 18)');
  });

  test('opens a room deep link offline', async ({ page, context }) => {
    await context.setOffline(true);
    const response = await page.goto(app('r/123456'));
    expect(response?.status()).toBe(200); // served by the service worker's app shell
    await expect(page.getByTestId('room-number')).toHaveText('123456');
  });

  test('opens settings and the display view offline', async ({ page, context }) => {
    await context.setOffline(true);
    await page.goto(app('settings'));
    await expect(page.getByTestId('settings-screen')).toBeVisible();
    await page.goto(app('r/654321?display'));
    await expect(page.getByTestId('room-screen')).toHaveAttribute('data-role', 'display');
  });

  test('navigates in-app offline and shows not-found for unknown paths', async ({
    page,
    context,
  }) => {
    await context.setOffline(true);
    await page.reload();
    await page.getByTestId('nav-settings').click();
    await expect(page.getByTestId('settings-screen')).toBeVisible();
    await page.goto(app('nope'));
    await expect(page.getByTestId('not-found-screen')).toBeVisible();
  });

  test('keeps working in a new tab of the same browser while offline', async ({ context }) => {
    await context.setOffline(true);
    const tab = await context.newPage();
    await tab.goto(app('game'));
    // No game yet: /game sends you to the setup. A whole game works offline.
    await expect(tab.getByTestId('setup-screen')).toBeVisible();
    await tab.getByTestId('setup-start').click();
    await expect(tab.getByTestId('game-screen')).toBeVisible();
    await tab.getByTestId('seat-1-minus').click();
    await expect(tab.getByTestId('seat-1-life')).toHaveText('39');
    await waitCommitted(tab);
    await waitSaved(tab);
    await tab.reload();
    await expect(tab.getByTestId('seat-1-life')).toHaveText('39');
  });
});
