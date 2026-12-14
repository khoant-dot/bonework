import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { addImageSlot } from '../src/core/edit-attachments';
import { convertRegionToMesh } from '../src/core/edit-mesh';
import { createBone, createDoc } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp, sidebarTab, newConstraint } from './fixtures';

test('IK and mesh deform can be authored and saved in the editor', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-ik-deform-'));
  const path = join(dir, 'rig.bonework');
  const base = createDoc();
  const arm = createBone('arm', base.bones[0].id, { length: 10 });
  const target = createBone('target', base.bones[0].id, { x: 0, y: 10 });
  base.bones.push(arm, target);
  const image = addImageSlot(base, arm.id, 'quad', 20, 20);
  const doc = convertRegionToMesh(image, image.skins[0].id, image.slots[0].id, 'quad');
  writeFileSync(path, serializeProject(createProject(doc)));

  const { app, page } = await launchApp([path]);
  try {
    await page.getByRole('button', { name: 'arm', exact: true }).click();
    await newConstraint(page, 'IK');
    await page.getByRole('combobox', { name: 'IK target', exact: true }).selectOption(target.id);
    await page.getByRole('button', { name: '+ IK' }).click();
    await expect(page.locator('.ik-constraint')).toHaveCount(1);
    await page.getByRole('button', { name: '+ Animation' }).click();
    await page.getByRole('spinbutton', { name: 'Frame' }).fill('30');
    await page.getByRole('button', { name: 'Key IK' }).click();
    await sidebarTab(page, 'Slots');
    await page.locator('.draw-order-row').getByRole('button', { name: 'quad', exact: true }).click();
    await page.getByRole('button', { name: 'Key deform' }).click();
    const x = page.locator('.mesh-properties').getByRole('spinbutton', { name: 'x', exact: true });
    const initial = Number(await x.inputValue());
    await x.fill(String(initial + 5)); await x.press('Tab');
    await expect(page.getByRole('button', { name: 'Delete deform key at frame 30' })).toBeVisible();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => {
      const saved = JSON.parse(readFileSync(path, 'utf8')).doc;
      return saved.animations[0]?.preserved.deform?.default?.quad?.quad?.[0]?.vertices?.[0];
    }).toBe(5);
    const saved = JSON.parse(readFileSync(path, 'utf8')).doc;
    expect(saved.extras.ik[0]).toMatchObject({ bones: ['arm'], target: 'target' });
    expect(saved.animations[0].preserved.ik.ik[0]).toMatchObject({ time: 1, mix: 1 });
  } finally { await app.close(); }
});
