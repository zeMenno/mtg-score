/** axe-core checks of the single-device screens (rooms: room-a11y.spec.ts). */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { app, expect, test } from './fixtures';
import { newGame } from './game';

async function expectNoViolations(page: Page) {
  const results = await new AxeBuilder({ page: page as never }).analyze();
  expect(
    results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
  ).toEqual([]);
}

test('home has no axe violations', async ({ page }) => {
  await page.goto(app());
  await expect(page.getByTestId('home-screen')).toBeVisible();
  await expectNoViolations(page);
});

test('setup has no axe violations', async ({ page }) => {
  await page.goto(app());
  await page.getByTestId('home-new-game').click();
  await expect(page.getByTestId('setup-screen')).toBeVisible();
  await expectNoViolations(page);
});

test('the shared board has no axe violations', async ({ page }) => {
  await newGame(page, { players: 4 });
  await expectNoViolations(page);
});
