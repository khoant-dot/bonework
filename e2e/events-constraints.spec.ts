import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createBone, createDoc } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp, sidebarTab, newConstraint } from './fixtures';

test('event, transform and path keys are authored and saved in the editor', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-constraints-'));
  const file = join(dir, 'rig.bonework');
  const doc = createDoc();
  doc.bones.push(createBone('arm', doc.bones[0].id, { length: 20 }),
    createBone('target', doc.bones[0].id, { x: 30, y: 0 }));
  writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.getByRole('button', { name: 'Events', exact: true }).click();
    await page.getByRole('button', { name: '+ Event' }).click();
    await page.getByRole('spinbutton', { name: 'Event int' }).fill('7');
    await page.getByRole('spinbutton', { name: 'Event int' }).press('Tab');
    await page.locator('.bone-list').getByRole('button', { name: 'arm', exact: true }).click();
    await newConstraint(page, 'Transform');
    await page.getByRole('combobox', { name: 'Transform target' }).selectOption({ label: 'target' });
    await page.getByRole('button', { name: '+ Transform' }).click();
    await newConstraint(page, 'Path');
    await page.getByRole('button', { name: '+ Path slot' }).click();
    await sidebarTab(page, 'Rig');
    await page.getByRole('combobox', { name: 'Path target' }).selectOption({ label: 'path' });
    await page.getByRole('button', { name: '+ Path constraint' }).click();
    await page.getByRole('button', { name: '+ Animation' }).click();
    await page.getByRole('spinbutton', { name: 'Frame' }).fill('12');
    await page.getByRole('button', { name: 'Events', exact: true }).click();
    await page.getByRole('button', { name: 'Edit event event', exact: true }).click();
    await page.getByRole('button', { name: 'Key event' }).click();
    await sidebarTab(page, 'Rig');
    await page.getByRole('button', { name: 'Edit transform constraint transform', exact: true }).click();
    await page.getByRole('button', { name: 'Key transform' }).click();
    await page.getByRole('button', { name: 'Edit path constraint pathConstraint', exact: true }).click();
    await page.getByRole('button', { name: 'Key position' }).click();
    await expect(page.getByRole('button', { name: 'Event / event key at frame 12' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'transform / transform key at frame 12' })).toBeVisible();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => {
      const saved = JSON.parse(readFileSync(file, 'utf8')).doc;
      return [saved.animations[0]?.preserved.events?.length,
        saved.animations[0]?.preserved.transform?.transform?.length,
        saved.animations[0]?.preserved.path?.pathConstraint?.position?.length];
    }).toEqual([1, 1, 1]);
  } finally { await app.close(); }
});
