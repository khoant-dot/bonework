import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp } from './fixtures';

test('Auto Key off keeps a temporary pose until K, then Auto Key on writes changes immediately', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'bonework-auto-key-')), 'rig.bonework');
  const { app, page } = await launchApp();
  try {
    await app.evaluate(({ ipcMain }, chosen) => {
      ipcMain.removeHandler('dialog:save'); ipcMain.handle('dialog:save', () => chosen);
    }, path.replaceAll('\\', '/'));
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('button', { name: '+ Animation' }).click();
    await page.getByRole('spinbutton', { name: 'Frame' }).fill('10');
    await page.getByRole('checkbox', { name: 'Auto Key' }).uncheck();
    const x = page.locator('.transform-properties').getByRole('spinbutton', { name: 'x', exact: true });
    await x.fill('20'); await x.press('Tab');
    await expect(page.locator('.manual-pose-notice')).toBeVisible();
    await expect(page.getByRole('button', { name: 'root translate key at frame 10' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Translate (V)' }).click();
    await page.keyboard.press('k');
    await expect(page.getByRole('button', { name: 'root translate key at frame 10' })).toBeVisible();
    await expect(page.locator('.manual-pose-notice')).toHaveCount(0);
    await page.getByRole('spinbutton', { name: 'Frame' }).fill('20');
    await page.getByRole('checkbox', { name: 'Auto Key' }).check();
    const y = page.locator('.transform-properties').getByRole('spinbutton', { name: 'y', exact: true });
    await y.fill('5'); await y.press('Tab');
    await expect(page.getByRole('button', { name: 'root translate key at frame 20' })).toBeVisible();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => {
      try {
        const saved = JSON.parse(readFileSync(path, 'utf8')).doc;
        return saved.animations[0].bones[saved.bones[0].id].translate.length;
      } catch { return 0; }
    }).toBe(2);
  } finally { await app.close(); }
});
