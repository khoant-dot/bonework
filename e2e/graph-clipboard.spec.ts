import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createAnimation, createDoc, LINEAR } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

async function openGraph() {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-clipboard-')), 'rig.bonework');
  const doc = createDoc(), animation = createAnimation('move'), boneId = doc.bones[0].id;
  const original = [
    { time: 0, x: 5, y: 12, curve: { type: 'bezier' as const, cx1: .2, cy1: -.2, cx2: .8, cy2: 1.2 } },
    { time: 1, x: 20, y: -8, curve: LINEAR },
  ];
  animation.bones[boneId] = { translate: original };
  doc.animations.push(animation); writeFileSync(file, serializeProject(createProject(doc)));
  const launched = await launchApp([file]);
  await launched.page.getByRole('listitem').filter({ hasText: 'move' }).click();
  await launched.page.getByRole('tab', { name: 'Graph', exact: true }).click();
  await expect(launched.page.locator('.graph-ruler')).toBeVisible();
  const keys = () => JSON.parse(readFileSync(file, 'utf8')).doc.animations[0].bones[boneId]?.translate ?? [];
  return { ...launched, keys, original };
}

test('copy/paste keeps paired keys and curves, survives tab switches and undoes as one edit', async () => {
  const { app, page, keys, original } = await openGraph();
  try {
    await page.locator('.maya-graph').focus(); await page.keyboard.press('Control+a');
    await expect(page.locator('.graph-selection-count')).toHaveText('4 keys selected');
    await page.keyboard.press('Control+c');
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await page.getByRole('tab', { name: 'Dopesheet', exact: true }).click();
    await page.getByRole('tab', { name: 'Graph', exact: true }).click();
    await page.getByRole('spinbutton', { name: 'Frame', exact: true }).fill('60');
    await page.locator('.maya-graph').focus(); await page.keyboard.press('Control+v');
    await expect(page.locator('.selected-key')).toHaveCount(2);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(keys).toEqual([...original, { ...original[0], time: 2 }, { ...original[1], time: 3 }]);
    await page.screenshot({ path: 'work/ui-0285-graph-clipboard.png' });
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(keys).toEqual(original);
  } finally { await app.close(); }
});

test('Delete during a pointer drag does not remove keys or interfere with Escape cancellation', async () => {
  const { app, page, keys, original } = await openGraph();
  try {
    const key = page.locator('circle[aria-label="root / x key at frame 30"]');
    const box = (await key.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 30, box.y + box.height / 2 + 10, { steps: 4 });
    await page.keyboard.press('Delete');
    await expect(page.locator('circle[aria-label*=" key at frame "]')).toHaveCount(4);
    await page.keyboard.press('Escape'); await page.mouse.up();
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(keys).toEqual(original);
  } finally { await app.close(); }
});

test('cut/delete operate on whole shared keys and a collision cannot partially paste', async () => {
  const { app, page, keys, original } = await openGraph();
  try {
    await page.locator('.maya-graph').focus(); await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+v'); // At frame 0, both target frames already exist.
    await expect(page.locator('.error')).toContainText('already exists');
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await page.keyboard.press('Control+x');
    await expect(page.locator('circle[aria-label*=" key at frame "]')).toHaveCount(0);
    await page.getByRole('spinbutton', { name: 'Frame', exact: true }).fill('15');
    await page.locator('.maya-graph').focus(); await page.keyboard.press('Control+v');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(keys).toEqual([{ ...original[0], time: .5 }, { ...original[1], time: 1.5 }]);
    await page.locator('.maya-graph').focus(); await page.keyboard.press('Delete');
    await expect(page.locator('circle[aria-label*=" key at frame "]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(keys).toEqual([{ ...original[0], time: .5 }, { ...original[1], time: 1.5 }]);
  } finally { await app.close(); }
});

test('Replace keys pastes over an occupied frame and Undo restores both axes', async () => {
  const { app, page, keys, original } = await openGraph();
  try {
    await page.locator('circle[aria-label="root / x key at frame 0"]').click();
    await page.locator('.maya-graph').focus(); await page.keyboard.press('Control+c');
    await page.getByRole('button', { name: 'Paste replacing matching keys', exact: true }).click();
    await page.getByRole('tab', { name: 'Dopesheet', exact: true }).click();
    await page.getByRole('tab', { name: 'Graph', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Paste replacing matching keys', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('spinbutton', { name: 'Frame', exact: true }).fill('30');
    await page.getByRole('button', { name: 'Paste', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(keys).toEqual([original[0], { ...original[0], time: 1 }]);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(keys).toEqual(original);
  } finally { await app.close(); }
});

test('Insert time shifts later keys and keeps copied timing', async () => {
  const { app, page, keys, original } = await openGraph();
  try {
    await page.locator('.maya-graph').focus(); await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+c');
    await page.getByRole('button', { name: 'Paste inserting time', exact: true }).click();
    await page.getByRole('spinbutton', { name: 'Frame', exact: true }).fill('30');
    await page.getByRole('button', { name: 'Paste', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(keys).toEqual([original[0], { ...original[0], time: 1 },
      { ...original[1], time: 2 }, { ...original[1], time: 2 + 1 / 30 }]);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(keys).toEqual(original);
  } finally { await app.close(); }
});
