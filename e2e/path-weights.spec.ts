import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createBone, createDoc } from '../src/core/model';
import { addPathSlot } from '../src/core/path-constraint';
import { decodeMeshVertices } from '../src/io/spine-json/mesh';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

test('path bone binding, brush painting, undo and numeric weights persist', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-path-weights-')), 'rig.bonework');
  const base = createDoc();
  const arm = createBone('arm', base.bones[0].id, { x: 10 });
  base.bones.push(arm);
  const doc = addPathSlot(base, base.bones[0].id, true);
  writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.locator('.draw-order-row').getByRole('button', { name: 'path', exact: true }).click();
    await page.getByRole('button', { name: 'Bind path to bone' }).click();
    await page.getByRole('combobox', { name: 'Path weight bone' }).selectOption(arm.id);
    await page.getByRole('combobox', { name: 'Path weight point' }).selectOption({ value: '1' });
    await expect(page.getByRole('combobox', { name: 'Path weight point' })).toHaveValue('1');
    await page.getByRole('button', { name: 'Paint path weights' }).click();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Bind path to bone' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Finish weight painting' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await page.getByRole('button', { name: 'Paint path weights' }).click();
    await page.locator('summary').filter({ hasText: 'View' }).click();
    await page.getByRole('button', { name: 'Fit to content (F)' }).click();
    const box = await page.locator('.viewport').boundingBox();
    expect(box).not.toBeNull();
    const zoom = Math.min(box!.width, box!.height) * 0.9 / 40;
    const x = box!.x + box!.width / 2 - 20 * zoom, y = box!.y + box!.height / 2;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.up();
    await expect(page.getByRole('combobox', { name: 'Path weight point' })).toHaveValue('1');
    const armWeight = page.getByRole('spinbutton', { name: 'Path weight for arm' });
    await expect(armWeight).toBeVisible();
    expect(Number(await armWeight.inputValue())).toBeCloseTo(0.25, 1);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(armWeight).toHaveCount(0);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(armWeight).toBeVisible();
    await page.getByRole('combobox', { name: 'Path brush mode' }).selectOption('erase');
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.up();
    await expect(armWeight).toHaveCount(0);
    await page.getByRole('button', { name: 'Finish weight painting' }).click();
    await page.getByRole('button', { name: 'Add path influence' }).click();
    await armWeight.fill('0.7'); await armWeight.press('Tab');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => {
      const saved = JSON.parse(readFileSync(file, 'utf8')).doc;
      const vertices = decodeMeshVertices(saved.skins[0].entries[0].attachment.raw.vertices, 12,
        saved.bones.map((bone: { id: string }) => bone.id));
      return vertices.weighted ? vertices.influences[1].weights[1] : 0;
    }).toBeCloseTo(0.7);
  } finally { await app.close(); }
});
