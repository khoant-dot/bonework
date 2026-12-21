import { importNativeSpine38Project } from '../src/main/spine-native-38';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { heroImages } from '../tests/helpers/hero';
import { launchApp, writeHeroFixture } from './fixtures';

test('native import can cancel, report failure, then open and save a separate Bonework project', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-native-ui-'));
  const jsonPath = writeHeroFixture(dir);
  const source = join(dir, 'Original.SPINE').replaceAll('\\', '/');
  const save = join(dir, 'Imported.bonework').replaceAll('\\', '/');
  writeFileSync(source, 'unchanged native source');
  const { app, page } = await launchApp([jsonPath]);
  try {
    await expect.poll(() => page.evaluate(() => window.__boneworkDebug.state().path)).toBe(jsonPath.replaceAll('\\', '/'));
    await app.evaluate(({ ipcMain }, path) => {
      ipcMain.removeHandler('dialog:open'); ipcMain.handle('dialog:open', () => path);
      ipcMain.removeHandler('spine:import-project'); ipcMain.handle('spine:import-project', () => null);
    }, source);
    await page.getByRole('button', { name: 'Open…', exact: true }).click();
    await expect(page.locator('.app')).toHaveAttribute('aria-busy', 'false');
    expect((await page.evaluate(() => window.__boneworkDebug.state())).path).toBe(jsonPath.replaceAll('\\', '/'));
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('spine:import-project'); ipcMain.handle('spine:import-project', () => { throw new Error('Test export failure'); });
    });
    await page.getByRole('button', { name: 'Open…', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Test export failure');
    await app.evaluate(({ ipcMain }, data) => {
      ipcMain.removeHandler('spine:import-project'); ipcMain.handle('spine:import-project', () => ({
        skeletons: [{ name: 'imported', json: data.json, boneCount: 3, animationCount: 1 }],
      }));
      ipcMain.removeHandler('dialog:save'); ipcMain.handle('dialog:save', () => data.save);
    }, { json: readFileSync(jsonPath, 'utf8'), save });
    await page.getByRole('button', { name: 'Open…', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.__boneworkDebug.state().path)).toBe(source);
    expect((await page.evaluate(() => window.__boneworkDebug.state())).warnings).toEqual([]);
    await page.locator('.list li').getByText('move', { exact: true }).click();
    await page.getByRole('spinbutton', { name: 'Frame', exact: true }).fill('15');
    expect((await page.evaluate(() => window.__boneworkDebug.state())).error).toBeNull();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => existsSync(save)).toBe(true);
    await expect.poll(() => page.evaluate(() => window.__boneworkDebug.state().path)).toBe(save);
    expect(readFileSync(source, 'utf8')).toBe('unchanged native source');
    const saved = JSON.parse(readFileSync(save, 'utf8'));
    expect(saved.doc.animations[0].name).toBe('move');
  } finally { await app.close(); }
  const reopened = await launchApp([save]);
  try {
    await expect.poll(() => reopened.page.evaluate(() => window.__boneworkDebug.state().path)).toBe(save);
    expect((await reopened.page.evaluate(() => window.__boneworkDebug.state())).warnings).toEqual([]);
  } finally { await reopened.app.close(); }
});

test('installed Spine imports the real native project, all skins and timed animations', async () => {
  test.skip(!process.env.BONEWORK_NATIVE_FIXTURE || !process.env.SPINE_EXE, 'Set BONEWORK_NATIVE_FIXTURE and SPINE_EXE for installed-Spine integration');
  const source = process.env.BONEWORK_NATIVE_FIXTURE!;
  const before = readFileSync(source);
  const { app, page } = await launchApp([source]);
  try {
    await expect.poll(() => page.evaluate(() => window.__boneworkDebug.state().path), { timeout: 90_000 }).toBe(source.replaceAll('\\', '/'));
    const state = await page.evaluate(() => window.__boneworkDebug.state());
    expect(state.error).toBeNull(); expect(state.warnings).toEqual([]);
    const skins = await page.getByRole('combobox', { name: 'Skin', exact: true }).locator('option').allTextContents();
    expect(skins.length).toBeGreaterThan(0);
    const animationNames = (await page.locator('.section-heading').filter({ has: page.getByRole('heading', { name: 'Animations', exact: true }) })
      .locator('+ ul.list li .list-name').allTextContents()).filter(name => name !== 'Setup pose');
    for (const skin of skins) {
      await page.getByRole('combobox', { name: 'Skin', exact: true }).selectOption({ label: skin });
      for (const name of animationNames) {
        await page.locator('.list li').getByText(name, { exact: true }).click();
        for (const frame of [0, 15, 30]) {
          await page.getByRole('spinbutton', { name: 'Frame', exact: true }).fill(String(frame));
          await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
          expect((await page.evaluate(() => window.__boneworkDebug.state())).error, `${skin}/${name}/${frame}`).toBeNull();
        }
      }
    }
    console.log(`Native import skins: ${skins.join(', ')}; animations: ${animationNames.join(', ')}`);
    await page.screenshot({ path: test.info().outputPath('native-import.png') });
    expect(readFileSync(source).equals(before)).toBe(true);
  } finally { await app.close(); }
});

