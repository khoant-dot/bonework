import { expect, test } from '@playwright/test';
import { launchApp } from './fixtures';

test('shear tool edits setup and keys the animation at the selected frame', async () => {
  const { app, page } = await launchApp();
  try {
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('button', { name: 'Shear', exact: true }).click();
    const box = (await page.locator('.viewport').boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x + 40, y); await page.mouse.down();
    await page.mouse.move(x + 40, y - 40, { steps: 4 }); await page.mouse.up();
    const shearX = page.locator('.transform-properties').getByRole('spinbutton', { name: 'shearX', exact: true });
    await expect.poll(async () => Number(await shearX.inputValue())).toBeCloseTo(45, 1);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(shearX).toHaveValue('0');
    await page.getByRole('button', { name: '+ Animation' }).click();
    await page.getByRole('spinbutton', { name: 'Frame' }).fill('10');
    await page.getByRole('button', { name: 'Shear', exact: true }).click();
    await page.mouse.move(x + 40, y); await page.mouse.down();
    await page.mouse.move(x + 40, y - 40, { steps: 4 }); await page.mouse.up();
    await expect(page.getByRole('button', { name: 'root shear key at frame 10' })).toBeVisible();
  } finally { await app.close(); }
});
