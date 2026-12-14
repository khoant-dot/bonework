import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createBone, createDoc } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp, newConstraint } from './fixtures';

test('advanced IK values can be keyed and edited in the graph', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-ik-graph-')), 'rig.bonework');
  const doc = createDoc();
  const upper = createBone('upper', doc.bones[0].id, { length: 10 });
  const lower = createBone('lower', upper.id, { x: 10, length: 10 });
  const target = createBone('target', doc.bones[0].id, { x: 18, y: 4 });
  doc.bones.push(upper, lower, target);
  writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.locator('.bone-list').getByRole('button', { name: 'upper', exact: true }).click();
    await newConstraint(page, 'IK');
    await page.getByRole('combobox', { name: 'IK second bone' }).selectOption(lower.id);
    await page.getByRole('combobox', { name: 'IK target', exact: true }).selectOption(target.id);
    await page.getByRole('button', { name: '+ IK' }).click();
    await page.getByRole('button', { name: '+ Animation' }).click();
    await page.getByRole('spinbutton', { name: 'Frame' }).fill('10');
    await page.getByRole('checkbox', { name: 'ik stretch' }).check();
    await page.getByRole('spinbutton', { name: 'ik softness' }).fill('3');
    await page.getByRole('spinbutton', { name: 'ik softness' }).press('Tab');
    await page.getByRole('tab', { name: 'Graph' }).click();
    await page.getByRole('combobox', { name: 'Graph property' }).selectOption({ label: 'IK ik / softness' });
    await page.locator('circle[aria-label="IK ik / softness key at frame 10"]').click();
    await page.getByRole('spinbutton', { name: 'Graph key value' }).fill('5');
    await page.getByRole('spinbutton', { name: 'Graph key value' }).press('Tab');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => {
      const saved = JSON.parse(readFileSync(file, 'utf8')).doc;
      return saved.animations[0]?.preserved.ik?.ik?.[0];
    }).toMatchObject({ time: 10 / 30, softness: 5, stretch: true });
  } finally { await app.close(); }
});
