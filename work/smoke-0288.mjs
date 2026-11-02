import { _electron, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { createBone, createDoc, createSkin } from '../src/core/model.ts';
import { createProject, serializeProject } from '../src/io/project.ts';

const file = join(mkdtempSync(join(tmpdir(), 'bonework-0288-package-')), 'rig.bonework');
const doc = createDoc(), root = doc.bones[0];
const arm = createBone('arm', root.id, { x: 40, length: 30 }), hand = createBone('hand', arm.id, { x: 25, length: 20 });
doc.bones.push(arm, hand); doc.skins.push(createSkin('outfit'));
writeFileSync(file, serializeProject(createProject(doc)));
const app = await _electron.launch({ executablePath: resolve('dist/win-unpacked/Bonework.exe'), args: [file] });
try {
  const page = await app.firstWindow();
  const bone = name => page.locator('.bone-list').getByRole('button', { name, exact: true });
  const saved = () => JSON.parse(readFileSync(file, 'utf8')).doc;

  // Duplicate the arm branch, undo and redo it, then delete the copy through the confirmation dialog.
  await bone('arm').click();
  await page.getByRole('button', { name: 'Duplicate bone', exact: true }).click();
  await expect(bone('arm copy')).toHaveAttribute('aria-pressed', 'true');
  await expect(bone('hand copy')).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(bone('arm copy')).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(bone('arm copy')).toHaveCount(1);
  await bone('arm copy').click();
  await page.getByRole('button', { name: 'Delete bone', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Confirm bone deletion' })).toContainText('1 child bone');
  await page.getByRole('button', { name: 'Confirm delete bone', exact: true }).click();
  await expect(bone('arm copy')).toHaveCount(0);
  await expect(bone('root')).toHaveAttribute('aria-pressed', 'true');

  // Keep one copy, and rename a skin.
  await bone('arm').click();
  await page.getByRole('button', { name: 'Duplicate bone', exact: true }).click();
  await expect(bone('hand copy')).toHaveCount(1);
  await page.locator('.skin-list button[title="outfit"]').click();
  await page.getByRole('textbox', { name: 'Skin name', exact: true }).fill('outfit/gold');
  await page.getByRole('button', { name: 'Rename skin', exact: true }).click();
  await expect(page.locator('.skin-list button[title="outfit/gold"]')).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => saved().bones.length).toBe(5);
  expect(saved().bones.map(b => b.name)).toEqual(['root', 'arm', 'hand', 'arm copy', 'hand copy']);
  expect(saved().skins.map(s => s.name)).toEqual(['default', 'outfit/gold']);
  await page.screenshot({ path: 'work/ui-0288-packaged.png' });
  const version = await app.evaluate(({ app }) => app.getVersion()); expect(version).toBe('0.28.8');
  const report = { version, fixture: file, branchDuplicate: true, branchDeleteWithConfirm: true, undoRedo: true, skinRename: true, saved: true };
  writeFileSync('work/smoke-0288-packaged.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} finally { await app.close(); }
