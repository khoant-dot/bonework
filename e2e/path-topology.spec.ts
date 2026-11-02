import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createDoc } from '../src/core/model';
import { addPathSlot } from '../src/core/path-constraint';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

test('path knots can be inserted and deleted in setup, undone and saved', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-path-topology-')), 'rig.bonework');
  const base = createDoc(), doc = addPathSlot(base, base.bones[0].id);
  writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.locator('.draw-order-row').getByRole('button', { name: 'path', exact: true }).click();
    await page.getByRole('button', { name: 'Edit path points' }).click();
    await page.getByRole('button', { name: 'Insert path knot after selected' }).click();
    await expect(page.getByRole('combobox', { name: 'Path point' }).locator('option')).toHaveCount(7);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'Path point' }).locator('option')).toHaveCount(4);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await page.getByRole('button', { name: 'Delete selected path knot' }).click();
    await expect(page.getByRole('combobox', { name: 'Path point' }).locator('option')).toHaveCount(4);
    await page.getByRole('button', { name: 'Insert path knot after selected' }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => {
      const att = JSON.parse(readFileSync(file, 'utf8')).doc.skins[0].entries[0].attachment.raw;
      return [att.vertexCount, att.vertices.length, att.lengths.length];
    }).toEqual([9, 18, 2]);
  } finally { await app.close(); }
});
