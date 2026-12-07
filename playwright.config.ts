import { defineConfig, devices } from '@playwright/test';

/** Fixed port for the production preview server (vite preview, GitHub Pages behaviour). */
export const PREVIEW_PORT = 4173;
export const APP_ORIGIN = `http://localhost:${PREVIEW_PORT}`;
/** The app lives under the GitHub Pages project path, exactly as in production. */
export const APP_BASE = '/mtg-score/';

const CI = Boolean(process.env.CI);

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  workers: CI ? 2 : undefined,
  reporter: CI
    ? [['github'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  timeout: 30_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: `${APP_ORIGIN}${APP_BASE}`,
    serviceWorkers: 'allow',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'] } },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: [
    {
      // Production build served like GitHub Pages (unknown paths → 404.html with status 404).
      command: `npm run build && npm run preview`,
      url: `${APP_ORIGIN}${APP_BASE}`,
      reuseExistingServer: !CI,
      timeout: 180_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
});
