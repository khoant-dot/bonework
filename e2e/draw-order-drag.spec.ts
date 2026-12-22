import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { createProject, serializeProject } from '../src/io/project';
import { buildDoc } from '../tests/helpers/build';
import { solidPng } from '../tests/helpers/images';
import { launchApp } from './fixtures';

/** A rig with three slots drawn back to front: s1, s2, s3. Each shows an image called like its slot. */
function writeRig(): string {
  const root = mkdtempSync(join(tmpdir(), 'bonework-draw-order-'));
  const names = ['s1', 's2', 's3'];
  const doc = buildDoc({
    bones: [['root', null]],
    slots: names.map(name => [name, 'root', { attachmentName: name }]),
    regions: names.map(name => [name, name, { width: 20, height: 20 }]),
  });
  mkdirSync(join(root, 'images'));
  for (const name of names) writeFileSync(join(root, 'images', `${name}.png`), solidPng(8, 8, [90, 140, 200, 255]));
  const file = join(root, 'rig.bonework');
  writeFileSync(file, serializeProject(createProject(doc)));
  return file;
}

const slotNames = (page: Page) => page.locator('.draw-order-panel .draw-order-slot').evaluateAll(rows => rows.map(row => row.getAttribute('aria-label')));
/** Drags the Draw Order row of one slot onto the upper or the lower half of another row. */
async function dragRow(page: Page, from: string, onto: string, half: 'upper' | 'lower'): Promise<void> {
  const row = (name: string): Locator => page.locator('.draw-order-panel').getByRole('button', { name, exact: true });
  const box = (await row(onto).boundingBox())!;
  await row(from).dragTo(row(onto), { targetPosition: { x: box.width / 2, y: half === 'upper' ? 4 : box.height - 4 } });
}

test('Draw Order: a row is dragged to a new place, in Setup as the setup order and while animating as a key', async () => {
  const file = writeRig();
  const saved = () => JSON.parse(readFileSync(file, 'utf8')).doc;
  const { app, page } = await launchApp([file]);
  try {
    await expect.poll(() => slotNames(page)).toEqual(['s1', 's2', 's3']);

    // Dropped on the lower half of the last row, s1 goes behind nothing: it is drawn last.
    await dragRow(page, 's1', 's3', 'lower');
    await expect.poll(() => slotNames(page)).toEqual(['s2', 's3', 's1']);
    // Dropped on the upper half of a row, it goes before that row.
    await dragRow(page, 's1', 's3', 'upper');
    await expect.poll(() => slotNames(page)).toEqual(['s2', 's1', 's3']);
    // One undo step for each drop.
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => slotNames(page)).toEqual(['s2', 's3', 's1']);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved().slots.map((slot: { name: string }) => slot.name)).toEqual(['s2', 's3', 's1']);

    // While animating, a drop keys the draw order at the current frame and leaves the setup order alone.
    await page.keyboard.press('Tab');
    await expect(page.locator('.draw-order-panel .key-chip')).toHaveCount(0);
    await dragRow(page, 's2', 's1', 'lower');
    await expect.poll(() => slotNames(page)).toEqual(['s3', 's1', 's2']);
    await expect(page.locator('.draw-order-panel .key-chip')).toHaveCount(1);
    await page.keyboard.press('Tab');
    await expect.poll(() => slotNames(page)).toEqual(['s2', 's3', 's1']);
    expect((await page.evaluate(() => window.__boneworkDebug.state())).error).toBeNull();
  } finally { await app.close(); }
});

test('Draw Order: a row names its slot and, when it differs, the attachment the slot shows', async () => {
  const { app, page } = await launchApp([writeRig()]);
  try {
    const tree = page.locator('.bone-list'), row = page.locator('.draw-order-panel').getByRole('button', { name: 's2', exact: true });
    // The attachment is called like its slot, so the name is not written twice.
    await expect(row.locator('.draw-order-name')).toHaveText('s2');
    await expect(row.locator('.draw-order-attachment')).toHaveCount(0);
    await expect(row).toHaveAttribute('title', 's2');
    await tree.getByRole('button', { name: 'Slot s2', exact: true }).click();
    await tree.getByRole('button', { name: 'Image s2', exact: true }).dblclick();
    const input = tree.getByRole('textbox', { name: 'Rename attachment s2', exact: true });
    await input.fill('duck'); await input.press('Enter');
    // The row still names the slot, and now also the renamed attachment it shows.
    await expect(row.locator('.draw-order-name')).toHaveText('s2');
    await expect(row.locator('.draw-order-attachment')).toHaveText('duck');
    await expect(row).toHaveAttribute('title', 's2 shows duck');
  } finally { await app.close(); }
});
