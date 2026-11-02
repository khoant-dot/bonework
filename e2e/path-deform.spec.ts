import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createAnimation, createDoc } from '../src/core/model';
import { addPathSlot } from '../src/core/path-constraint';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

test('path deform keys can be edited in the panel and graph, then saved', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-path-deform-')), 'rig.bonework');
  const base = createDoc(), doc = addPathSlot(base, base.bones[0].id);
  doc.animations.push(createAnimation('bend'));
  writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.getByRole('listitem').filter({ hasText: 'bend' }).click();
    await page.locator('.draw-order-row').getByRole('button', { name: 'path', exact: true }).click();
    await page.getByRole('spinbutton', { name: 'Frame' }).fill('15');
    await expect(page.getByRole('heading', { name: 'Path deform: path' })).toBeVisible();
    await page.getByRole('button', { name: 'Key deform' }).click();
    const x = page.locator('.mesh-properties').getByRole('spinbutton', { name: 'x', exact: true });
    const before = Number(await x.inputValue());
    await x.fill(String(before + 10)); await x.press('Tab');
    await page.getByRole('tab', { name: 'Graph' }).click();
    await page.getByRole('combobox', { name: 'Graph property' }).selectOption({ label: 'path / deform vertex 1 / x' });
    await page.locator('circle[aria-label="path / deform vertex 1 / x key at frame 15"]').click();
    await page.getByRole('spinbutton', { name: 'Graph key value' }).fill('12');
    await page.getByRole('spinbutton', { name: 'Graph key value' }).press('Tab');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => JSON.parse(readFileSync(file, 'utf8')).doc.animations[0].preserved.deform
      ?.default?.path?.path?.[0]?.vertices?.[0]).toBe(12);
  } finally { await app.close(); }
});
