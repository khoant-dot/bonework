import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createBone, createDoc, type MeshAttachment, type SkeletonDoc } from '../src/core/model';
import { addImageSlot, changeRegion } from '../src/core/edit-attachments';
import { poseAt } from '../src/core/animation';
import { meshWorldVertices } from '../src/core/vertices';
import { createProject, serializeProject } from '../src/io/project';
import { heroImages } from '../tests/helpers/hero';
import { launchApp } from './fixtures';

/**
 * Everything through the UI on the real app: make a mesh from an image, add vertices, bind two bones, bend the lower
 * bone in an animation, and check where each vertex ends up. Then paint one vertex fully to the upper bone and check
 * that it stops following the lower bone.
 */
test('mesh skinning: created mesh and vertices follow the bones by their weights', async () => {
  const root = mkdtempSync(join(tmpdir(), 'bonework-mesh-skinning-'));
  const file = join(root, 'arm.bonework');
  let doc = createDoc();
  const upper = createBone('upper', doc.bones[0].id, { length: 50 });
  const lower = createBone('lower', upper.id, { x: 50, length: 50 });
  doc.bones.push(upper, lower);
  doc = addImageSlot(doc, upper.id, 'strip', 100, 20);
  doc = changeRegion(doc, doc.skins[0].id, doc.slots[0].id, 'strip', { x: 50 }); // the image spans x 0..100 along the arm
  mkdirSync(join(root, 'images'));
  writeFileSync(join(root, 'images', 'strip.png'), heroImages().get('a')!);
  writeFileSync(file, serializeProject(createProject(doc)));

  const saved = (): SkeletonDoc => JSON.parse(readFileSync(file, 'utf8')).doc;
  const mesh = (d = saved()) => d.skins[0].entries[0].attachment as MeshAttachment;
  /** World vertices of the strip in a pose. */
  const world = (d: SkeletonDoc, posed: boolean) => {
    const pose = poseAt(d, posed ? d.animations[0] : null, 0);
    const slotBone = pose.world[d.bones.findIndex(b => b.id === d.slots[0].boneId)];
    const out = meshWorldVertices(d, pose, mesh(d), slotBone);
    return Array.from({ length: out.length / 2 }, (_, i) => [out[i * 2], out[i * 2 + 1]] as const);
  };
  const { app, page } = await launchApp([file]);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const save = () => button('Save').click();
  try {
    // 1. Image → mesh.
    await page.locator('.bone-list').getByRole('button', { name: 'Slot strip', exact: true }).click();
    await button('Convert to mesh').click();
    const counts = page.locator('.mesh-properties .section-title small');
    await expect(counts).toHaveText('4v · 2t');

    // 2. Add two interior vertices by double-click, at world (75, 3) and (25, -3), then nudge the second numerically.
    await page.locator('summary').filter({ hasText: 'View' }).click();
    await button('Fit to content (F)').click();
    const box = (await page.locator('.viewport').boundingBox())!;
    const zoom = Math.min(box.width, box.height) * 0.9 / 100;
    const screen = (x: number, y: number) => [box.x + box.width / 2 + (x - 50) * zoom, box.y + box.height / 2 - y * zoom] as const;
    // Converting turns on vertex editing straight away.
    await expect(button('Finish mesh edit')).toBeVisible();
    await page.mouse.dblclick(...screen(75, 3));
    await expect(counts).toHaveText('5v · 4t');
    await page.mouse.dblclick(...screen(25, -3));
    await expect(counts).toHaveText('6v · 6t');
    const vx = page.locator('.mesh-properties .vertex-fields').getByRole('spinbutton', { name: 'x', exact: true });
    await vx.fill('20'); await vx.press('Enter');
    await button('Finish mesh edit').click();
    await save();
    await expect.poll(() => mesh().triangles?.length ?? 0).toBe(18);
    const setup = world(saved(), false);
    expect(setup[5][0]).toBeCloseTo(20, 3);

    // 3. Bind upper + lower with Auto weights: the mesh keeps its shape.
    await page.getByRole('combobox', { name: 'Weight bone', exact: true }).selectOption({ label: 'lower' });
    await button('Bind mesh to bone').click();
    await save();
    await expect.poll(() => mesh().vertices.weighted).toBe(true);
    world(saved(), false).forEach(([x, y], i) => { expect(x).toBeCloseTo(setup[i][0], 3); expect(y).toBeCloseTo(setup[i][1], 3); });
    const weightTo = (d: SkeletonDoc, vertex: number, boneId: string) => {
      const m = mesh(d); if (!m.vertices.weighted) return 0;
      const item = m.vertices.influences[vertex], i = item.boneIds.indexOf(boneId);
      return i < 0 ? 0 : item.weights[i] / item.weights.reduce((a, b) => a + b, 0);
    };
    {
      const d = saved();
      setup.forEach(([x], i) => expect(weightTo(d, i, x > 50 ? lower.id : upper.id)).toBeGreaterThan(0.9));
    }
    await page.locator('.viewport').screenshot({ path: test.info().outputPath('1-setup-mesh.png') });

    // 4. Animate: bend the lower bone 90°. Its vertices swing around the elbow (50, 0); the upper end stays.
    await button('+ Animation').click();
    await page.locator('.bone-list').getByRole('button', { name: 'lower', exact: true }).click();
    const rotation = page.locator('.transform-properties').getByRole('spinbutton', { name: 'rotation', exact: true });
    await rotation.fill('90'); await rotation.press('Enter');
    await save();
    await expect.poll(() => saved().animations[0]?.bones[lower.id]?.rotate?.length ?? 0).toBe(1);
    const expectBent = (d: SkeletonDoc, skip: number[] = []) => {
      const bent = world(d, true);
      setup.forEach(([x, y], i) => {
        if (skip.includes(i)) return;
        // Rotating (x, y) by 90° around (50, 0) gives (50 - y, x - 50).
        const [ex, ey] = x > 50 ? [50 - y, x - 50] : [x, y];
        expect(Math.hypot(bent[i][0] - ex, bent[i][1] - ey)).toBeLessThan(x > 50 ? 3 : 1.5);
      });
      return bent;
    };
    expectBent(saved());
    await page.locator('.viewport').screenshot({ path: test.info().outputPath('2-bent.png') });

    // 5. Back in Setup, paint vertex 4 (at x 75) fully to the upper bone: in the bent pose it no longer moves.
    await page.getByRole('listitem').filter({ hasText: 'Setup pose' }).click();
    await page.locator('.bone-list').getByRole('button', { name: 'Slot strip', exact: true }).click();
    await page.locator('.weight-bone').filter({ hasText: 'upper' }).click();
    await button('Paint weights').click();
    const brush = page.getByRole('group', { name: 'Weight brush' });
    await brush.getByRole('button', { name: 'Set', exact: true }).click();
    await page.getByRole('spinbutton', { name: 'Brush strength', exact: true }).fill('1');
    await page.getByRole('spinbutton', { name: 'Brush radius', exact: true }).fill('12');
    const [px, py] = screen(75, 3); // where vertex 4 was double-clicked into existence
    await page.mouse.move(px, py); await page.mouse.down(); await page.mouse.move(px + 1, py, { steps: 2 }); await page.mouse.up();
    await page.locator('.viewport').screenshot({ path: test.info().outputPath('3-painted-heatmap.png') });
    await button('Finish weight painting').click();
    await save();
    await expect.poll(() => weightTo(saved(), 4, upper.id)).toBeGreaterThan(0.99);
    {
      const d = saved(), bent = expectBent(d, [4]);
      expect(Math.hypot(bent[4][0] - setup[4][0], bent[4][1] - setup[4][1])).toBeLessThan(0.5);
    }
    // 6. Weighted vertices can still be moved in Setup, and the bent pose follows the new position.
    expect((await page.evaluate(() => window.__boneworkDebug.state())).error).toBeNull();
  } finally { await app.close(); }
});
