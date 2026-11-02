import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createDoc } from '../src/core/model';
import { addPolygonSlot } from '../src/core/polygon-attachment';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

test('polygon points and clipping end slot can be edited, undone, and saved', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-polygon-')), 'rig.bonework');
  const base = createDoc();
  let doc = addPolygonSlot(base, base.bones[0].id, 'clipping');
  doc = addPolygonSlot(doc, base.bones[0].id, 'boundingbox');
  writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.locator('.draw-order-row').getByRole('button', { name: 'clipping', exact: true }).click();
    await page.getByRole('button', { name: 'Edit polygon' }).click();
    const x = page.getByRole('spinbutton', { name: 'Polygon point x' });
    await x.fill('-25'); await x.press('Tab');
    await expect(x).toHaveValue('-25');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(x).toHaveValue('-40');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await page.getByRole('button', { name: 'Insert polygon point' }).click();
    await expect(page.getByRole('combobox', { name: 'Polygon point' }).locator('option')).toHaveCount(5);
    await page.getByRole('button', { name: 'Delete polygon point' }).click();
    await expect(page.getByRole('combobox', { name: 'Polygon point' }).locator('option')).toHaveCount(4);
    await page.getByRole('combobox', { name: 'Clipping end slot' }).selectOption('boundingbox');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => JSON.parse(readFileSync(file, 'utf8')).doc.skins[0].entries[0].attachment.raw.end).toBe('boundingbox');
    expect(JSON.parse(readFileSync(file, 'utf8')).doc.skins[0].entries[0].attachment.raw.vertices[0]).toBe(-25);
  } finally { await app.close(); }
});
