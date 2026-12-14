import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { readSpineJson } from '../src/io/spine-json/read';
import { launchApp, writeHeroFixture } from './fixtures';

for (const real of [false, true]) test(`Trace ${real ? 'nuoc artwork' : 'fixture'}: preview, cancel, apply, undo, save, export and reopen`, async () => {
  const source = process.env.BONEWORK_NUOC_FIXTURE;
  test.skip(real && (!source || !existsSync(source)), 'Set BONEWORK_NUOC_FIXTURE to nuoc.json');
  const dir = mkdtempSync(join(tmpdir(), 'bonework-trace-')), input = real ? source! : writeHeroFixture(dir);
  const original = readFileSync(input, 'utf8'), key = real ? 'Layer 1' : 'a';
  const saved = join(dir, 'traced.bonework'), exported = join(dir, 'export', 'traced.json');
  let running = await launchApp([input]);
  try {
    const { page, app } = running;
    await expect(page).toHaveTitle(real ? /nuoc/ : /hero/);
    await app.evaluate(({ ipcMain }, paths) => {
      ipcMain.removeHandler('dialog:save'); ipcMain.handle('dialog:save', () => paths.saved);
      ipcMain.removeHandler('dialog:export'); ipcMain.handle('dialog:export', () => paths.exported);
    }, { saved, exported });
    await page.setViewportSize({ width: real ? 1440 : 1024, height: real ? 900 : 600 });
    await page.locator('.draw-order-row').getByRole('button', { name: key, exact: true }).click();
    await page.getByRole('button', { name: 'Convert to mesh', exact: true }).click();
    const tools = page.getByRole('region', { name: 'Mesh workspace' });
    const current = () => JSON.parse(readFileSync(saved, 'utf8')).doc.skins[0].entries.find((e: { key: string }) => e.key === key).attachment;
    const save = async () => {
      const before = existsSync(saved) ? statSync(saved).mtimeMs : 0;
      await page.keyboard.press('Control+s');
      await expect.poll(() => existsSync(saved) ? statSync(saved).mtimeMs : 0).toBeGreaterThan(before);
      await expect(page.locator('.filename')).not.toContainText('*');
    };
    await save(); const baseline = current();
    await tools.getByRole('button', { name: 'Trace', exact: true }).click();
    const preview = page.getByRole('group', { name: 'Trace mesh preview' });
    await expect(preview).toBeVisible();
    if (!real) await preview.getByLabel('Trace margin pixels').fill('0');
    await expect(preview.getByRole('button', { name: 'Apply Trace' })).toBeEnabled();
    await save(); expect(current()).toEqual(baseline);
    await preview.getByRole('button', { name: 'Cancel Trace' }).click();
    await expect(preview).toHaveCount(0); await save(); expect(current()).toEqual(baseline);
    await tools.getByRole('button', { name: 'Trace', exact: true }).click();
    // Escape works even when a trace numeric field has focus.
    await preview.getByLabel('Trace margin pixels').focus(); await page.keyboard.press('Escape');
    await expect(preview).toHaveCount(0);
    await tools.getByRole('button', { name: 'Trace', exact: true }).click();
    if (!real) {
      await preview.getByLabel('Trace alpha cutoff').fill('');
      await expect(preview.getByRole('button', { name: 'Apply Trace' })).toBeDisabled();
      await expect(preview.getByRole('alert')).toContainText('Invalid trace settings');
      await preview.getByLabel('Trace alpha cutoff').fill('8');
      await preview.getByLabel('Trace margin pixels').fill('0');
    }
    const stage = (await page.locator('.stage').boundingBox())!;
    for (const button of await preview.getByRole('button').all()) {
      const box = (await button.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(stage.x); expect(box.x + box.width).toBeLessThanOrEqual(stage.x + stage.width + 1);
      expect(box.y + box.height).toBeLessThanOrEqual(stage.y + stage.height);
    }
    await page.screenshot({ path: `work/trace-${real ? 'nuoc' : 'narrow'}-preview.png` });
    await preview.getByRole('button', { name: 'Apply Trace' }).click(); await save();
    const applied = current();
    expect(applied.uvs).not.toEqual(baseline.uvs);
    expect(applied.triangles.length).toBe((applied.hull - 2) * 3);
    if (real) expect(applied.hull).toBeGreaterThan(4);
    else expect([...new Set(applied.uvs)].sort()).toEqual([.2, .8]);
    // The Apply button was removed, so global undo should restore the whole mesh in one action.
    await page.keyboard.press('Control+z'); await save(); await expect.poll(current).toEqual(baseline);
    await page.keyboard.press('Control+y'); await save(); await expect.poll(current).toEqual(applied);
    expect((await page.evaluate(() => window.__boneworkDebug.state())).error).toBeNull();
    await tools.getByRole('button', { name: 'Finish mesh edit' }).click();
    await page.locator('summary').filter({ hasText: 'Export' }).click();
    await page.getByRole('button', { name: /Spine JSON/ }).click();
    await page.getByRole('button', { name: 'Choose location and export' }).click();
    await expect(page.getByRole('status')).toContainText('Exported');
    const exportedMesh = readSpineJson(readFileSync(exported, 'utf8')).doc.skins[0].entries.find(e => e.key === key)!.attachment;
    expect(exportedMesh.type).toBe('mesh');
    if (exportedMesh.type === 'mesh') {
      expect(exportedMesh.uvs).toHaveLength(applied.uvs.length);
      exportedMesh.uvs.forEach((value, i) => expect(value).toBeCloseTo(applied.uvs[i], 6));
    }
    expect(readFileSync(input, 'utf8')).toBe(original);
    await app.close(); running = await launchApp([saved]);
    await expect(running.page).toHaveTitle(/traced/);
    await running.page.locator('.draw-order-row').getByRole('button', { name: key, exact: true }).click();
    await running.page.getByRole('button', { name: 'Edit vertices', exact: true }).click();
    await expect(running.page.getByRole('region', { name: 'Mesh workspace' }).locator('header small')).toHaveText(`${applied.hull} vertices`);
    expect((await running.page.evaluate(() => window.__boneworkDebug.state())).error).toBeNull();
  } finally { await running.app.close(); }
});
