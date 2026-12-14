import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createBone, createDoc } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp, sidebarTab, newConstraint } from './fixtures';

test('a closed path target can be created and configured in the editor', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-closed-path-')), 'rig.bonework');
  const doc = createDoc();
  const follower = createBone('follower', doc.bones[0].id, { length: 10 });
  doc.bones.push(follower);
  writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.locator('.bone-list').getByRole('button', { name: 'follower', exact: true }).click();
    await newConstraint(page, 'Path');
    await page.getByRole('button', { name: '+ Closed path slot' }).click();
    await sidebarTab(page, 'Rig');
    await page.getByRole('combobox', { name: 'Path target' }).selectOption({ label: 'path' });
    await page.getByRole('button', { name: '+ Path constraint' }).click();
    await page.getByRole('combobox', { name: 'Position mode' }).selectOption('percent');
    await page.getByRole('spinbutton', { name: 'position', exact: true }).fill('-0.25');
    await page.getByRole('spinbutton', { name: 'position', exact: true }).press('Tab');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => {
      const saved = JSON.parse(readFileSync(file, 'utf8')).doc;
      return { closed: saved.skins[0].entries[0]?.attachment.raw.closed,
        parent: saved.slots[0]?.boneId, path: saved.extras.path?.[0] };
    }).toMatchObject({ closed: true, parent: doc.bones[0].id,
      path: { position: -0.25, positionMode: 'percent', bones: ['follower'], target: 'path' } });
  } finally { await app.close(); }
});
