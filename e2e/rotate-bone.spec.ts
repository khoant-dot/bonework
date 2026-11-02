import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp } from './fixtures';

test('rotate tool edits setup, supports undo, and keys animation on drag', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'bonework-rotate-')), 'rig.bonework');
  const { app, page } = await launchApp();
  try {
    await app.evaluate(({ ipcMain }, chosen) => {
      ipcMain.removeHandler('dialog:save'); ipcMain.handle('dialog:save', () => chosen);
    }, path.replaceAll('\\', '/'));
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('button', { name: 'Rotate (R)' }).click();
    const box = (await page.locator('.viewport').boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x + 60, y); await page.mouse.down();
    await page.mouse.move(x, y - 60, { steps: 4 }); await page.mouse.up();
    const rotation = page.locator('.bone-properties').getByRole('spinbutton', { name: 'rotation', exact: true });
    await expect.poll(async () => Number(await rotation.inputValue())).toBeCloseTo(90, 3);
    await page.getByRole('button', { name: 'Undo', exact: true }).click(); await expect(rotation).toHaveValue('0');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect.poll(async () => Number(await rotation.inputValue())).toBeCloseTo(90, 3);
    await page.getByRole('button', { name: '+ Animation' }).click();
    await page.getByRole('spinbutton', { name: 'Frame' }).fill('10');
    await page.getByRole('button', { name: 'Rotate (R)' }).click();
    const animatedBox = (await page.locator('.viewport').boundingBox())!;
    const ax = animatedBox.x + animatedBox.width / 2, ay = animatedBox.y + animatedBox.height / 2;
    await page.mouse.move(ax + 60, ay); await page.mouse.down();
    await page.mouse.move(ax, ay - 60, { steps: 4 }); await page.mouse.up();
    await expect(page.getByRole('button', { name: 'root rotate key at frame 10' })).toBeVisible();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => { try { return JSON.parse(readFileSync(path, 'utf8')).doc.animations[0].bones; } catch { return null; } }).not.toBeNull();
    const doc = JSON.parse(readFileSync(path, 'utf8')).doc;
    expect(doc.bones[0].rotation).toBeCloseTo(90, 3);
    expect(doc.animations[0].bones[doc.bones[0].id].rotate[0].angle).toBeCloseTo(90, 3);
  } finally { await app.close(); }
});
