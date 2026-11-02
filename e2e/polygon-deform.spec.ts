import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createAnimation, createBone, createDoc } from '../src/core/model';
import { addPolygonSlot } from '../src/core/polygon-attachment';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

test('polygon deform can be keyed, edited numerically and in the graph, and saved', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-polygon-deform-')), 'rig.bonework');
  const base = createDoc(), doc = addPolygonSlot(base, base.bones[0].id, 'clipping');
  doc.animations.push(createAnimation('warp')); writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.getByRole('listitem').filter({ hasText: 'warp' }).click();
    await page.locator('.draw-order-row').getByRole('button', { name: 'clipping', exact: true }).click();
    await page.getByRole('spinbutton', { name: 'Frame' }).fill('15');
    await page.getByRole('button', { name: 'Key deform' }).click();
    const x = page.locator('.mesh-properties').getByRole('spinbutton', { name: 'x', exact: true });
    await x.fill('-25'); await x.press('Tab');
    await expect(page.getByRole('button', { name: 'Delete deform key at frame 15' })).toBeVisible();
    await page.getByRole('tab', { name: 'Graph' }).click();
    await page.getByRole('combobox', { name: 'Graph property' }).selectOption({ label: 'clipping / deform vertex 1 / x' });
    await page.locator('circle[aria-label="clipping / deform vertex 1 / x key at frame 15"]').click();
    await page.getByRole('spinbutton', { name: 'Graph key value' }).fill('10');
    await page.getByRole('spinbutton', { name: 'Graph key value' }).press('Tab');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => JSON.parse(readFileSync(file, 'utf8')).doc.animations[0].preserved.deform
      ?.default?.clipping?.clipping?.[0]?.vertices?.[0]).toBe(10);
  } finally { await app.close(); }
});

test('weighted clipping points can be dragged while preserving their influences', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-weighted-clip-')), 'rig.bonework');
  const base = createDoc(); base.bones.push(createBone('arm', base.bones[0].id, { x: 10 }));
  const doc = addPolygonSlot(base, base.bones[0].id, 'clipping');
  const clip = doc.skins[0].entries[0].attachment;
  if (clip.type !== 'preserved') throw Error('Expected clipping');
  const xy = clip.raw.vertices as number[];
  clip.raw.vertices = Array.from({ length: xy.length / 2 }, (_, i) => [2, 0, xy[2 * i], xy[2 * i + 1], 0.6,
    1, xy[2 * i] - 10, xy[2 * i + 1], 0.4]).flat();
  doc.animations.push(createAnimation('warp')); writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.getByRole('listitem').filter({ hasText: 'warp' }).click();
    await page.locator('.draw-order-row').getByRole('button', { name: 'clipping', exact: true }).click();
    await page.getByRole('spinbutton', { name: 'Frame' }).fill('15');
    await page.getByRole('button', { name: 'Edit deform on canvas' }).click();
    await page.locator('summary').filter({ hasText: 'View' }).click();
    await page.getByRole('button', { name: 'Fit to content (F)' }).click();
    const box = (await page.locator('.viewport').boundingBox())!;
    const zoom = Math.min(box.width, box.height) * 0.9 / 80;
    const x = box.x + box.width / 2 - 40 * zoom, y = box.y + box.height / 2 + 40 * zoom;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 20, y, { steps: 4 }); await page.mouse.up();
    await expect(page.getByRole('button', { name: 'Delete deform key at frame 15' })).toBeVisible();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => JSON.parse(readFileSync(file, 'utf8')).doc.animations[0].preserved.deform
      ?.default?.clipping?.clipping?.[0]?.vertices?.[0]).toBeGreaterThan(0);
    const saved = JSON.parse(readFileSync(file, 'utf8')).doc;
    expect(saved.skins[0].entries[0].attachment.raw.vertices).toEqual(clip.raw.vertices);
  } finally { await app.close(); }
});

test('dragging a deform point uses the animated bone transform and supports undo and save', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-polygon-drag-')), 'rig.bonework');
  const base = createDoc(); base.bones[0].x = 30; base.bones[0].rotation = 90;
  const doc = addPolygonSlot(base, base.bones[0].id, 'boundingbox');
  doc.animations.push(createAnimation('warp')); writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.getByRole('listitem').filter({ hasText: 'warp' }).click();
    await page.locator('.draw-order-row').getByRole('button', { name: 'boundingbox', exact: true }).click();
    await page.getByRole('spinbutton', { name: 'Frame' }).fill('15');
    await page.getByRole('button', { name: 'Edit deform on canvas' }).click();
    await page.locator('summary').filter({ hasText: 'View' }).click();
    await page.getByRole('button', { name: 'Fit to content (F)' }).click();
    const box = (await page.locator('.viewport').boundingBox())!;
    const zoom = Math.min(box.width, box.height) * 0.9 / 80;
    const x = box.x + box.width / 2 + 40 * zoom, y = box.y + box.height / 2 + 40 * zoom;
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x - 25, y, { steps: 4 }); await page.mouse.up();
    await expect(page.getByRole('button', { name: 'Delete deform key at frame 15' })).toBeVisible();
    const localY = page.locator('.mesh-properties').getByRole('spinbutton', { name: 'y', exact: true });
    await expect.poll(async () => Number(await localY.inputValue())).toBeGreaterThan(-40);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Delete deform key at frame 15' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Delete deform key at frame 15' })).toBeVisible();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => JSON.parse(readFileSync(file, 'utf8')).doc.animations[0].preserved.deform
      ?.default?.boundingbox?.boundingbox?.[0]?.vertices?.[1]).toBeGreaterThan(0);
    const offset = JSON.parse(readFileSync(file, 'utf8')).doc.animations[0].preserved.deform.default.boundingbox.boundingbox[0].vertices;
    expect(offset[0]).toBeCloseTo(0, 3);
  } finally { await app.close(); }
});
