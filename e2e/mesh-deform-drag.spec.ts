import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createAnimation, createBone, createDoc } from '../src/core/model';
import { addImageSlot } from '../src/core/edit-attachments';
import { addVertexInfluence, bindMeshToBone, convertRegionToMesh } from '../src/core/edit-mesh';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

test('unweighted mesh deform can be dragged on the canvas and saved', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-mesh-deform-')), 'rig.bonework');
  const base = createDoc(), image = addImageSlot(base, base.bones[0].id, 'quad', 20, 20);
  const doc = convertRegionToMesh(image, image.skins[0].id, image.slots[0].id, 'quad');
  doc.animations.push(createAnimation('warp')); writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.getByRole('listitem').filter({ hasText: 'warp' }).click();
    await page.locator('.draw-order-row').getByRole('button', { name: 'quad', exact: true }).click();
    await page.getByRole('spinbutton', { name: 'Frame' }).fill('15');
    await page.getByRole('button', { name: 'Edit deform on canvas' }).click();
    await page.locator('summary').filter({ hasText: 'View' }).click();
    await page.getByRole('button', { name: 'Fit to content (F)' }).click();
    const box = (await page.locator('.viewport').boundingBox())!;
    const zoom = Math.min(box.width, box.height) * 0.9 / 20;
    const x = box.x + box.width / 2 - 10 * zoom, y = box.y + box.height / 2 + 10 * zoom;
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x + 20, y, { steps: 4 }); await page.mouse.up();
    await expect(page.getByRole('button', { name: 'Delete deform key at frame 15' })).toBeVisible();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => JSON.parse(readFileSync(file, 'utf8')).doc.animations[0].preserved.deform
      ?.default?.quad?.quad?.[0]?.vertices?.[0]).toBeGreaterThan(0);
  } finally { await app.close(); }
});

test('weighted mesh vertices can be dragged without changing their bone weights', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-weighted-deform-')), 'rig.bonework');
  const base = createDoc(), arm = createBone('arm', base.bones[0].id, { rotation: 35, x: 5 }); base.bones.push(arm);
  const image = addImageSlot(base, base.bones[0].id, 'quad', 20, 20);
  let doc = convertRegionToMesh(image, image.skins[0].id, image.slots[0].id, 'quad');
  doc = bindMeshToBone(doc, doc.skins[0].id, doc.slots[0].id, 'quad', base.bones[0].id);
  doc = addVertexInfluence(doc, doc.skins[0].id, doc.slots[0].id, 'quad', 0, arm.id, 0.35);
  doc.animations.push(createAnimation('warp')); writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.getByRole('listitem').filter({ hasText: 'warp' }).click();
    await page.locator('.draw-order-row').getByRole('button', { name: 'quad', exact: true }).click();
    await page.getByRole('spinbutton', { name: 'Frame' }).fill('15');
    await page.getByRole('button', { name: 'Edit deform on canvas' }).click();
    await page.locator('summary').filter({ hasText: 'View' }).click();
    await page.getByRole('button', { name: 'Fit to content (F)' }).click();
    const box = (await page.locator('.viewport').boundingBox())!;
    const zoom = Math.min(box.width, box.height) * 0.9 / 20;
    const x = box.x + box.width / 2 - 10 * zoom, y = box.y + box.height / 2 + 10 * zoom;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 20, y, { steps: 4 }); await page.mouse.up();
    await expect(page.getByRole('button', { name: 'Delete deform key at frame 15' })).toBeVisible();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => JSON.parse(readFileSync(file, 'utf8')).doc.animations[0].preserved.deform
      ?.default?.quad?.quad?.[0]?.vertices?.[0]).toBeGreaterThan(0);
    const saved = JSON.parse(readFileSync(file, 'utf8')).doc;
    expect(saved.skins[0].entries[0].attachment.vertices.influences[0].weights).toEqual([0.65, 0.35]);
  } finally { await app.close(); }
});
