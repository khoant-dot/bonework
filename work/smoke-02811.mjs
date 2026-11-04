import { _electron, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { createBone, createDoc } from '../src/core/model.ts';
import { addImageSlot } from '../src/core/edit-attachments.ts';
import { convertRegionToMesh } from '../src/core/edit-mesh.ts';
import { createProject, serializeProject } from '../src/io/project.ts';

const file = join(mkdtempSync(join(tmpdir(), 'bonework-02811-package-')), 'rig.bonework');
const base = createDoc();
base.bones.push(createBone('arm', base.bones[0].id, { length: 20 }));
const image = addImageSlot(base, base.bones[0].id, 'quad', 40, 20);
writeFileSync(file, serializeProject(createProject(convertRegionToMesh(image, image.skins[0].id, image.slots[0].id, 'quad'))));
const mesh = () => JSON.parse(readFileSync(file, 'utf8')).doc.skins[0].entries[0].attachment;

const app = await _electron.launch({ executablePath: resolve('dist/win-unpacked/Bonework.exe'), args: [file] });
try {
  const page = await app.firstWindow();
  const button = name => page.getByRole('button', { name, exact: true });
  // Icon toolbar: icons with hidden labels, no second toolbar row.
  await expect(page.locator('.toolbar-main svg.ui-icon').first()).toBeVisible();
  await expect(page.locator('.toolbar-tools')).toHaveCount(0);
  await page.locator('.draw-order-row').getByRole('button', { name: 'quad', exact: true }).click();
  await page.getByRole('combobox', { name: 'Weight bone', exact: true }).selectOption({ label: 'arm' });
  await button('Bind mesh to bone').click();
  await page.locator('summary').filter({ hasText: 'View' }).click();
  await button('Fit to content (F)').click();
  const box = await page.locator('.viewport').boundingBox();
  const zoom = Math.min(box.width, box.height) * 0.9 / 40;
  const px = box.x + box.width / 2 + 5 * zoom, py = box.y + box.height / 2 - 3 * zoom;
  await button('Edit vertices').click();
  await page.mouse.dblclick(px, py);
  await expect(page.locator('.mesh-properties .section-title small')).toHaveText('5v · 4t');
  await button('Finish mesh edit').click();
  await page.locator('.weight-bone').filter({ hasText: 'arm' }).click();
  await button('Paint weights').click();
  await page.getByRole('group', { name: 'Weight brush' }).getByRole('button', { name: 'Set', exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Brush strength', exact: true }).fill('1');
  await page.mouse.move(px, py); await page.mouse.down(); await page.mouse.move(px + 1, py, { steps: 2 }); await page.mouse.up();
  await button('Save').click();
  const armId = () => JSON.parse(readFileSync(file, 'utf8')).doc.bones[1].id;
  await expect.poll(() => { const item = mesh().vertices.influences?.[4]; if (!item) return 0;
    const i = item.boneIds.indexOf(armId()); return i < 0 ? 0 : item.weights[i]; }).toBeGreaterThan(0.95);
  await page.screenshot({ path: 'work/ui-02811-packaged.png' });
  const version = await app.evaluate(({ app }) => app.getVersion()); expect(version).toBe('0.28.11');
  const report = { version, fixture: file, iconToolbar: true, multiBoneBind: true, interiorVertex: true, weightBrush: true, saved: true };
  writeFileSync('work/smoke-02811-packaged.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} finally { await app.close(); }
