import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createBone, createDoc } from '../src/core/model';
import { addPathSlot } from '../src/core/path-constraint';
import { decodeMeshVertices } from '../src/io/spine-json/mesh';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

test('closed path points can be dragged, undone and saved', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-path-edit-')), 'rig.bonework');
  const base = createDoc();
  const doc = addPathSlot(base, base.bones[0].id, true);
  writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.locator('.draw-order-row').getByRole('button', { name: 'path', exact: true }).click();
    await page.getByRole('button', { name: 'Edit path points' }).click();
    await page.locator('summary').filter({ hasText: 'View' }).click();
    await page.getByRole('button', { name: 'Fit to content (F)' }).click();
    const box = await page.locator('.viewport').boundingBox();
    expect(box).not.toBeNull();
    const zoom = Math.min(box!.width, box!.height) * 0.9 / 40;
    const x = box!.x + box!.width / 2 - 20 * zoom, y = box!.y + box!.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x + 30, y - 15, { steps: 5 }); await page.mouse.up();
    const pointX = page.getByRole('spinbutton', { name: 'Path point x' });
    await expect(pointX).not.toHaveValue('-20');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(pointX).toHaveValue('-20');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(pointX).not.toHaveValue('-20');
    await page.getByRole('combobox', { name: 'Path point' }).selectOption('2');
    await page.getByRole('spinbutton', { name: 'Path point y' }).fill('25');
    await page.getByRole('spinbutton', { name: 'Path point y' }).press('Tab');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect.poll(() => JSON.parse(readFileSync(file, 'utf8')).doc.skins[0].entries[0]
      .attachment.raw.vertices[2]).not.toBe(-20);
    const saved = JSON.parse(readFileSync(file, 'utf8')).doc.skins[0].entries[0].attachment.raw;
    expect(saved.lengths).toHaveLength(2);
    expect(saved.vertices[5]).toBe(25);
  } finally { await app.close(); }
});

test('weighted path points can be dragged while retaining their bone weights', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-weighted-path-')), 'rig.bonework');
  const base = createDoc();
  const arm = createBone('arm', base.bones[0].id, { x: 10 });
  base.bones.push(arm);
  const doc = addPathSlot(base, base.bones[0].id, true);
  const path = doc.skins[0].entries[0].attachment;
  if (path.type !== 'preserved') throw new Error('Expected path');
  const xy = path.raw.vertices as number[];
  path.raw.vertices = Array.from({ length: 6 }, (_, i) => [2, 0, xy[i * 2], xy[i * 2 + 1], 0.4,
    1, xy[i * 2] - 10, xy[i * 2 + 1], 0.6]).flat();
  writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.locator('.draw-order-row').getByRole('button', { name: 'path', exact: true }).click();
    await page.getByRole('button', { name: 'Edit path points' }).click();
    await expect(page.getByText('Each point moves with all its existing bone influences.', { exact: false })).toBeVisible();
    await page.locator('summary').filter({ hasText: 'View' }).click();
    await page.getByRole('button', { name: 'Fit to content (F)' }).click();
    const box = await page.locator('.viewport').boundingBox();
    expect(box).not.toBeNull();
    const zoom = Math.min(box!.width, box!.height) * 0.9 / 40;
    const x = box!.x + box!.width / 2 - 20 * zoom, y = box!.y + box!.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x + 30, y - 15, { steps: 5 }); await page.mouse.up();
    await expect(page.getByRole('spinbutton', { name: 'Path point x' })).not.toHaveValue('-20');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => {
      const saved = JSON.parse(readFileSync(file, 'utf8')).doc;
      const vertices = decodeMeshVertices(saved.skins[0].entries[0].attachment.raw.vertices, 12,
        saved.bones.map((bone: { id: string }) => bone.id));
      return vertices.weighted ? vertices.influences[1].xs[0] : -20;
    }).not.toBe(-20);
    const saved = JSON.parse(readFileSync(file, 'utf8')).doc;
    const vertices = decodeMeshVertices(saved.skins[0].entries[0].attachment.raw.vertices, 12,
      saved.bones.map((bone: { id: string }) => bone.id));
    if (!vertices.weighted) throw new Error('Expected weighted path');
    expect(vertices.influences[1].weights).toEqual([0.4, 0.6]);
    expect(vertices.influences[1].boneIds).toEqual([doc.bones[0].id, arm.id]);
  } finally { await app.close(); }
});
