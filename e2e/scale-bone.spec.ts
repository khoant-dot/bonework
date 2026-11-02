import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp } from './fixtures';

test('uniform scale drag edits setup, undo, and animation keys', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'bonework-scale-')), 'rig.bonework');
  const { app, page } = await launchApp();
  try {
    await app.evaluate(({ ipcMain }, chosen) => {
      ipcMain.removeHandler('dialog:save'); ipcMain.handle('dialog:save', () => chosen);
    }, path.replaceAll('\\', '/'));
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('button', { name: 'Scale (S)' }).click();
    const box = (await page.locator('.viewport').boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x + 30, y); await page.mouse.down();
    await page.mouse.move(x + 60, y, { steps: 4 }); await page.mouse.up();
    const scaleX = page.locator('.bone-properties').getByRole('spinbutton', { name: 'scaleX', exact: true });
    await expect.poll(async () => Number(await scaleX.inputValue())).toBeCloseTo(2, 3);
    await page.getByRole('button', { name: 'Undo', exact: true }).click(); await expect(scaleX).toHaveValue('1');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect.poll(async () => Number(await scaleX.inputValue())).toBeCloseTo(2, 3);
    await page.getByRole('button', { name: '+ Animation' }).click();
    await page.getByRole('spinbutton', { name: 'Frame' }).fill('10');
    await page.getByRole('button', { name: 'Scale (S)' }).click();
    const animBox = (await page.locator('.viewport').boundingBox())!;
    const ax = animBox.x + animBox.width / 2, ay = animBox.y + animBox.height / 2;
    await page.mouse.move(ax + 40, ay); await page.mouse.down();
    await page.mouse.move(ax + 20, ay, { steps: 4 }); await page.mouse.up();
    await expect(page.getByRole('button', { name: 'root scale key at frame 10' })).toBeVisible();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => { try { return JSON.parse(readFileSync(path, 'utf8')).doc.animations[0].bones; } catch { return null; } }).not.toBeNull();
    const doc = JSON.parse(readFileSync(path, 'utf8')).doc;
    expect(doc.bones[0].scaleX).toBeCloseTo(2, 3);
    expect(doc.animations[0].bones[doc.bones[0].id].scale[0].x).toBeCloseTo(0.5, 3);
  } finally { await app.close(); }
});

test('scale X changes only X and can reflect a bone', async () => {
  const { app, page } = await launchApp();
  try {
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('button', { name: 'Scale X', exact: true }).click();
    const box = (await page.locator('.viewport').boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x + 40, y); await page.mouse.down();
    await page.mouse.move(x - 40, y, { steps: 4 }); await page.mouse.up();
    const panel = page.locator('.bone-properties');
    await expect.poll(async () => Number(await panel.getByRole('spinbutton', { name: 'scaleX', exact: true }).inputValue())).toBeCloseTo(-1, 3);
    await expect(panel.getByRole('spinbutton', { name: 'scaleY', exact: true })).toHaveValue('1');
  } finally { await app.close(); }
});
