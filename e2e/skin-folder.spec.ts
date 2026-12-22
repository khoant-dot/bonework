import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { decodePng } from '../src/io/png';
import { createProject, serializeProject } from '../src/io/project';
import { heroDoc, heroImages } from '../tests/helpers/hero';
import { solidPng } from '../tests/helpers/images';
import { launchApp } from './fixtures';

test('top bar: a folder of PNGs becomes a skin by file name, and a second folder replaces its images', async () => {
  const root = mkdtempSync(join(tmpdir(), 'bonework-skin-folder-'));
  const file = join(root, 'rig.bonework'), gold = join(root, 'gold'), newer = join(root, 'newer');
  for (const dir of [join(root, 'images'), gold, newer]) mkdirSync(dir);
  for (const [name, bytes] of heroImages()) writeFileSync(join(root, 'images', `${name}.png`), bytes);
  writeFileSync(join(gold, 'A.png'), solidPng(12, 8, [255, 200, 0, 255]));       // matches image "a" whatever the letter case
  writeFileSync(join(gold, 'notes.png'), solidPng(2, 2, [0, 0, 0, 255]));        // matches nothing
  writeFileSync(join(newer, 'a.png'), solidPng(6, 6, [255, 120, 0, 255]));
  writeFileSync(join(newer, 'b.png'), solidPng(4, 4, [0, 120, 255, 255]));
  writeFileSync(file, serializeProject(createProject(heroDoc())));
  const saved = () => JSON.parse(readFileSync(file, 'utf8')).doc;
  const { app, page } = await launchApp([file]);
  const pickFolder = (dir: string) => app.evaluate(({ ipcMain }, path) => {
    ipcMain.removeHandler('dialog:image-folder'); ipcMain.handle('dialog:image-folder', () => path);
  }, dir.replaceAll('\\', '/'));
  try {
    const skinBox = page.getByRole('combobox', { name: 'Skin', exact: true });
    const fromFolder = page.locator('.toolbar-view').getByRole('button', { name: 'Skin images from folder…', exact: true });
    const notice = page.locator('.notice');

    // While the default skin is viewed, the folder becomes a new skin called like the folder.
    await pickFolder(gold);
    await fromFolder.click();
    await expect(skinBox.locator('option')).toHaveCount(2);
    await expect(skinBox).toHaveValue('gold');
    await expect(notice).toContainText('Skin "gold": 1 image set');
    await expect(notice).toContainText('1 PNG matched no image name');
    await expect(notice.locator('li')).toHaveText(['notes.png']);
    // The new picture is drawn at once: yellow where "a" is, and no magenta "missing image" box (a few pink
    // pixels belong to markers of the viewport; a placeholder covers the whole image).
    const colours = async () => {
      const shot = decodePng(await page.locator('.viewport').screenshot());
      let yellow = 0, placeholder = 0;
      for (let i = 0; i < shot.data.length; i += 4) {
        const [r, g, b] = [shot.data[i], shot.data[i + 1], shot.data[i + 2]];
        if (r > 200 && g > 150 && b < 100) yellow++;
        if (r > 120 && g < 80 && b > 120) placeholder++;
      }
      return { yellow: yellow > 500, placeholder: placeholder > 1000 };
    };
    expect(await colours()).toEqual({ yellow: true, placeholder: false });

    // The whole import is one undo step.
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(skinBox.locator('option')).toHaveCount(1);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(skinBox.locator('option')).toHaveCount(2);
    await expect(skinBox).toHaveValue('gold');

    // While another skin is viewed, a folder replaces the images of that skin: no new skin.
    await pickFolder(newer);
    await fromFolder.click();
    await expect(notice).toContainText('Skin "gold": 2 images set');
    await expect(skinBox.locator('option')).toHaveCount(2);

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved().skins.length).toBe(2);
    const doc = saved(), entries = doc.skins[1].entries as { key: string; attachment: { name: string; x: number; width: number; height: number } }[];
    expect(doc.skins[1].name).toBe('gold');
    expect(entries.map(entry => `${entry.key}=${entry.attachment.name}`).sort()).toEqual(['a=gold/a', 'b=gold/b']);
    expect(entries.find(entry => entry.key === 'a')!.attachment).toMatchObject({ width: 6, height: 6 });
    expect(doc.skins[0].entries.map((entry: { attachment: { name: string } }) => entry.attachment.name)).toEqual(['a', 'b']);
    expect(existsSync(join(root, 'images', 'gold', 'a.png'))).toBe(true);
    expect(existsSync(join(root, 'images', 'gold', 'b.png'))).toBe(true);
    // The stored picture of "a" is the second folder's (6 px wide), not the first one's (12 px): bytes 16 to 19 of a PNG hold its width.
    expect(readFileSync(join(root, 'images', 'gold', 'a.png')).readUInt32BE(16)).toBe(6);
    expect((await page.evaluate(() => window.__boneworkDebug.state())).error).toBeNull();
  } finally { await app.close(); }
});

test('top bar: a folder without a matching PNG changes nothing and says so', async () => {
  const root = mkdtempSync(join(tmpdir(), 'bonework-skin-folder-none-'));
  const file = join(root, 'rig.bonework'), other = join(root, 'other');
  for (const dir of [join(root, 'images'), other]) mkdirSync(dir);
  for (const [name, bytes] of heroImages()) writeFileSync(join(root, 'images', `${name}.png`), bytes);
  writeFileSync(join(other, 'tree.png'), solidPng(2, 2, [0, 0, 0, 255]));
  writeFileSync(file, serializeProject(createProject(heroDoc())));
  const { app, page } = await launchApp([file]);
  try {
    await app.evaluate(({ ipcMain }, path) => {
      ipcMain.removeHandler('dialog:image-folder'); ipcMain.handle('dialog:image-folder', () => path);
    }, other.replaceAll('\\', '/'));
    await page.locator('.toolbar-view').getByRole('button', { name: 'Skin images from folder…', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('No PNG in "other" has the name of an image');
    await expect(page.getByRole('combobox', { name: 'Skin', exact: true }).locator('option')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  } finally { await app.close(); }
});
