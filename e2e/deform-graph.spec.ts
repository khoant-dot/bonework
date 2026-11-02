import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { addImageSlot } from '../src/core/edit-attachments';
import { convertRegionToMesh } from '../src/core/edit-mesh';
import { setDeformKey } from '../src/core/deform';
import { createAnimation, createDoc } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

test('deform graph edits a keyed vertex without changing other coordinates', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-deform-graph-')), 'rig.bonework');
  const base = createDoc();
  const image = addImageSlot(base, base.bones[0].id, 'quad', 20, 20);
  const doc = convertRegionToMesh(image, image.skins[0].id, image.slots[0].id, 'quad');
  const anim = createAnimation('warp');
  doc.animations.push(anim);
  const keyed = setDeformKey(doc, anim.id, doc.skins[0].id, doc.slots[0].id, 'quad', 0.5,
    [2, 3, 0, 0, 0, 0, 0, 0]);
  writeFileSync(file, serializeProject(createProject(keyed)));
  const { app, page } = await launchApp([file]);
  try {
    await page.getByRole('listitem').filter({ hasText: 'warp' }).click();
    await page.locator('.draw-order-row').getByRole('button', { name: 'quad', exact: true }).click();
    await page.getByRole('tab', { name: 'Graph' }).click();
    await expect(page.getByRole('spinbutton', { name: 'Graph deform vertex' })).toHaveValue('1');
    await page.getByRole('combobox', { name: 'Graph property' }).selectOption({ label: 'quad / deform vertex 1 / x' });
    await page.locator('circle[aria-label="quad / deform vertex 1 / x key at frame 15"]').click();
    await page.getByRole('spinbutton', { name: 'Graph key value' }).fill('8');
    await page.getByRole('spinbutton', { name: 'Graph key value' }).press('Tab');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => JSON.parse(readFileSync(file, 'utf8')).doc.animations[0].preserved.deform
      .default.quad.quad[0].vertices.slice(0, 4)).toEqual([8, 3, 0, 0]);
  } finally { await app.close(); }
});
