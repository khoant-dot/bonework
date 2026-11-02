import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { decodePng } from '../src/io/png';
import { getPixel } from '../src/io/image';
import { launchApp, writeHeroFixture } from './fixtures';
import { createAnimation, createDoc } from '../src/core/model';
import { addImageSlot } from '../src/core/edit-attachments';
import { createProject, serializeProject } from '../src/io/project';
import { solidPng } from '../tests/helpers/images';

test('exports transparent PNG frames with a stable crop and refuses to overwrite them', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-frames-'));
  const input = writeHeroFixture(dir), output = join(dir, 'render.png');
  const { app, page } = await launchApp([input]);
  try {
    await app.evaluate(({ ipcMain }, path) => {
      ipcMain.removeHandler('dialog:frames'); ipcMain.handle('dialog:frames', () => path);
    }, output.replaceAll('\\', '/'));
    await page.getByRole('listitem').filter({ hasText: 'move' }).click();
    await page.locator('summary').filter({ hasText: 'Export' }).click();
    await page.getByRole('button', { name: 'PNG frames…' }).click();
    await page.getByRole('spinbutton', { name: 'Export width' }).fill('64');
    await page.getByRole('spinbutton', { name: 'Export height' }).fill('64');
    await page.getByRole('spinbutton', { name: 'Export end frame' }).fill('15');
    await page.getByRole('button', { name: 'Choose location and export' }).click();
    const first = join(dir, 'render_0000.png'), last = join(dir, 'render_0015.png');
    await expect.poll(() => existsSync(first) && existsSync(last), { timeout: 30000 }).toBe(true);
    await expect(page.getByRole('status')).toContainText('Exported 16 PNG frames');
    const initial = readFileSync(first), a = decodePng(initial), b = decodePng(readFileSync(last));
    expect([a.width, a.height, b.width, b.height]).toEqual([64, 64, 64, 64]);
    expect(getPixel(a, 0, 0)[3]).toBe(0);
    expect(a.data.some((value, i) => i % 4 === 3 && value > 0)).toBe(true);
    expect(Buffer.from(a.data).equals(Buffer.from(b.data))).toBe(false);
    const blueCentroid = (image: typeof a) => {
      const points: number[] = [];
      for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
        const [r, , blue, alpha] = getPixel(image, x, y);
        if (blue > 180 && r < 50 && alpha > 200) points.push(x);
      }
      expect(points.length).toBeGreaterThan(0);
      return points.reduce((sum, x) => sum + x, 0) / points.length;
    };
    expect(blueCentroid(a)).toBeCloseTo(blueCentroid(b), 4);
    await page.locator('summary').filter({ hasText: 'Export' }).click();
    await page.getByRole('button', { name: 'PNG frames…' }).click();
    await page.getByRole('spinbutton', { name: 'Export end frame' }).fill('1');
    await page.getByRole('button', { name: 'Choose location and export' }).click();
    await expect(page.getByRole('alert')).toContainText('File already exists');
    expect(readFileSync(first).equals(initial)).toBe(true);
  } finally { await app.close(); }
});

test('missing images stop frame export instead of writing placeholders', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-missing-frame-')), file = join(dir, 'rig.bonework');
  const base = createDoc(), doc = addImageSlot(base, base.bones[0].id, 'missing', 10, 10);
  doc.animations.push(createAnimation('still')); writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await app.evaluate(({ ipcMain }, path) => { ipcMain.removeHandler('dialog:frames'); ipcMain.handle('dialog:frames', () => path); },
      join(dir, 'missing.png').replaceAll('\\', '/'));
    await page.getByRole('listitem').filter({ hasText: 'still' }).click();
    await page.locator('summary').filter({ hasText: 'Export' }).click();
    await page.getByRole('button', { name: 'PNG frames…' }).click();
    await page.getByRole('button', { name: 'Choose location and export' }).click();
    await expect(page.getByRole('alert')).toContainText('image is missing');
    expect(existsSync(join(dir, 'missing_0000.png'))).toBe(false);
  } finally { await app.close(); }
});

test('transparent PNG export retains straight alpha and color', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-alpha-')), file = join(dir, 'rig.bonework');
  const base = createDoc(), doc = addImageSlot(base, base.bones[0].id, 'tile', 10, 10);
  doc.animations.push(createAnimation('still')); mkdirSync(join(dir, 'images'));
  writeFileSync(join(dir, 'images', 'tile.png'), solidPng(10, 10, [200, 80, 40, 128]));
  writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await app.evaluate(({ ipcMain }, path) => { ipcMain.removeHandler('dialog:frames'); ipcMain.handle('dialog:frames', () => path); },
      join(dir, 'alpha.png').replaceAll('\\', '/'));
    await page.getByRole('listitem').filter({ hasText: 'still' }).click();
    await page.locator('summary').filter({ hasText: 'Export' }).click();
    await page.getByRole('button', { name: 'PNG frames…' }).click();
    await page.getByRole('spinbutton', { name: 'Export width' }).fill('32');
    await page.getByRole('spinbutton', { name: 'Export height' }).fill('32');
    await page.getByRole('button', { name: 'Choose location and export' }).click();
    const output = join(dir, 'alpha_0000.png'); await expect.poll(() => existsSync(output), { timeout: 30000 }).toBe(true);
    const png = decodePng(readFileSync(output)), pixel = getPixel(png, 16, 16);
    for (const [i, expected] of [200, 80, 40, 128].entries()) expect(Math.abs(pixel[i] - expected)).toBeLessThanOrEqual(3);
  } finally { await app.close(); }
});
