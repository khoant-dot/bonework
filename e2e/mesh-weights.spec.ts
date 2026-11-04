import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createBone, createDoc } from '../src/core/model';
import { addImageSlot } from '../src/core/edit-attachments';
import { convertRegionToMesh } from '../src/core/edit-mesh';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

test('mesh weights: bind two bones, add a vertex, paint, smooth, prune, unbind', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-mesh-weights-')), 'rig.bonework');
  const base = createDoc();
  base.bones.push(createBone('arm', base.bones[0].id, { length: 20 }));
  const image = addImageSlot(base, base.bones[0].id, 'quad', 40, 20);
  writeFileSync(file, serializeProject(createProject(convertRegionToMesh(image, image.skins[0].id, image.slots[0].id, 'quad'))));
  const mesh = () => JSON.parse(readFileSync(file, 'utf8')).doc.skins[0].entries[0].attachment;
  const save = () => page.getByRole('button', { name: 'Save', exact: true }).click();
  const { app, page } = await launchApp([file]);
  try {
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await page.locator('.draw-order-row').getByRole('button', { name: 'quad', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Mesh: quad' })).toBeVisible();
    await page.locator('summary').filter({ hasText: 'View' }).click();
    await button('Fit to content (F)').click();
    const box = (await page.locator('.viewport').boundingBox())!;
    const zoom = Math.min(box.width, box.height) * 0.9 / 40;
    // A point off both diagonals of the quad, at world (5, 3).
    const px = box.x + box.width / 2 + 5 * zoom, py = box.y + box.height / 2 - 3 * zoom;

    // Bind to root and arm: Auto weights, both bones listed with their share.
    await page.getByRole('combobox', { name: 'Weight bone', exact: true }).selectOption({ label: 'arm' });
    await expect(page.locator('.weight-bones li')).toHaveCount(2);
    await button('Bind mesh to bone').click();
    await save();
    await expect.poll(() => mesh().vertices.weighted).toBe(true);
    expect(new Set(mesh().vertices.influences.flatMap((item: { boneIds: string[] }) => item.boneIds)).size).toBe(2);
    await expect(page.locator('.weight-bones small')).toHaveCount(2);

    // Double-click inside the weighted mesh while editing adds an interior vertex.
    await button('Edit vertices').click();
    await page.mouse.dblclick(px, py);
    await expect(page.locator('.mesh-properties .section-title small')).toHaveText('5v · 4t');
    await button('Finish mesh edit').click();

    // Paint: Set mode at full strength drives the arm's weight to ~1 under the brush, in one undo step.
    await page.locator('.weight-bone').filter({ hasText: 'arm' }).click();
    await button('Paint weights').click();
    await page.getByRole('group', { name: 'Weight brush' }).getByRole('button', { name: 'Set', exact: true }).click();
    await page.getByRole('spinbutton', { name: 'Brush strength', exact: true }).fill('1');
    await page.mouse.move(px, py); await page.mouse.down(); await page.mouse.move(px + 1, py, { steps: 2 }); await page.mouse.up();
    await save();
    const armWeight = () => {
      const item = mesh().vertices.influences?.[4], armId = JSON.parse(readFileSync(file, 'utf8')).doc.bones[1].id;
      if (!item) return 0; // The save may not have landed yet.
      const i = item.boneIds.indexOf(armId);
      return i < 0 ? 0 : item.weights[i];
    };
    await expect.poll(armWeight).toBeGreaterThan(0.95);
    await page.locator('.viewport').screenshot({ path: test.info().outputPath('weights-canvas.png') });
    await page.locator('.mesh-properties').screenshot({ path: test.info().outputPath('weights-panel.png') });
    await button('Finish weight painting').click();

    await button('Smooth weights').click();
    await button('Prune weights').click();
    await save();
    await expect.poll(() => mesh().vertices.influences.every((item: { weights: number[] }) =>
      Math.abs(item.weights.reduce((a, b) => a + b, 0) - 1) < 1e-6)).toBe(true);
    expect((await page.evaluate(() => window.__boneworkDebug.state())).error).toBeNull();

    await button('Unbind mesh').click();
    await save();
    await expect.poll(() => mesh().vertices.weighted).toBe(false);
    expect(mesh().vertices.xy).toHaveLength(10);
  } finally { await app.close(); }
});
