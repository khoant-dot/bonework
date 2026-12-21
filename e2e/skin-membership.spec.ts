import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { heroDoc, heroImages } from '../tests/helpers/hero';
import { createSkin, type SkeletonDoc } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { decodePng } from '../src/io/png';
import { launchApp, sidebarTab } from './fixtures';

test('skin membership changes rendered attachments, supports undo, and survives save/reopen', async () => {
  const root = mkdtempSync(join(tmpdir(), 'bonework-skin-membership-'));
  const file = join(root, 'skins.bonework'), doc = heroDoc();
  doc.skins.push(createSkin('outfit'));
  doc.extras.ik = [{ name: 'follow', bones: ['body'], target: 'root', mix: 0 }];
  mkdirSync(join(root, 'images'));
  for (const [name, png] of heroImages()) writeFileSync(join(root, 'images', `${name}.png`), png);
  writeFileSync(file, serializeProject(createProject(doc)));
  const saved = (): SkeletonDoc => JSON.parse(readFileSync(file, 'utf8')).doc;
  const { app, page } = await launchApp([file]);
  try {
    await page.locator('summary').filter({ hasText: 'View' }).click();
    await page.getByRole('checkbox', { name: 'Bones', exact: true }).uncheck();
    await page.getByRole('checkbox', { name: 'Grid', exact: true }).uncheck();
    await page.locator('summary').filter({ hasText: 'View' }).click();
    await page.getByRole('button', { name: 'body', exact: true }).click();
    await sidebarTab(page, 'Skins');
    const panel = page.locator('.skin-membership');
    await panel.locator('summary').click();
    const redPixels = async () => {
      const image = decodePng(await page.locator('.viewport canvas').first().screenshot());
      let red = 0;
      for (let i = 0; i < image.data.length; i += 4) if (image.data[i] > 200 && image.data[i + 1] < 40 && image.data[i + 2] < 40) red++;
      return red;
    };
    await expect.poll(redPixels).toBeGreaterThan(100);
    await panel.getByRole('checkbox', { name: 'Use skin membership', exact: true }).check();
    await panel.getByRole('checkbox', { name: 'Assign to skin outfit', exact: true }).check();
    await panel.getByRole('checkbox', { name: 'Assign to skin default', exact: true }).uncheck();
    await expect.poll(redPixels).toBe(0);
    await expect(page.getByRole('button', { name: 'body', exact: true })).toHaveAttribute('title', 'body is inactive in this skin');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(redPixels).toBeGreaterThan(100);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect.poll(redPixels).toBe(0);
    await page.getByRole('combobox', { name: 'Skin', exact: true }).selectOption('outfit');
    await expect.poll(redPixels).toBeGreaterThan(100);
    await panel.getByRole('combobox', { name: 'Skin membership item' }).selectOption('ik:follow');
    await panel.getByRole('checkbox', { name: 'Use skin membership', exact: true }).check();
    await page.screenshot({ path: test.info().outputPath('skin-membership.png') });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved().skins[1].preserved.ik).toEqual(['follow']);
    expect(saved().bones[1].skinRequired).toBe(true);
    expect(saved().skins[1].preserved.bones).toEqual(['body']);
    expect(saved().skins[0].preserved.bones).toBeUndefined();
    expect(saved().extras.ik?.[0]).toMatchObject({ skin: true });
  } finally { await app.close(); }
  const reopened = await launchApp([file]);
  try {
    const skin = reopened.page.getByRole('combobox', { name: 'Skin', exact: true });
    await expect(skin).toHaveValue('outfit');
    await expect(reopened.page.getByRole('button', { name: 'body', exact: true })).toHaveAttribute('title', 'body (double-click or F2 to rename)');
    await skin.selectOption('default');
    await expect(reopened.page.getByRole('button', { name: 'body', exact: true })).toHaveAttribute('title', 'body is inactive in this skin');
  } finally { await reopened.app.close(); }
});
