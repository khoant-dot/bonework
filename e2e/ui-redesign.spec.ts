import { expect, test } from '@playwright/test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAnimation, createBone, createDoc, LINEAR } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

test('vertical tools, animation tabs, selection, playback and window controls', async () => {
  const { app, page } = await launchApp();
  try {
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await expect(page.locator('.tool-rail')).toBeVisible();
    for (const name of ['Translate (V)', 'Rotate (C)', 'Scale (X)', 'Shear (Z)'])
      await expect(page.locator('.tool-rail').getByRole('button', { name })).toBeVisible();
    await page.getByRole('button', { name: '+ Animation' }).click();
    await expect(page.getByRole('tab', { name: 'Dopesheet' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Graph' })).toBeVisible();
    await page.locator('.bone-list').getByRole('button', { name: 'root', exact: true }).click();
    await expect(page.locator('.selecting-panel')).toContainText('root');
    await page.keyboard.press('k');
    await page.getByRole('tab', { name: 'Graph' }).click();
    await expect(page.locator('.graph-panel')).toBeVisible();
    await expect(page.getByRole('img', { name: 'Selected bone value curves' })).toBeVisible(); // the curve canvas, not the toolbar icons
    await page.screenshot({ path: 'work/ui-graph.png' });
    await page.getByRole('spinbutton', { name: 'Frame' }).fill('12');
    await page.getByRole('button', { name: 'Stop' }).click();
    await expect(page.getByRole('spinbutton', { name: 'Frame' })).toHaveValue('0');
    await page.getByRole('combobox', { name: 'Frames per second' }).selectOption('60');
    await expect(page.getByRole('combobox', { name: 'Frames per second' })).toHaveValue('60');
    await page.locator('summary').filter({ hasText: 'Window' }).click();
    await page.getByRole('checkbox', { name: 'Transform' }).uncheck();
    await expect(page.locator('.sidebar .transform-properties')).toBeHidden();
    await page.getByRole('checkbox', { name: 'Transform' }).check();
    await expect(page.locator('.sidebar .transform-properties')).toBeVisible();
    await page.getByRole('button', { name: 'Switch Setup / Animate mode' }).click();
    await expect(page.locator('.mode-switch')).toContainText('Setup');
    await page.getByRole('button', { name: 'Switch Setup / Animate mode' }).click();
    await expect(page.locator('.mode-switch')).toContainText('Animate');
  } finally { await app.close(); }
});

test('Tree supports multi bone selection and shows each selected name', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-selection-')), 'rig.bonework');
  const doc = createDoc();
  const arm = createBone('arm', doc.bones[0].id, { length: 20 });
  doc.bones.push(arm);
  const move = createAnimation('move');
  move.bones[doc.bones[0].id] = { rotate: [{ time: 0, angle: 0, curve: LINEAR }, { time: 1, angle: 10, curve: LINEAR }] };
  move.bones[arm.id] = { rotate: [{ time: 0, angle: 0, curve: LINEAR }, { time: 1, angle: 20, curve: LINEAR }] };
  doc.animations.push(move);
  writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.locator('.bone-list').getByRole('button', { name: 'root', exact: true }).click();
    await page.locator('.bone-list').getByRole('button', { name: 'arm', exact: true }).click({ modifiers: ['Control'] });
    // The Selecting bar belongs to the animation editors, which Setup hides.
    await page.getByRole('listitem').filter({ hasText: 'move' }).click();
    await expect(page.locator('.selection-chip')).toHaveText(['root', 'arm']);
    await page.locator('.bone-list').getByRole('button', { name: 'arm', exact: true }).click({ modifiers: ['Control'] });
    await expect(page.locator('.selection-chip')).toHaveText(['root']);
    await page.getByRole('tab', { name: 'Graph' }).click();
    await expect(page.locator('circle[aria-label="arm / rotation key at frame 30"]')).toHaveCount(0);
    await page.getByRole('tab', { name: 'Graph' }).click();
    await page.keyboard.press('Space');
    await expect(page.locator('circle[aria-label="arm / rotation key at frame 30"]')).toBeVisible();
  } finally { await app.close(); }
});