test('multi-skeleton picker cancels safely and saves only the selected skeleton', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-native-multiple-'));
  const initial = writeHeroFixture(dir);
  const source = join(dir, 'Multiple.spine').replaceAll('\\', '/');
  const save = join(dir, 'beta.bonework').replaceAll('\\', '/');
  writeFileSync(source, 'unchanged multi-skeleton source');
  const alpha = JSON.parse(readFileSync(initial, 'utf8'));
  const beta = { ...alpha, animations: { 'beta-move': alpha.animations.move } };
  const skeletons = [{ name: 'alpha', json: JSON.stringify(alpha), boneCount: alpha.bones.length, animationCount: 1 },
    { name: 'beta', json: JSON.stringify(beta), boneCount: beta.bones.length, animationCount: 1 }];
  const { app, page } = await launchApp([initial]);
  try {
    await expect.poll(() => page.evaluate(() => window.__boneworkDebug.state().path)).toBe(initial.replaceAll('\\', '/'));
    await app.evaluate(({ ipcMain }, data) => {
      ipcMain.removeHandler('dialog:open'); ipcMain.handle('dialog:open', () => data.source);
      ipcMain.removeHandler('spine:import-project'); ipcMain.handle('spine:import-project', () => ({ skeletons: data.skeletons }));
      ipcMain.removeHandler('dialog:save'); ipcMain.handle('dialog:save', () => data.save);
    }, { source, save, skeletons });
    const open = page.getByRole('button', { name: 'Open…', exact: true });
    const picker = page.getByRole('dialog', { name: 'Choose a skeleton' });
    await open.click();
    await expect(picker).toBeVisible();
    await expect(page.locator('.app-content')).toHaveAttribute('inert', '');
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(page.locator('.app')).toHaveAttribute('aria-busy', 'false');
    expect((await page.evaluate(() => window.__boneworkDebug.state())).path).toBe(initial.replaceAll('\\', '/'));
    await open.click();
    await picker.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.locator('.app')).toHaveAttribute('aria-busy', 'false');
    await open.click();
    await picker.getByRole('listbox', { name: 'Skeleton', exact: true }).selectOption('1');
    await page.screenshot({ path: test.info().outputPath('skeleton-picker.png') });
    await picker.getByRole('button', { name: 'Open skeleton', exact: true }).click();
    await expect(page).toHaveTitle('beta — Bonework');
    expect((await page.evaluate(() => window.__boneworkDebug.state())).warnings).toEqual([]);
    await page.locator('.list li').getByText('beta-move', { exact: true }).click();
    await page.getByRole('spinbutton', { name: 'Frame', exact: true }).fill('15');
    expect((await page.evaluate(() => window.__boneworkDebug.state())).error).toBeNull();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => existsSync(save)).toBe(true);
    expect(JSON.parse(readFileSync(save, 'utf8')).doc.animations.map((item: { name: string }) => item.name)).toEqual(['beta-move']);
    expect(readFileSync(source, 'utf8')).toBe('unchanged multi-skeleton source');
    await open.click();
    await picker.getByRole('listbox', { name: 'Skeleton', exact: true }).selectOption('0');
    await picker.getByRole('button', { name: 'Open skeleton', exact: true }).click();
    await expect(page).toHaveTitle('alpha — Bonework');
    await expect(page.locator('.list li').getByText('move', { exact: true })).toHaveCount(1);
    await expect(page.locator('.list li').getByText('beta-move', { exact: true })).toHaveCount(0);
  } finally { await app.close(); }
  const reopened = await launchApp([save]);
  try {
    await expect(reopened.page.locator('.list li').getByText('beta-move', { exact: true })).toHaveCount(1);
    expect((await reopened.page.evaluate(() => window.__boneworkDebug.state())).warnings).toEqual([]);
  } finally { await reopened.app.close(); }
});

