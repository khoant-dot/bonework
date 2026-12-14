import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createAnimation, createDoc, createSlot, LINEAR, type SkeletonDoc } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

async function openDopesheet() {
  const doc = createDoc(), animation = createAnimation('mixed'), boneId = doc.bones[0].id;
  const slot = createSlot('art', boneId); doc.slots.push(slot); doc.fps = 30;
  animation.bones[boneId] = {
    translate: [{ time: 0.2, x: 5, y: 12, curve: { type: 'bezier', cx1: 0.2, cy1: -0.2, cx2: 0.8, cy2: 1.2 } },
      { time: 1, x: 20, y: -8, curve: LINEAR }],
    rotate: [{ time: 0.4, angle: 15, curve: LINEAR }, { time: 1.2, angle: 45, curve: LINEAR }],
  };
  animation.slots[slot.id] = { attachment: [{ time: 0.2, name: null }, { time: 1.4, name: null }] };
  animation.drawOrder = [{ time: 0.6, order: null }];
  doc.extras.events = { hit: { int: 0 }, dust: { string: '' } };
  animation.preserved.events = [{ time: 0.8, name: 'hit', int: 7, custom: { retained: true } }, { time: 1, name: 'dust', string: 'puff' }];
  doc.animations.push(animation, createAnimation('empty'));
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-dopesheet-')), 'rig.bonework');
  writeFileSync(file, serializeProject(createProject(doc)));
  const launched = await launchApp([file]);
  await launched.page.setViewportSize({ width: 1540, height: 1040 });
  await launched.page.locator('.scene-sidebar .list').getByRole('listitem').filter({ hasText: 'mixed' }).click();
  await expect(launched.page.getByRole('region', { name: 'Dopesheet', exact: true })).toBeVisible();
  const saved = (): SkeletonDoc => JSON.parse(readFileSync(file, 'utf8')).doc;
  return { ...launched, file, doc, animation, boneId, slotId: slot.id, saved };
}

const key = (page: Page, label: string, frame: number) => page.getByRole('button', { name: `${label} key at frame ${frame}`, exact: true });
const selectionCount = (page: Page) => page.locator('.dopesheet-selection-count');
async function dragKey(page: Page, label: string, frame: number, deltaFrames: number) {
  const target = key(page, label, frame); await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + deltaFrames * 14, box.y + box.height / 2, { steps: 5 });
}

async function selectEarlyKeysWithBox(page: Page) {
  const start = await page.locator('.bone-track-row').filter({ hasText: 'art (slot)' }).locator('.dopesheet-track').boundingBox();
  const end = await key(page, 'root rotate', 12).boundingBox();
  expect(start).not.toBeNull(); expect(end).not.toBeNull();
  await page.mouse.move(start!.x + 8 + 14, start!.y + 2); await page.mouse.down();
  await page.mouse.move(start!.x + 8 + 13 * 14, end!.y + end!.height + 3, { steps: 8 }); await page.mouse.up();
  await expect(selectionCount(page)).toHaveText('3 keys selected');
  await expect(key(page, 'art attachment', 6)).toHaveAttribute('aria-pressed', 'true');
  await expect(key(page, 'root translate', 6)).toHaveAttribute('aria-pressed', 'true');
  await expect(key(page, 'root rotate', 12)).toHaveAttribute('aria-pressed', 'true');
}

