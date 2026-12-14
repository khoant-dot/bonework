import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { heroDoc, heroImages } from '../tests/helpers/hero';
import { createSkin, type SkeletonDoc } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp, sidebarTab } from './fixtures';

test('skins can be renamed, duplicated and deleted with undo, clear errors, and save/reopen', async () => {
  const root = mkdtempSync(join(tmpdir(), 'bonework-skin-management-'));
  const file = join(root, 'skins.bonework'), doc = heroDoc();
  doc.skins.push(createSkin('outfit'), createSkin('spare'));
  mkdirSync(join(root, 'images'));
  for (const [name, png] of heroImages()) writeFileSync(join(root, 'images', `${name}.png`), png);
  writeFileSync(file, serializeProject(createProject(doc)));
  const saved = (): SkeletonDoc => JSON.parse(readFileSync(file, 'utf8')).doc;
  const names = () => saved().skins.map(skin => skin.name);
  const { app, page } = await launchApp([file]);
  try {
    await sidebarTab(page, 'Skins');
    const list = page.locator('.skin-list');
    const item = (name: string) => list.locator(`button[title="${name}"]`);
    await expect(list.locator('.skin-select')).toHaveCount(3);

    // The default skin holds shared attachments: it cannot be renamed or deleted.
    await item('default').click();
    await expect(page.getByRole('textbox', { name: 'Skin name', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Delete skin', exact: true })).toBeDisabled();
    await expect(page.getByRole('textbox', { name: 'Skin name', exact: true })).toHaveAttribute('title', /shared attachments/);

    // Rename.
    await item('outfit').click();
    await expect(item('outfit')).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('textbox', { name: 'Skin name', exact: true }).fill('outfit/gold');
    await page.getByRole('button', { name: 'Rename skin', exact: true }).click();
    await expect(item('outfit/gold')).toHaveAttribute('aria-pressed', 'true');
    await expect(item('outfit')).toHaveCount(0);

    // Renaming onto an existing name is rejected and changes nothing.
    await page.getByRole('textbox', { name: 'Skin name', exact: true }).fill('spare');
    await page.getByRole('button', { name: 'Rename skin', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('A skin named "spare" already exists.');
    await expect(item('outfit/gold')).toHaveCount(1);

    // Undo / Redo of a rename.
    await page.getByRole('textbox', { name: 'Skin name', exact: true }).fill('outfit/gold');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(item('outfit')).toHaveCount(1);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(item('outfit/gold')).toHaveCount(1);

    // Duplicate: the copy is selected, and a clashing name is rejected.
    await page.getByRole('button', { name: 'Duplicate skin', exact: true }).click();
    const copyName = page.getByRole('textbox', { name: 'Skin copy name', exact: true });
    await expect(copyName).toHaveValue('outfit/gold copy');
    await copyName.fill('spare');
    await page.getByRole('button', { name: 'Confirm duplicate skin', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('A skin named "spare" already exists.');
    await copyName.fill('outfit/alt');
    await page.getByRole('button', { name: 'Confirm duplicate skin', exact: true }).click();
    await expect(list.locator('.skin-select')).toHaveCount(4);
    await expect(item('outfit/alt')).toHaveAttribute('aria-pressed', 'true');

    // Delete asks for confirmation; cancelling keeps the skin; confirming removes it and selects default.
    await page.getByRole('button', { name: 'Delete skin', exact: true }).click();
    await expect(page.getByRole('group', { name: 'Confirm skin deletion' })).toBeVisible();
    await page.getByRole('group', { name: 'Confirm skin deletion' }).getByRole('button', { name: 'Cancel' }).click();
    await expect(list.locator('.skin-select')).toHaveCount(4);
    await page.getByRole('button', { name: 'Delete skin', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm delete skin', exact: true }).click();
    await expect(list.locator('.skin-select')).toHaveCount(3);
    await expect(item('default')).toHaveAttribute('aria-pressed', 'true');

    // Undo brings the deleted skin back.
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(item('outfit/alt')).toHaveCount(1);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(item('outfit/alt')).toHaveCount(0);

    await page.screenshot({ path: test.info().outputPath('skin-management.png') });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(names).toEqual(['default', 'outfit/gold', 'spare']);
  } finally { await app.close(); }

  const reopened = await launchApp([file]);
  try {
    await sidebarTab(reopened.page, 'Skins');
    const list = reopened.page.locator('.skin-list');
    await expect(list.locator('.skin-select')).toHaveCount(3);
    await expect(list.locator('button[title="outfit/gold"]')).toHaveCount(1);
    await expect(list.locator('button[title="outfit/alt"]')).toHaveCount(0);
  } finally { await reopened.app.close(); }
});