const SYNTHETIC_MULTI_SPINE_38_B64 =
  'tZVLU9NQFMfPCSkptOnDIo/SpgGUqcO0jFNn6LgQ6mNnBFTqwrhoJWqHtCmklR2DfI1u/Aaw8WP4IVywd+HGFZ5zQymlGfBFZu4/Jye3539vzv1N40f6kV7IF/NLXyS8CVGUQpgBCbFiNz98k3AI84scVnK1euW95R7KNCWMSZARdxznB80AGegKsAyzKMv7AEGWEX4cZQmxhFlUfhFhiWvY6XROJjg7yTLFkmSZRkxh1Wkcp0HDTBRhD049q87mT/IMXuFZ0v/cM5QK9+yGaZsLGPOKs3jFWbwNsUOYRcVPEQ1P6AJUeYkHFSkyhLKXC3g3BTEIIwuJUQ3pxych7xYmI54vQwB1mME5uNRyhaIwizp2wbEqBQcck2yo+RpWe4ZKFPEGKlzFa3Pd+XgsUTKBMmQxwuEYjtDCMEmx9BzjFOckXtAQovxgv9uG5ZVuG/jxQutViEAUYhDnh26N0neqcde3xMN7l5fgQxeg1ivkJtMRDOAwKjbSt0OQZHpLTQzw1rJBikZpqLR4dVzVIxTHaIzTmKAxCVOkyTWkDzQtNCU0LVQTmhGqC52BWfyKj+6bG66145pPnzxbLa+aj5237brVaLnmi62abbsmHV5r19nZMoW4zVrDKhRz9bbdqjVtK7dUeLVRdM1ao9luzeEtWsFtuzA/uAHI+uT24JTRqtU6RZSiAUKNayU05AeocQbo+rUA+vKvAD1PiyH4LPvT8voa8DQEnuv+hpu/i6chmt1PZwPLXTq3Md+FcxtdD05/sEqfr2aTS1zG5sE/sGmcY7PRx+Yb9d3/YDO/KKA67FK1Oz9o3aPKOE+V2LQMyh1uxtkl2kwb7M9GORvrz8U5l4Ax9P5PU5ieR9BoZPrn6Txvpj83yzlaM83GUC/9Cw==';

test('opens a real Spine 3.8 .spine project directly with zero Spine CLI installed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-zero-cli-spine38-'));
  const imagesDir = join(dir, 'Images');
  mkdirSync(imagesDir);
  for (const [key, png] of heroImages()) writeFileSync(join(imagesDir, `${key}.png`), png);
  const source = join(dir, 'ZeroCli.spine');
  writeFileSync(source, Buffer.from(SYNTHETIC_MULTI_SPINE_38_B64, 'base64'));

  const prevSpineExe = process.env.SPINE_EXE;
  delete process.env.SPINE_EXE;
  const { app, page } = await launchApp([source]);
  try {
    const picker = page.getByRole('dialog', { name: 'Choose a skeleton' });
    await expect(picker).toBeVisible({ timeout: 15_000 });
    const list = picker.getByRole('listbox', { name: 'Skeleton', exact: true });
    await expect(list.locator('option')).toHaveCount(2);
    await list.selectOption('1');
    await picker.getByRole('button', { name: 'Open skeleton', exact: true }).click();
    await expect(page).toHaveTitle('beta — Bonework');
    const state = await page.evaluate(() => window.__boneworkDebug.state());
    expect(state.error).toBeNull();
    expect(state.warnings).toEqual([]);
    await expect(page.locator('.list li').getByText('beta-move', { exact: true })).toHaveCount(1);
  } finally {
    if (prevSpineExe !== undefined) process.env.SPINE_EXE = prevSpineExe;
    await app.close();
  }
});