test('marquee retimes a mixed group, cancellation is safe, Graph shares selection and one Undo restores all keys', async () => {
  const { app, page, animation, boneId, slotId, saved } = await openDopesheet();
  try {
    await selectEarlyKeysWithBox(page);
    await dragKey(page, 'root translate', 6, 6);
    await page.keyboard.press('Delete'); // Destructive shortcuts must not commit while a gesture is active.
    await page.keyboard.press('Escape'); await page.mouse.up();
    await expect(page.locator('.dopesheet-key')).toHaveCount(9);
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await expect(key(page, 'root translate', 6)).toHaveAttribute('aria-pressed', 'true');

    await dragKey(page, 'root translate', 6, 6); await page.mouse.up();
    await expect(key(page, 'root translate', 12)).toHaveAttribute('aria-pressed', 'true');
    await expect(key(page, 'art attachment', 12)).toHaveAttribute('aria-pressed', 'true');
    await expect(key(page, 'root rotate', 18)).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('tab', { name: 'Graph', exact: true }).click();
    await expect(page.locator('.graph-selection-count')).toHaveText('3 keys selected');
    await expect(page.locator('circle[aria-label="root / x key at frame 12"]')).toHaveClass(/selected-key/);
    await expect(page.locator('circle[aria-label="root / y key at frame 12"]')).toHaveClass(/selected-key/);
    await expect(page.locator('circle[aria-label="root / rotation key at frame 18"]')).toHaveClass(/selected-key/);
    await page.getByRole('tab', { name: 'Dopesheet', exact: true }).click();
    await expect(selectionCount(page)).toHaveText('3 keys selected');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved().animations[0].bones[boneId].translate).toEqual([
      { ...animation.bones[boneId].translate![0], time: 0.4 }, animation.bones[boneId].translate![1],
    ]);
    expect(saved().animations[0].slots[slotId].attachment).toEqual([{ time: 0.4, name: null }, { time: 1.4, name: null }]);
    expect(saved().animations[0].bones[boneId].rotate![0].time).toBeCloseTo(0.6, 12);
    expect(saved().animations[0].preserved).toEqual(animation.preserved);
    await page.screenshot({ path: test.info().outputPath('dopesheet-mixed-selection.png') });
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved().animations[0]).toEqual(animation);
  } finally { await app.close(); }
});

test('a collision on one selected track rejects the entire pointer move without dirtying the document', async () => {
  const { app, page, animation, saved } = await openDopesheet();
  try {
    await key(page, 'root translate', 6).click();
    await key(page, 'art attachment', 6).click({ modifiers: ['Control'] });
    await expect(selectionCount(page)).toHaveText('2 keys selected');
    // Translation has no key at frame 42, but the selected attachment's destination is occupied.
    await dragKey(page, 'root translate', 6, 36); await page.mouse.up();
    await expect(page.locator('.error')).toContainText('already exists');
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await expect(key(page, 'root translate', 6)).toHaveCount(1);
    await expect(key(page, 'root translate', 42)).toHaveCount(0);
    await expect(key(page, 'art attachment', 6)).toHaveCount(1);
    expect(saved().animations[0]).toEqual(animation);
  } finally { await app.close(); }
});

test('mixed clipboard crosses animations, retains discrete payloads, and Delete/Cut undo as whole operations', async () => {
  const { app, page, animation, boneId, slotId, saved } = await openDopesheet();
  try {
    await page.locator('.dopesheet').focus(); await page.keyboard.press('Control+a');
    await expect(selectionCount(page)).toHaveText('9 keys selected');
    await page.keyboard.press('Control+c');
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await page.locator('.scene-sidebar .list').getByRole('listitem').filter({ hasText: 'empty' }).click();
    await page.getByRole('spinbutton', { name: 'Frame', exact: true }).fill('60');
    await page.getByRole('button', { name: 'Paste keys', exact: true }).click();
    await expect(selectionCount(page)).toHaveText('9 keys selected');
    await expect(page.locator('.dopesheet-key')).toHaveCount(9);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved().animations[1].bones[boneId]?.translate).toEqual(animation.bones[boneId].translate!.map(k => ({ ...k, time: k.time + 1.8 })));
    const pasted = saved().animations[1];
    expect(pasted.slots[slotId].attachment).toEqual([{ time: 2, name: null }, { time: 3.2, name: null }]);
    expect(pasted.drawOrder).toEqual([{ time: 2.4, order: null }]);
    expect(pasted.preserved.events).toEqual([
      { time: 2.6, name: 'hit', int: 7, custom: { retained: true } }, { time: 2.8, name: 'dust', string: 'puff' },
    ]);
    expect(saved().animations[0]).toEqual(animation);

    await page.locator('.dopesheet').focus(); await page.keyboard.press('Delete');
    await expect(page.locator('.dopesheet-key')).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.locator('.dopesheet-key')).toHaveCount(9);
    await page.locator('.dopesheet').focus(); await page.keyboard.press('Control+a'); await page.keyboard.press('Control+x');
    await expect(page.locator('.dopesheet-key')).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.locator('.dopesheet-key')).toHaveCount(9);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved().animations[1]).toEqual(pasted);
    await expect(page.getByRole('button', { name: 'Paste keys', exact: true })).toBeEnabled();
  } finally { await app.close(); }
});
