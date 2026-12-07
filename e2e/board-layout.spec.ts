import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { center, computedRotation, newGame, openMenu, seat, waitSaved } from './game';

type Box = { x: number; y: number; width: number; height: number };

function overlap(a: Box, b: Box): boolean {
  const x = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const y = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return x > 1 && y > 1;
}

async function boxOf(page: Page, testId: string): Promise<Box> {
  const box = await page.getByTestId(testId).boundingBox();
  if (box === null) throw new Error(`${testId} has no box`);
  return box;
}

async function arrange(page: Page) {
  const menu = await openMenu(page);
  await menu.getByTestId('menu-arrange').click();
  await expect(page.getByTestId('table-editor')).toBeVisible();
  await expect(page.getByTestId('table-shape')).toBeVisible();
}

/** Drags from one point to another with real pointer moves. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await page.mouse.up();
}

test.describe('preset layouts', () => {
  for (const players of [1, 2, 3, 4, 5, 6, 7, 8]) {
    test(`${players} seat${players > 1 ? 's' : ''}: no overlap, on screen, facing their own edge`, async ({
      page,
    }) => {
      await newGame(page, { players });
      const board = await boxOf(page, 'board');
      const toolbar = await boxOf(page, 'game-toolbar');
      const boxes: Box[] = [];
      for (let n = 1; n <= players; n++) {
        const tile = seat(page, n);
        const box = await boxOf(page, `seat-${n}`);
        boxes.push(box);
        // Fully on the board.
        expect(box.x).toBeGreaterThanOrEqual(board.x - 1);
        expect(box.y).toBeGreaterThanOrEqual(board.y - 1);
        expect(box.x + box.width).toBeLessThanOrEqual(board.x + board.width + 1);
        expect(box.y + box.height).toBeLessThanOrEqual(board.y + board.height + 1);
        // Big enough to use: the life number and both tap halves are at least 44 px.
        const minus = await boxOf(page, `seat-${n}-minus`);
        expect(Math.min(minus.width, minus.height)).toBeGreaterThanOrEqual(44);
        expect(overlap(box, toolbar)).toBe(false);

        // The rendered transform matches the seat's rotation, and it faces the edge it sits at.
        const rotation = Number(await tile.getAttribute('data-rotation'));
        expect(await computedRotation(tile)).toBe(rotation);
        const facing = await tile.getAttribute('data-facing');
        const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const mid = { x: board.x + board.width / 2, y: board.y + board.height / 2 };
        if (players === 1) {
          expect(facing).toBe('bottom');
        } else if (facing === 'bottom') {
          expect(c.y).toBeGreaterThan(mid.y);
        } else if (facing === 'top') {
          expect(c.y).toBeLessThan(mid.y);
        } else if (facing === 'left') {
          expect(c.x).toBeLessThan(mid.x);
        } else {
          expect(facing).toBe('right');
          expect(c.x).toBeGreaterThan(mid.x);
        }
      }
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          expect(overlap(boxes[i] as Box, boxes[j] as Box), `seat ${i + 1} vs ${j + 1}`).toBe(
            false,
          );
        }
      }
    });
  }

  test('players sit along the long sides of the screen', async ({ page, isMobile }) => {
    await newGame(page, { players: 4 });
    const facings = await page
      .locator('[data-testid^="seat-"][data-facing]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-facing')));
    // Portrait phone: left/right edges; landscape desktop: top/bottom edges.
    expect(facings).toEqual(
      isMobile ? ['right', 'left', 'left', 'right'] : ['bottom', 'top', 'top', 'bottom'],
    );
  });

  test('two players face each other across the short ends', async ({ page, isMobile }) => {
    await newGame(page, { players: 2 });
    expect(await seat(page, 1).getAttribute('data-facing')).toBe(isMobile ? 'bottom' : 'left');
    expect(await seat(page, 2).getAttribute('data-facing')).toBe(isMobile ? 'top' : 'right');
  });

  test('the layout follows a change of orientation', async ({ page, isMobile }) => {
    await newGame(page, { players: 4 });
    const size = page.viewportSize() as { width: number; height: number };
    await page.setViewportSize({ width: size.height, height: size.width });
    await expect(seat(page, 1)).toHaveAttribute('data-facing', isMobile ? 'bottom' : 'right');
  });
});

test.describe('table editor', () => {
  test('drag and rotate a seat; the arrangement persists across a reload', async ({ page }) => {
    await newGame(page, { players: 4 });
    await arrange(page);
    // Life input is off while arranging.
    await expect(page.getByTestId('seat-1-plus')).toBeDisabled();
    await expect(page.getByTestId('game-toolbar')).toHaveCount(0);

    const before = await boxOf(page, 'seat-1');
    const start = await center(page.getByTestId('seat-1-move'));
    await drag(page, start, { x: start.x - 40, y: start.y - 60 });
    const moved = await boxOf(page, 'seat-1');
    expect(moved.x).toBeCloseTo(before.x - 40, 0);
    expect(moved.y).toBeCloseTo(before.y - 60, 0);

    // Turn the seat so its far side points right: rotation 90 (player sits at the left).
    const handle = await center(page.getByTestId('seat-1-rotate'));
    const seatCenter = await center(seat(page, 1));
    await drag(page, handle, { x: seatCenter.x + 150, y: seatCenter.y });
    await expect(seat(page, 1)).toHaveAttribute('data-rotation', '90');
    await expect(seat(page, 1)).toHaveAttribute('data-facing', 'left');
    // Free rotation: any angle, not just quarter turns.
    const handle2 = await center(page.getByTestId('seat-1-rotate'));
    await drag(page, handle2, { x: seatCenter.x + 100, y: seatCenter.y - 100 });
    await expect(seat(page, 1)).toHaveAttribute('data-rotation', '45');
    expect(await computedRotation(seat(page, 1))).toBe(45);

    await page.getByTestId('table-editor-done').click();
    await expect(page.getByTestId('table-editor')).toHaveCount(0);
    await expect(page.getByTestId('seat-1-plus')).toBeEnabled();
    const saved = await boxOf(page, 'seat-1');
    const others = await boxOf(page, 'seat-2');
    await waitSaved(page);

    await page.reload();
    await expect(seat(page, 1)).toHaveAttribute('data-rotation', '45');
    const after = await boxOf(page, 'seat-1');
    expect(after.x).toBeCloseTo(saved.x, 0);
    expect(after.y).toBeCloseTo(saved.y, 0);
    expect(await boxOf(page, 'seat-2')).toEqual(others);
    // Life input works on the moved seat.
    await page.getByTestId('seat-1-plus').click();
    await expect(page.getByTestId('seat-1-life')).toHaveText('41');
  });

  test('cancel discards the changes', async ({ page }) => {
    await newGame(page, { players: 3 });
    const before = await boxOf(page, 'seat-2');
    await arrange(page);
    const start = await center(page.getByTestId('seat-2-move'));
    await drag(page, start, { x: start.x + 30, y: start.y + 30 });
    await page.getByTestId('table-editor-cancel').click();
    expect(await boxOf(page, 'seat-2')).toEqual(before);
  });

  test('keyboard: arrows move the seat and turn the handle', async ({ page }) => {
    await newGame(page, { players: 2 });
    await arrange(page);
    const before = await boxOf(page, 'seat-1');
    const rotation = Number(await seat(page, 1).getAttribute('data-rotation'));
    await page.getByTestId('seat-1-move').focus();
    await page.keyboard.press('Shift+ArrowUp');
    const moved = await boxOf(page, 'seat-1');
    expect(moved.y).toBeLessThan(before.y);
    await page.getByTestId('seat-1-rotate').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    await expect(seat(page, 1)).toHaveAttribute('data-rotation', String((rotation + 20) % 360));
    await expect(page.getByTestId('seat-1-rotate')).toHaveAccessibleName(
      `Turn Player 1, now ${(rotation + 20) % 360}°. Use the arrow keys.`,
    );
  });

  test('reset returns to the preset layout and stays preset after a reload', async ({ page }) => {
    await newGame(page, { players: 4 });
    const preset = await boxOf(page, 'seat-3');
    await arrange(page);
    const start = await center(page.getByTestId('seat-3-move'));
    await drag(page, start, { x: start.x + 50, y: start.y + 20 });
    await page.getByTestId('table-editor-done').click();
    expect((await boxOf(page, 'seat-3')).x).not.toBeCloseTo(preset.x, 0);

    await arrange(page);
    await page.getByTestId('table-editor-reset').click();
    expect(await boxOf(page, 'seat-3')).toEqual(preset);
    await page.getByTestId('table-editor-done').click();
    await waitSaved(page);
    await page.reload();
    expect(await boxOf(page, 'seat-3')).toEqual(preset);
  });
});
