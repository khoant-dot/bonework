import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createBone, createDoc } from '../src/core/model';
import { addPolygonSlot } from '../src/core/polygon-attachment';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

test('clipping polygon can be bound and reweighted, edited, undone and saved', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-polygon-weight-')), 'weighted.bonework');
  let doc = createDoc();
  doc = { ...doc, bones: [...doc.bones, createBone('tip', doc.bones[0].id, { x: 45, rotation: 25 })] };
  doc = addPolygonSlot(doc, doc.bones[0].id, 'clipping');
  doc = addPolygonSlot(doc, doc.bones[0].id, 'boundingbox');
  writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.locator('.draw-order-row').getByRole('button', { name: 'clipping', exact: true }).click();
    await page.getByRole('button', { name: 'Bind polygon to bone' }).click();
    await expect(page.getByRole('combobox', { name: 'Polygon weight point' }).locator('option')).toHaveCount(4);
    await page.getByRole('button', { name: 'Edit polygon' }).click();
    await expect(page.getByRole('spinbutton', { name: 'Polygon point x' })).toHaveValue('-40');
    await page.getByRole('combobox', { name: 'Polygon weight bone' }).selectOption({ label: 'tip' });
    await page.getByRole('button', { name: 'Add polygon influence' }).click();
    const tipWeight = page.getByRole('spinbutton', { name: 'Polygon weight for tip' });
    await expect(tipWeight).toHaveValue('0.5');
    await tipWeight.fill('0.6'); await tipWeight.press('Tab');
    await expect(tipWeight).toHaveValue('0.6');
    await page.getByRole('combobox', { name: 'Clipping end slot' }).selectOption('boundingbox');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'Clipping end slot' })).toHaveValue('');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => {
      const data = JSON.parse(readFileSync(file, 'utf8'));
      return data.doc.skins[0].entries[0].attachment.raw.end;
    }).toBe('boundingbox');
    const raw = JSON.parse(readFileSync(file, 'utf8')).doc.skins[0].entries[0].attachment.raw;
    expect(raw.vertexCount).toBe(4);
    expect(raw.vertices.length).toBeGreaterThan(8);
  } finally { await app.close(); }
  const reopened = await launchApp([file]);
  try {
    await reopened.page.locator('.draw-order-row').getByRole('button', { name: 'clipping', exact: true }).click();
    await expect(reopened.page.getByRole('spinbutton', { name: 'Polygon weight for tip' })).toHaveValue('0.6');
    expect((await reopened.page.evaluate(() => window.__boneworkDebug.state())).error).toBeNull();
  } finally { await reopened.app.close(); }
});