test('installed Spine imports both skeletons from a native multi-skeleton project', async () => {
  test.skip(!process.env.BONEWORK_NATIVE_MULTI_FIXTURE || !process.env.SPINE_EXE,
    'Set BONEWORK_NATIVE_MULTI_FIXTURE and SPINE_EXE for installed-Spine integration');
  const source = process.env.BONEWORK_NATIVE_MULTI_FIXTURE!;
  const before = readFileSync(source);
  const { app, page } = await launchApp([source]);
  try {
    const picker = page.getByRole('dialog', { name: 'Choose a skeleton' });
    await expect(picker).toBeVisible({ timeout: 90_000 });
    const list = picker.getByRole('listbox', { name: 'Skeleton', exact: true });
    await expect(list.locator('option')).toHaveCount(2);
    await list.selectOption('1');
    await picker.getByRole('button', { name: 'Open skeleton', exact: true }).click();
    await expect(page).toHaveTitle('beta — Bonework');
    expect((await page.evaluate(() => window.__boneworkDebug.state())).warnings).toEqual([]);
    await page.locator('.list li').getByText('beta-move', { exact: true }).click();
    await page.getByRole('spinbutton', { name: 'Frame', exact: true }).fill('15');
    expect((await page.evaluate(() => window.__boneworkDebug.state())).error).toBeNull();
    await app.evaluate(({ ipcMain }, path) => {
      ipcMain.removeHandler('dialog:open'); ipcMain.handle('dialog:open', () => path);
    }, source);
    await page.getByRole('button', { name: 'Open…', exact: true }).click();
    await expect(picker).toBeVisible({ timeout: 90_000 });
    await list.selectOption('0');
    await picker.getByRole('button', { name: 'Open skeleton', exact: true }).click();
    await expect(page).toHaveTitle('alpha — Bonework');
    expect((await page.evaluate(() => window.__boneworkDebug.state())).warnings).toEqual([]);
    await expect(page.locator('.list li').getByText('alpha-move', { exact: true })).toHaveCount(1);
    expect(readFileSync(source).equals(before)).toBe(true);
  } finally { await app.close(); }
});

test('Save As .spine, edit, Ctrl+S to the same file, then save a .bonework copy', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-save-as-'));
  const initial = writeHeroFixture(dir);
  const native = join(dir, 'Edited.spine').replaceAll('\\', '/');
  const copy = join(dir, 'Copy.bonework').replaceAll('\\', '/');
  const { app, page } = await launchApp([initial]);
  let original: Buffer;
  try {
    await expect(page).toHaveTitle('hero — Bonework');
    await app.evaluate(({ ipcMain }, paths) => {
      ipcMain.removeHandler('dialog:save');
      ipcMain.handle('dialog:save', () => paths.shift() ?? null);
    }, [native, copy]);
    await page.getByRole('button', { name: 'Save As…', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.__boneworkDebug.state().path)).toBe(native);
    original = readFileSync(native);
    await page.getByRole('button', { name: '+ Event', exact: true }).click();
    await page.keyboard.press('Control+s');
    await expect.poll(() => readFileSync(native).equals(original)).toBe(false);
    expect(readFileSync(native + '.bak').equals(original)).toBe(true);
    expect(existsSync(copy)).toBe(false);
    const saved = await importNativeSpine38Project(native);
    expect(JSON.parse(saved.skeletons[0].json).events).toHaveProperty('event');
    await page.keyboard.press('Control+Shift+s');
    await expect.poll(() => page.evaluate(() => window.__boneworkDebug.state().path)).toBe(copy);
    expect(JSON.parse(readFileSync(copy, 'utf8')).doc.extras.events).toHaveProperty('event');
  } finally { await app.close(); }
  const reopened = await launchApp([native]);
  try {
    await expect(reopened.page).toHaveTitle('hero — Bonework');
    await reopened.page.getByRole('button', { name: 'Events', exact: true }).click();
    await expect(reopened.page.getByRole('button', { name: 'Edit event event', exact: true })).toBeVisible();
    await reopened.page.getByRole('button', { name: 'Delete event event', exact: true }).click();
    await reopened.page.getByRole('dialog', { name: 'Delete event' }).getByRole('button', { name: 'Delete', exact: true }).click();
    await reopened.page.keyboard.press('Control+s');
    await expect.poll(async () => JSON.parse((await importNativeSpine38Project(native)).skeletons[0].json).events).toBeUndefined();
    expect(readFileSync(native + '.bak').equals(original)).toBe(true);
    expect((await reopened.page.evaluate(() => window.__boneworkDebug.state())).error).toBeNull();
  } finally { await reopened.app.close(); }
});
