import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createProject, serializeProject } from '../src/io/project';
import { heroDoc, heroImages } from '../tests/helpers/hero';
import { launchApp, writeHeroFixture } from './fixtures';

test('skin placeholders: create a skin, give a slot its own image, copy and remove, save', async () => {
  const root = mkdtempSync(join(tmpdir(), 'bonework-skin-placeholders-'));
  const file = join(root, 'rig.bonework'), png = join(root, 'a_red.png');
  mkdirSync(join(root, 'images'));
  for (const [name, bytes] of heroImages()) writeFileSync(join(root, 'images', `${name}.png`), bytes);
  writeFileSync(png, heroImages().get('a')!);
  writeFileSync(file, serializeProject(createProject(heroDoc())));
  const saved = () => JSON.parse(readFileSync(file, 'utf8')).doc;
  const { app, page } = await launchApp([file]);
  try {
    await app.evaluate(({ ipcMain }, path) => { ipcMain.removeHandler('dialog:images'); ipcMain.handle('dialog:images', () => [path]); },
      png.replaceAll('\\', '/'));
    const grid = page.locator('.skin-placeholders');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await page.locator('.bone-list').getByRole('button', { name: 'Slot a', exact: true }).click();
    // One skin column to start; the heading's + creates a skin and views it.
    await expect(grid.locator('thead button')).toHaveCount(1);
    await grid.getByRole('button', { name: 'New skin', exact: true }).click();
    await expect(grid.locator('thead button')).toHaveCount(2);
    await expect(grid.getByRole('button', { name: 'skin', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('combobox', { name: 'Skin', exact: true }).locator('option')).toHaveCount(2);

    // Pick the key in the new skin: it has no own attachment yet.
    await grid.getByRole('button', { name: 'a in skin (empty)', exact: true }).click();
    await button('Copy default a into skin').click();
    await expect(grid.getByRole('button', { name: 'a in skin', exact: true })).toHaveClass(/own/);
    await button('Remove a from skin').click();
    await expect(grid.getByRole('button', { name: 'a in skin (empty)', exact: true })).toBeVisible();

    // Give the skin its own image for "a".
    await button('Set a image in skin…').click();
    await expect(grid.getByRole('button', { name: 'a in skin', exact: true })).toHaveClass(/own/);
    await grid.screenshot({ path: test.info().outputPath('skin-grid.png') });
    await button('Save').click();
    await expect.poll(() => saved().skins.length).toBe(2);
    const entry = saved().skins[1].entries[0];
    expect(entry.key).toBe('a');
    expect(entry.attachment.name).toBe('a_red');
    expect(saved().skins[0].entries.find((item: { key: string }) => item.key === 'a').attachment.name).toBe('a');
  } finally { await app.close(); }
});

test('D over the Dopesheet or Graph plays and stops the animation', async () => {
  const json = writeHeroFixture(mkdtempSync(join(tmpdir(), 'bonework-d-key-')));
  const { app, page } = await launchApp([json]);
  try {
    await page.getByRole('listitem').filter({ hasText: 'move' }).click();
    const play = page.locator('.playback').getByRole('button', { name: /^(Play|Pause)$/ });
    await expect(play).toHaveAccessibleName('Play');
    // Over the canvas, D does nothing.
    await page.locator('.viewport').hover();
    await page.keyboard.press('d');
    await expect(play).toHaveAccessibleName('Play');
    // Over the Dopesheet it toggles.
    await page.locator('.bottom-dock').hover();
    await page.keyboard.press('d');
    await expect(play).toHaveAccessibleName('Pause');
    await page.keyboard.press('d');
    await expect(play).toHaveAccessibleName('Play');
    // Same in the Graph.
    await page.getByRole('tab', { name: 'Graph', exact: true }).click();
    await page.locator('.bottom-dock').hover();
    await page.keyboard.press('D');
    await expect(play).toHaveAccessibleName('Pause');
    await page.keyboard.press('D');
    await expect(play).toHaveAccessibleName('Play');
  } finally { await app.close(); }
});


test('a Spine 3.8 JSON with skins opens with its placeholders, switches skins and keeps them on export', async () => {
  const root = mkdtempSync(join(tmpdir(), 'bonework-spine-skins-'));
  mkdirSync(join(root, 'images'));
  for (const name of ['head', 'head_red', 'hat']) writeFileSync(join(root, 'images', `${name}.png`), heroImages().get('a')!);
  const json = join(root, 'skins.json');
  // Written by hand in Spine 3.8's export format, not by Bonework's writer.
  writeFileSync(json, JSON.stringify({
    skeleton: { spine: '3.8.99', width: 10, height: 10, images: './images/' },
    bones: [{ name: 'root' }],
    slots: [{ name: 'head', bone: 'root', attachment: 'head' }, { name: 'hat', bone: 'root' }],
    skins: [
      { name: 'default', attachments: { head: { head: { width: 10, height: 10 } } } },
      { name: 'red', attachments: { head: { head: { name: 'head_red', width: 10, height: 10 } }, hat: { hat: { width: 10, height: 10 } } } },
      { name: 'plain', attachments: {} },
    ],
    animations: { idle: { slots: { hat: { attachment: [{ time: 0, name: 'hat' }] } } } },
  }));
  const out = join(root, 'out.json');
  const { app, page } = await launchApp([json]);
  try {
    await app.evaluate(({ ipcMain }, path) => { ipcMain.removeHandler('dialog:export'); ipcMain.handle('dialog:export', () => path); },
      out.replaceAll('\\', '/'));
    expect((await page.evaluate(() => window.__boneworkDebug.state())).error).toBeNull();
    await expect(page.getByRole('combobox', { name: 'Skin', exact: true }).locator('option')).toHaveCount(3);
    const grid = page.locator('.skin-placeholders');
    await page.locator('.draw-order-panel').getByRole('button', { name: 'head', exact: true }).click();
    await expect(grid.locator('thead button')).toHaveCount(3);
    await expect(grid.getByRole('button', { name: 'head in red', exact: true })).toHaveClass(/own/);
    await expect(grid.getByRole('button', { name: 'head in plain (empty)', exact: true })).toBeVisible();
    // Viewing "red" draws its own image for the head.
    await grid.getByRole('button', { name: 'red', exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'Skin', exact: true })).toHaveValue('red');
    // "hat" exists only in the red skin.
    await page.locator('.draw-order-panel').getByRole('button', { name: 'hat', exact: true }).click();
    await expect(grid.getByRole('button', { name: 'hat in red', exact: true })).toHaveClass(/own/);
    await expect(grid.getByRole('button', { name: 'hat in default (empty)', exact: true })).toBeVisible();
    await page.locator('summary').filter({ hasText: 'Export' }).click();
    await page.getByRole('button', { name: 'Spine JSON + atlas + images…' }).click();
    await page.getByRole('button', { name: 'Choose location and export' }).click();
    await expect.poll(() => { try { return JSON.parse(readFileSync(out, 'utf8')).skins.length; } catch { return 0; } }).toBe(3);
    const skins = JSON.parse(readFileSync(out, 'utf8')).skins;
    expect(skins[1].attachments.head.head.name).toBe('head_red');
    expect(Object.keys(skins[1].attachments.hat)).toEqual(['hat']);
  } finally { await app.close(); }
});
