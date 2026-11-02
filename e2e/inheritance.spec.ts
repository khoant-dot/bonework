import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createBone, createDoc } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

test('bone inheritance can be changed, undone, and saved', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-inherit-')), 'rig.bonework');
  const doc = createDoc(); doc.bones.push(createBone('arm', doc.bones[0].id));
  writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.getByRole('button', { name: 'arm', exact: true }).click();
    const inherit = page.getByRole('combobox', { name: 'Bone transform inheritance' });
    await inherit.selectOption('noScaleOrReflection');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(inherit).toHaveValue('normal');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(inherit).toHaveValue('noScaleOrReflection');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => JSON.parse(readFileSync(file, 'utf8')).doc.bones[1].transformMode).toBe('noScaleOrReflection');
  } finally { await app.close(); }
});
