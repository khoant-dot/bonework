import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { addImageSlot } from '../src/core/edit-attachments';
import { createAnimation, createBone, createDoc, type RegionAttachment, type SkeletonDoc } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { encodePng } from '../src/io/png';
import { launchApp } from './fixtures';

function makeFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-setup-move-'));
  const file = join(dir, 'rig.bonework');
  const base = createDoc();
  const arm = createBone('arm', base.bones[0].id, { x: 80, y: 20, length: 60 });
  const withBone = { ...base, bones: [...base.bones, arm] };
  const doc = addImageSlot(withBone, base.bones[0].id, 'badge', 64, 64);
  doc.animations.push(createAnimation('idle'));
  const rgba = new Uint8Array(64 * 64 * 4);
  for (let i = 0; i < rgba.length; i += 4) { rgba[i] = 220; rgba[i + 1] = 140; rgba[i + 2] = 60; rgba[i + 3] = 255; }
  const png = encodePng({ width: 64, height: 64, data: rgba });
  mkdirSync(join(dir, 'images'));
  writeFileSync(join(dir, 'images', 'badge.png'), png);
  writeFileSync(file, serializeProject(createProject(doc)));
  return { file, doc, saved: () => JSON.parse(readFileSync(file, 'utf8')).doc as SkeletonDoc };
}

test('Setup mode moves/rotates images & reparents slots; Animate mode only moves bones', async () => {
  const { file, saved } = makeFixture();
  const { app, page } = await launchApp([file]);
  try {
    const tree = page.getByLabel('Bone hierarchy');
    await tree.getByRole('button', { name: 'Slot badge', exact: true }).click();

    // 1. Setup mode: selecting a slot shows the Image translation pivot, and dragging from ANY empty viewport area moves the image!
    const imagePivot = page.getByLabel('Image translation pivot');
    await expect(imagePivot).toBeVisible();
    const vp = (await page.locator('.viewport').boundingBox())!;
    // Drag from far empty area (top-left of viewport, away from the pivot)
    await page.mouse.move(vp.x + 60, vp.y + 80);
    await page.mouse.down();
    await page.mouse.move(vp.x + 120, vp.y + 80, { steps: 5 });
    await page.mouse.up();

    // Save & verify region.x moved while bone stayed at 0
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => (saved().skins[0].entries[0].attachment as RegionAttachment).x).toBeGreaterThan(3);
    expect(saved().bones[0].x).toBe(0);
    const setupRegionX = (saved().skins[0].entries[0].attachment as RegionAttachment).x;

    // Also test Rotate tool dragging from empty viewport area rotates the Setup image
    await page.getByRole('button', { name: 'Rotate (C)' }).click();
    await page.mouse.move(vp.x + 260, vp.y + 120);
    await page.mouse.down();
    await page.mouse.move(vp.x + 260, vp.y + 40, { steps: 5 });
    await page.mouse.up();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => Math.abs((saved().skins[0].entries[0].attachment as RegionAttachment).rotation)).toBeGreaterThan(2);
    // Undo rotation
    await page.getByRole('button', { name: 'Undo', exact: true }).click();

    // Also test Scale tool click-and-hold from empty viewport area scales the Setup image (without touching pivot)
    await page.getByRole('button', { name: 'Scale (X)' }).click();
    await page.mouse.move(vp.x + 120, vp.y + 120);
    await page.mouse.down();
    await page.mouse.move(vp.x + 60, vp.y + 60, { steps: 5 });
    await page.mouse.up();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => (saved().skins[0].entries[0].attachment as RegionAttachment).scaleX).not.toBeCloseTo(1, 2);
    // Undo scale and switch back to Select/Move via V hotkey
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await page.keyboard.press('v');

    // 2. Setup mode: reparent slot 'badge' from 'root' to 'arm' via Slot bone dropdown
    const boneSelect = page.getByRole('combobox', { name: 'Slot bone', exact: true });
    await expect(boneSelect).toBeVisible();
    await boneSelect.selectOption({ label: 'arm' });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved().slots[0].boneId).toBe(saved().bones[1].id);
    // World placement preserved: arm is at x=80, so local region.x shifted by -80
    expect((saved().skins[0].entries[0].attachment as RegionAttachment).x).toBeCloseTo(setupRegionX - 80, 1);

    // Verify Slot is draggable in Setup mode
    await expect(tree.getByRole('button', { name: 'Slot badge', exact: true })).toHaveAttribute('draggable', 'true');

    // 3. Switch to Animate mode: slot is NOT draggable, Slot bone dropdown is hidden, and gizmo moves ONLY the bone!
    await page.getByRole('listitem').filter({ hasText: 'idle' }).click();
    await tree.getByRole('button', { name: 'Slot badge', exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'Slot bone', exact: true })).toHaveCount(0);
    await expect(tree.getByRole('button', { name: 'Slot badge', exact: true })).toHaveAttribute('draggable', 'false');
    await expect(page.getByLabel('Image translation pivot')).toHaveCount(0);
    const bonePivot = page.getByLabel('Bone translation pivot');
    await expect(bonePivot).toBeVisible();

    const regionBeforeAnim = { ...(saved().skins[0].entries[0].attachment as RegionAttachment) };
    const boneArrowX = (await bonePivot.locator('.gizmo-x .gizmo-hit').boundingBox())!;
    await page.mouse.move(boneArrowX.x + boneArrowX.width / 2, boneArrowX.y + boneArrowX.height / 2);
    await page.mouse.down();
    await page.mouse.move(boneArrowX.x + boneArrowX.width / 2 + 50, boneArrowX.y + boneArrowX.height / 2, { steps: 5 });
    await page.mouse.up();

    // Auto Key is off or on — key translate or check region setup stayed 100% unchanged
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const afterAnim = saved().skins[0].entries[0].attachment as RegionAttachment;
    expect(afterAnim.x).toBe(regionBeforeAnim.x);
    expect(afterAnim.y).toBe(regionBeforeAnim.y);
    expect(afterAnim.rotation).toBe(regionBeforeAnim.rotation);
  } finally {
    await app.close();
  }
});
