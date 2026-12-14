import { _electron, expect } from '@playwright/test';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const fixture = process.env.BONEWORK_NUOC_FIXTURE;
if (!fixture) throw new Error('Set BONEWORK_NUOC_FIXTURE to the supplied nuoc.json');
const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
const dir = mkdtempSync(join(tmpdir(), `bonework-${version}-package-`));
const output = join(dir, 'export', 'nuoc.json'), project = join(dir, 'nuoc.bonework');
const executablePath = resolve('dist/win-unpacked/Bonework.exe');
let app = await _electron.launch({ executablePath, args: [fixture] });
try {
  let page = await app.firstWindow();
  await expect(page).toHaveTitle(/nuoc/);
  expect(await app.evaluate(({ app }) => app.getVersion())).toBe(version);
  await expect(page.getByRole('tablist', { name: 'Sidebar sections' })).toHaveCount(0);
  for (const name of ['Draw Order', 'Skins', 'Constraints', 'Events']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  }
  const help = page.getByRole('region', { name: 'Skins folder', exact: true }).getByRole('button', { name: 'Help: Skins', exact: true });
  await help.click();
  const guide = page.getByRole('dialog', { name: 'Skins guide', exact: true });
  await expect(guide).toBeVisible();
  await guide.getByRole('button', { name: 'Next step', exact: true }).click();
  await expect(guide.getByRole('status')).toContainText('2 / 4');
  await page.keyboard.press('Escape');
  await expect(guide).toHaveCount(0);
  await expect(help).toBeFocused();
  await app.evaluate(({ ipcMain }, paths) => {
    ipcMain.removeHandler('dialog:export'); ipcMain.handle('dialog:export', () => paths.output);
    ipcMain.removeHandler('dialog:save'); ipcMain.handle('dialog:save', () => paths.project);
  }, { output, project });
  await page.locator('.draw-order-row').getByRole('button', { name: 'Layer 1', exact: true }).click();
  await page.getByRole('button', { name: 'Convert to mesh', exact: true }).click();
  const tools = page.getByRole('region', { name: 'Mesh workspace' });
  await tools.getByRole('button', { name: 'Trace', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Apply Trace' })).toBeEnabled();
  await page.screenshot({ path: `work/trace-package-${version}.png` });
  await page.getByRole('button', { name: 'Apply Trace' }).click();
  const tracedVertices = Number((await tools.locator('header small').textContent()).split(' ')[0]);
  expect(tracedVertices).toBeGreaterThan(4);
  await tools.getByRole('button', { name: 'Finish mesh edit' }).click();
  const open = async () => {
    await page.locator('summary').filter({ hasText: 'Export' }).click();
    await page.getByRole('button', { name: /Spine JSON/ }).click();
  };
  await open();
  await page.getByLabel('Export target').selectOption('unity-straight');
  await page.getByLabel('Export scale').fill('0.5');
  await page.getByLabel('Pretty print', { exact: true }).check();
  await page.getByLabel('Write Unity import guide').check();
  await page.getByRole('button', { name: 'Choose location and export' }).click();
  await expect(page.getByRole('status')).toContainText('Exported 4 Spine files');
  expect(existsSync(join(dir, 'export', 'nuoc.atlas.txt'))).toBe(true);
  expect(existsSync(join(dir, 'export', 'nuoc.png'))).toBe(true);
  const raw = JSON.parse(readFileSync(output, 'utf8'));
  expect(raw.skeleton.spine).toBe('3.8.99');
  expect(raw.skeleton.bonework.atlasPremultiplied).toBe(false);
  expect(raw.skins[0].attachments['Layer 1']['Layer 1'].type).toBe('mesh');
  expect(raw.skins[0].attachments['Layer 1']['Layer 1'].uvs.length).toBe(tracedVertices * 2);
  await page.keyboard.press('Control+s');
  await expect.poll(() => existsSync(project)).toBe(true);
  expect(JSON.parse(readFileSync(project, 'utf8')).exportSettings.scale).toBe(0.5);
  await app.close();
  app = await _electron.launch({ executablePath, args: [project] }); page = await app.firstWindow();
  await expect(page).toHaveTitle(/nuoc/); await open();
  await expect(page.getByLabel('Export target')).toHaveValue('unity-straight');
  await expect(page.getByLabel('Export scale')).toHaveValue('0.5');
  await expect(page.getByLabel('Write Unity import guide')).toBeChecked();
  await page.screenshot({ path: `work/export-package-${version}.png` });
  const report = { version, executablePath, source: fixture, project, output, importedNuoc: true,
    tracedVertices, exportedUnityBundle: true, savedAndReopenedSettings: true };
  writeFileSync(`work/smoke-export-${version}.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} finally { await app.close(); }
