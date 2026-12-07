import type { Page } from '@playwright/test';
import { app, expect, test } from './fixtures';
import { seat } from './game';

async function openSetup(page: Page) {
  await page.goto(app());
  await page.getByTestId('home-new-game').click();
  await expect(page.getByTestId('setup-screen')).toBeVisible();
}

async function addFriend(page: Page, name: string, color?: string) {
  const dialog = page.getByTestId('roster-dialog');
  await dialog.getByTestId('roster-add').click();
  await dialog.getByTestId('roster-form-name').fill(name);
  if (color !== undefined) await dialog.getByTestId(`roster-form-color-${color}`).click();
  await dialog.getByTestId('roster-form-save').click();
  await expect(dialog.getByTestId('roster-form')).toHaveCount(0);
}

const friend = (page: Page, name: string) =>
  page.getByTestId('roster-friend').filter({ hasText: name });

test.describe('friends roster', () => {
  test('add, edit and remove friends; the list survives a reload', async ({ page }) => {
    await openSetup(page);
    await page.getByTestId('setup-friends').click();
    const dialog = page.getByTestId('roster-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('roster-empty')).toBeVisible();

    await addFriend(page, '  Anna ', 'sky');
    await addFriend(page, 'Bas');
    await expect(dialog.getByTestId('roster-friend-name')).toHaveText(['Anna', 'Bas']);
    await expect(dialog.getByTestId('roster-empty')).toHaveCount(0);

    // Duplicates (any case) and empty names are refused.
    await dialog.getByTestId('roster-add').click();
    await dialog.getByTestId('roster-form-name').fill('anna');
    await dialog.getByTestId('roster-form-save').click();
    await expect(dialog.getByTestId('roster-form-error')).toHaveText(
      'anna is already one of your friends.',
    );
    await dialog.getByTestId('roster-form-name').fill('   ');
    await dialog.getByTestId('roster-form-save').click();
    await expect(dialog.getByTestId('roster-form-error')).toHaveText('Enter a name.');
    await dialog.getByTestId('roster-form-cancel').click();
    await expect(dialog.getByTestId('roster-friend')).toHaveCount(2);

    // Edit: rename and pick a colour; cancel leaves it unchanged.
    await friend(page, 'Bas').getByTestId('roster-edit').click();
    await dialog.getByTestId('roster-form-name').fill('Bastiaan');
    await dialog.getByTestId('roster-form-cancel').click();
    await expect(friend(page, 'Bas')).toHaveCount(1);
    await friend(page, 'Bas').getByTestId('roster-edit').click();
    await expect(dialog.getByTestId('roster-form-color-none')).toBeChecked();
    await dialog.getByTestId('roster-form-name').fill('Bastiaan');
    await dialog.getByTestId('roster-form-color-green').click();
    await dialog.getByTestId('roster-form-save').click();
    await expect(dialog.getByTestId('roster-friend-name')).toHaveText(['Anna', 'Bastiaan']);

    // Remove: ask first; cancel keeps the friend.
    await friend(page, 'Anna').getByTestId('roster-remove').click();
    await expect(dialog.getByTestId('roster-remove-ask')).toContainText(
      'Remove Anna from your friends?',
    );
    await dialog.getByTestId('roster-remove-cancel').click();
    await expect(dialog.getByTestId('roster-friend')).toHaveCount(2);
    await friend(page, 'Anna').getByTestId('roster-remove').click();
    await dialog.getByTestId('roster-remove-confirm').click();
    await expect(dialog.getByTestId('roster-friend-name')).toHaveText(['Bastiaan']);

    await dialog.getByTestId('roster-close').click();
    await expect(dialog).toHaveCount(0);
    await page.reload();
    await page.getByTestId('setup-friends').click();
    await expect(page.getByTestId('roster-friend-name')).toHaveText(['Bastiaan']);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('roster-dialog')).toHaveCount(0);
  });

  test('pick friends for seats; a friend can only sit once', async ({ page }) => {
    await openSetup(page);
    await page.getByTestId('setup-friends').click();
    await addFriend(page, 'Anna', 'violet');
    await addFriend(page, 'Kim');
    await page.getByTestId('roster-close').click();

    await page.getByTestId('setup-seat-2-pick').click();
    const dialog = page.getByTestId('roster-dialog');
    await expect(dialog).toContainText('Pick a friend for seat 2');
    await friend(page, 'Anna').getByTestId('roster-pick').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('setup-seat-2-name')).toHaveValue('Anna');
    await expect(page.getByTestId('setup-seat-2-friend')).toBeVisible();
    // Anna's favourite colour (violet, seat 4's default) is swapped in.
    await expect(page.getByTestId('setup-seat-2-color')).toHaveAttribute('data-color', 'violet');
    await expect(page.getByTestId('setup-seat-4-color')).toHaveAttribute('data-color', 'sky');

    await page.getByTestId('setup-seat-3-pick').click();
    await expect(friend(page, 'Anna').getByTestId('roster-seated')).toHaveText('Already seated');
    await expect(friend(page, 'Anna').getByTestId('roster-pick')).toHaveCount(0);
    await friend(page, 'Kim').getByTestId('roster-pick').click();
    await expect(page.getByTestId('setup-seat-3-name')).toHaveValue('Kim');
    // Kim has no favourite colour: seat 3 keeps its own.
    await expect(page.getByTestId('setup-seat-3-color')).toHaveAttribute('data-color', 'yellow');

    // Typing over a picked name unlinks the friend.
    await page.getByTestId('setup-seat-3-name').fill('Kimberly');
    await expect(page.getByTestId('setup-seat-3-friend')).toHaveCount(0);

    await page.getByTestId('setup-start').click();
    await expect(page.getByTestId('seat-2-name')).toHaveText('Anna');
    await expect(seat(page, 2)).toHaveAttribute('data-color', 'violet');
    await expect(page.getByTestId('seat-3-name')).toHaveText('Kimberly');

    // Recently played friends are listed first next time.
    await page.goto(app('new'));
    await page.getByTestId('setup-friends').click();
    await expect(page.getByTestId('roster-friend-name')).toHaveText(['Anna', 'Kim']);
  });

  test('adding a friend while picking seats them straight away', async ({ page }) => {
    await openSetup(page);
    await page.getByTestId('setup-seat-1-pick').click();
    await expect(page.getByTestId('roster-empty')).toBeVisible();
    await addFriend(page, 'Zoë', 'green');
    await expect(page.getByTestId('roster-dialog')).toHaveCount(0);
    await expect(page.getByTestId('setup-seat-1-name')).toHaveValue('Zoë');
    await expect(page.getByTestId('setup-seat-1-color')).toHaveAttribute('data-color', 'green');
  });

  test('renaming or removing a seated friend updates the seat', async ({ page }) => {
    await openSetup(page);
    await page.getByTestId('setup-seat-1-pick').click();
    await addFriend(page, 'Anna');
    await page.getByTestId('setup-friends').click();
    await friend(page, 'Anna').getByTestId('roster-edit').click();
    await page.getByTestId('roster-form-name').fill('Annie');
    await page.getByTestId('roster-form-save').click();
    await page.getByTestId('roster-close').click();
    await expect(page.getByTestId('setup-seat-1-name')).toHaveValue('Annie');

    await page.getByTestId('setup-friends').click();
    await friend(page, 'Annie').getByTestId('roster-remove').click();
    await page.getByTestId('roster-remove-confirm').click();
    await expect(page.getByTestId('roster-friend')).toHaveCount(0);
    await page.getByTestId('roster-close').click();
    await expect(page.getByTestId('setup-seat-1-name')).toHaveValue('Annie');
    await expect(page.getByTestId('setup-seat-1-friend')).toHaveCount(0);
  });
});
