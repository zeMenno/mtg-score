import { expect, test } from './fixtures';
import {
  closeAll,
  expectClean,
  expectSynced,
  openDevice,
  ownLife,
  opponentLife,
  startedRoom,
  tapOwn,
} from './room';

test('smoke: host and one guest play a change', async ({ browser, baseURL }) => {
  const host = await openDevice(browser, baseURL as string, { id: 'd1host', name: 'Menno' });
  const anna = await openDevice(browser, baseURL as string, { id: 'd2anna', name: 'Anna' });
  await startedRoom(host, [anna]);
  await expect(host.page.getByTestId('phone-view')).toBeVisible();
  await expect(anna.page.getByTestId('phone-view')).toBeVisible();
  await tapOwn(anna, 'minus', 3);
  await expect(ownLife(anna)).toHaveText('37');
  await expect(opponentLife(host, 2)).toHaveText('37');
  await expectSynced([host, anna]);
  expectClean([host, anna]);
  await closeAll([host, anna]);
});
