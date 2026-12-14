// Independent UI quality probe. Fixtures and outputs live in a fresh temp directory.
import { _electron, expect } from '@playwright/test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { heroDoc, heroImages } from '../tests/helpers/hero.ts';
import { writeSpineJson } from '../src/io/spine-json/write.ts';

const dir = mkdtempSync(join(tmpdir(), 'bonework-quality-ui-'));
const name = 'Athena_Internal_Reward_Duck_LevelComplete_Landscape_Revision_12';
const input = join(dir, `${name}.json`), saved = join(dir, 'quality-saved.bonework');
const doc = heroDoc();
doc.slots[0].name = 'Reward_Duck_LevelComplete_Highlight_Front_Gold';
mkdirSync(join(dir, 'images'));
for (const [key, value] of heroImages()) writeFileSync(join(dir, 'images', `${key}.png`), value);
writeFileSync(input, writeSpineJson(doc));
const app = await _electron.launch({ args: ['out/main/index.js', input] });
const results = [];
try {
  const page = await app.firstWindow(); await expect(page).toHaveTitle(/Athena_Internal/);
  await app.evaluate(({ ipcMain }, saved) => {
    ipcMain.removeHandler('dialog:save'); ipcMain.handle('dialog:save', () => saved);
  }, saved);
  await page.setViewportSize({ width: 1024, height: 600 });
  await page.locator('.draw-order-row').getByRole('button', { name: doc.slots[0].name, exact: true }).click();
  await page.getByRole('button', { name: 'Convert to mesh', exact: true }).click();
  const mesh = page.getByRole('region', { name: 'Mesh workspace' });
  await mesh.getByRole('button', { name: 'New', exact: true }).click();
  await page.keyboard.press('Escape');
  results.push({ check: 'Escape cancels New while tool button has focus', passed: await mesh.getByRole('button', { name: 'Modify', exact: true }).getAttribute('aria-pressed') === 'true' });
  await page.screenshot({ path: 'work/quality-ui-keyboard.png' });
  if (await mesh.getByRole('button', { name: 'Cancel Outline' }).count()) await mesh.getByRole('button', { name: 'Cancel Outline' }).click();
  await mesh.getByRole('button', { name: 'Generate', exact: true }).click();
  const generated = await mesh.locator('header small').textContent();
  await page.keyboard.press('Control+z');
  await expect(mesh.locator('header small')).not.toHaveText(generated);
  const undone = await mesh.locator('header small').textContent();
  results.push({ check: 'Ctrl+Z undoes Generate while tool button has focus', passed: generated !== undone, generated, undone });
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(300);
  results.push({ check: 'Ctrl+S saves while tool button has focus', passed: existsSync(saved) });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => existsSync(saved)).toBe(true);
  await page.screenshot({ path: 'work/quality-ui-narrow-mesh.png' });
  const stage = await page.locator('.stage').boundingBox(), toolbar = await mesh.boundingBox();
  const buttons = await mesh.getByRole('button').evaluateAll(elements => elements.map(el => {
    const r = el.getBoundingClientRect(); return { text: el.textContent, x: r.x, y: r.y, right: r.right, bottom: r.bottom };
  }));
  results.push({ check: 'Mesh actions stay inside stage at 1024x600', passed: buttons.every(b => b.x >= stage.x && b.right <= stage.x + stage.width && b.bottom <= stage.y + stage.height), stage, toolbar });
  await mesh.getByRole('button', { name: 'Finish mesh edit', exact: true }).click();
  await page.locator('summary').filter({ hasText: 'Export' }).click();
  await page.getByRole('button', { name: /Spine JSON/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Export', exact: true });
  await page.screenshot({ path: 'work/quality-ui-longname-export.png' });
  const dialogBox = await dialog.boundingBox(), closeBox = await dialog.getByRole('button', { name: 'Close export' }).boundingBox();
  results.push({ check: 'Long project title keeps close button inside Export', passed: closeBox.x + closeBox.width <= dialogBox.x + dialogBox.width, dialogBox, closeBox });
  for (const value of ['0', '-1', '']) {
    await dialog.getByLabel('Export scale').fill(value);
    results.push({ check: `Invalid export scale ${JSON.stringify(value)} blocks export`, passed: await dialog.getByRole('button', { name: 'Choose location and export' }).isDisabled() });
  }
  await dialog.getByLabel('Export scale').fill('1');
  await dialog.getByRole('button', { name: 'Close export' }).click();
  await page.locator('.bone-list').getByRole('button', { name: 'body', exact: true }).click();
  const field = page.locator('.transform-properties').getByRole('spinbutton', { name: 'x', exact: true });
  const before = await field.inputValue(); await field.fill(''); await page.keyboard.press('Tab');
  const after = await field.inputValue();
  results.push({ check: 'Empty transform input restores committed value on blur', passed: after === before, before, after });
  await page.screenshot({ path: 'work/quality-ui-empty-transform.png' });
  const report = { fixture: input, saved, results, error: await page.evaluate(() => window.__boneworkDebug.state().error) };
  writeFileSync('work/quality-ui-report.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (results.some(result => !result.passed) || report.error) process.exitCode = 1;
} finally { await app.close(); }
