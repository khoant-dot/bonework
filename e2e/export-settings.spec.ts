import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp, writeHeroFixture } from './fixtures';

test('export choices survive dialog close, project save and restart; exports a Unity bundle', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-export-settings-'));
  const input = writeHeroFixture(dir), project = join(dir, 'saved.bonework'), output = join(dir, 'unity', 'hero.json');
  let running = await launchApp([input]);
  try {
    await running.app.evaluate(({ ipcMain }, paths) => {
      ipcMain.removeHandler('dialog:save'); ipcMain.handle('dialog:save', () => paths.project);
      ipcMain.removeHandler('dialog:export'); ipcMain.handle('dialog:export', () => paths.output);
    }, { project, output });
    const open = async () => {
      await running.page.locator('summary').filter({ hasText: 'Export' }).click();
      await running.page.getByRole('button', { name: 'Spine JSON + atlas + images…' }).click();
      return running.page.getByRole('dialog', { name: 'Export', exact: true });
    };
    let dialog = await open();
    await dialog.getByLabel('Export target').selectOption('unity-straight');
    await dialog.getByLabel('Export scale').fill('0.5');
    await dialog.getByLabel('Pretty print', { exact: true }).check();
    await dialog.getByLabel('Write Unity import guide').check();
    await dialog.getByText('Texture packing', { exact: false }).first().click();
    await dialog.getByLabel('Atlas padding').fill('4');
    await dialog.getByRole('button', { name: 'Close export' }).click();
    dialog = await open();
    await expect(dialog.getByLabel('Export scale')).toHaveValue('0.5');
    await expect(dialog.getByLabel('Export target')).toHaveValue('unity-straight');
    await dialog.getByRole('button', { name: 'Choose location and export' }).click();
    await expect(running.page.getByRole('status')).toContainText('Exported 4 Spine files');
    const raw = readFileSync(output, 'utf8');
    expect(raw).toContain('\n  "skeleton"');
    expect(JSON.parse(raw).skeleton.bonework.atlasPremultiplied).toBe(false);
    expect(existsSync(join(dir, 'unity', 'hero.atlas.txt'))).toBe(true);
    expect(readFileSync(join(dir, 'unity', 'hero-unity-import.txt'), 'utf8')).toContain('Straight Alpha Texture');
    await running.page.keyboard.press('Control+s');
    await expect.poll(() => existsSync(project)).toBe(true);
    expect(JSON.parse(readFileSync(project, 'utf8')).exportSettings).toMatchObject({ scale: 0.5, pma: false, padding: 4, prettyPrint: true, unityGuide: true });
    await running.app.close();
    running = await launchApp([project]);
    dialog = await open();
    await expect(dialog.getByLabel('Export scale')).toHaveValue('0.5');
    await expect(dialog.getByLabel('Export target')).toHaveValue('unity-straight');
    await expect(dialog.getByLabel('Pretty print', { exact: true })).toBeChecked();
    await dialog.locator('summary').filter({ hasText: 'Texture packing' }).click();
    await expect(dialog.getByLabel('Atlas padding')).toHaveValue('4');
    await dialog.getByLabel('Atlas padding').fill('-1');
    await expect(dialog.getByRole('button', { name: 'Choose location and export' })).toBeDisabled();
    await expect(dialog).toContainText('Padding must be a whole number');
  } finally { await running.app.close(); }
});
