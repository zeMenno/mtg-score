/** axe-core checks of the room screens: lobby, phone view, sheets, spectator and TV display. */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
  closeAll,
  createRoom,
  joinDisplay,
  joinRoom,
  claimSeat,
  openDevice,
  startGame,
  setSeats,
  type Device,
} from './room';

async function expectNoViolations(page: Page) {
  const results = await new AxeBuilder({ page: page as never }).analyze();
  expect(
    results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
  ).toEqual([]);
}

let devices: Device[] = [];
test.afterEach(async () => {
  await closeAll(devices);
  devices = [];
});

test('lobby, phone view, actions, opponent sheet, spectator and display pass axe', async ({
  browser,
  baseURL,
}) => {
  const host = await openDevice(browser, baseURL as string, { id: 'z1-host', name: 'Menno' });
  const anna = await openDevice(browser, baseURL as string, { id: 'z2-anna', name: 'Anna' });
  const tv = await openDevice(browser, baseURL as string, { id: 'z9-tv', kind: 'tv' });
  devices.push(host, anna, tv);
  const room = await createRoom(host);
  await setSeats(host, 2);
  await joinRoom(anna, room);
  await claimSeat(anna, 2);
  await joinDisplay(tv, room);
  await expectNoViolations(host.page);
  await expectNoViolations(anna.page);
  await startGame(host, [host, anna, tv]);
  await expect(anna.page.getByTestId('phone-view')).toBeVisible();
  await expectNoViolations(anna.page);
  await expectNoViolations(tv.page);
  await anna.page.getByTestId('actions-open').click();
  await expectNoViolations(anna.page);
  await anna.page.keyboard.press('Escape');
  await anna.page.getByTestId('opponent-1').click();
  await expectNoViolations(anna.page);
  await anna.page.keyboard.press('Escape');
  await host.page.getByTestId('phone-menu').click();
  await expectNoViolations(host.page);
  await host.page.keyboard.press('Escape');
  await anna.page.getByTestId('actions-open').click();
  await anna.page.getByTestId('panel-concede').click();
  await anna.page.getByTestId('panel-concede-yes').click();
  await expect(anna.page.getByTestId('spectator-view')).toBeVisible();
  await expectNoViolations(anna.page);
});
