import { defineConfig, devices } from '@playwright/test';

/** Fixed port for the production preview server (vite preview, GitHub Pages behaviour). */
export const PREVIEW_PORT = 4173;
export const APP_ORIGIN = `http://localhost:${PREVIEW_PORT}`;
/** The app lives under the GitHub Pages project path, exactly as in production. */
export const APP_BASE = '/mtg-score/';
/** Local Nostr relay for room signalling (the public relays are unreachable in the sandbox). */
export const RELAY_PORT = 4174;

/** Multi-device room specs: they open their own browser contexts (phones, tablet, TV). */
const ROOM_SPECS = /room-.*\.spec\.ts$/;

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
  // One baseline per project for every platform: snapshots hide text and icons (see
  // e2e/fixtures/snapshot.css), so font rendering does not differ between machines.
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFilePath}/{arg}-{projectName}{ext}',
  use: {
    baseURL: `${APP_ORIGIN}${APP_BASE}`,
    serviceWorkers: 'allow',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'] }, testIgnore: ROOM_SPECS },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
      testIgnore: ROOM_SPECS,
    },
    {
      // Each room spec creates its devices itself (Pixel 7 phones, a tablet, a TV), so it runs once.
      name: 'rooms',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
      testMatch: ROOM_SPECS,
      timeout: 120_000,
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
    {
      command: `node e2e/servers/nostr-relay.mjs ${RELAY_PORT}`,
      url: `http://localhost:${RELAY_PORT}`,
      reuseExistingServer: !CI,
      timeout: 30_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
});
