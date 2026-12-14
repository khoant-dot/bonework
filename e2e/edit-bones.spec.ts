import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { curvePercent } from '../src/core/curve';
import { createProject, serializeProject } from '../src/io/project';
import { heroDoc, heroImages } from '../tests/helpers/hero';
import { launchApp } from './fixtures';

test('create a bone, undo, redo, and save an editable project', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-edit-'));
  mkdirSync(join(dir, 'images'));
  const projectPath = join(dir, 'hero.bonework');
  writeFileSync(projectPath, serializeProject(createProject(heroDoc())));
  for (const [name, bytes] of heroImages()) writeFileSync(join(dir, 'images', `${name}.png`), bytes);

  const { app, page } = await launchApp([projectPath]);
  try {
    await expect(page).toHaveTitle('hero — Bonework');
    await page.getByRole('button', { name: 'root', exact: true }).click();
    await page.getByRole('button', { name: 'Create bone (B)' }).click();
    const bounds = await page.locator('.viewport').boundingBox();
    expect(bounds).not.toBeNull();
    const x = bounds!.x + bounds!.width * 0.35, y = bounds!.y + bounds!.height * 0.4;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 65, y - 40, { steps: 5 });
    await page.mouse.up();
    await expect(page.locator('.bone-row').filter({ hasText: 'bone' })).toHaveCount(1);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.bone-row').filter({ hasText: 'bone' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Redo' }).click();
    await expect(page.locator('.bone-row').filter({ hasText: 'bone' })).toHaveCount(1);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => JSON.parse(readFileSync(projectPath, 'utf8')).doc.bones.length).toBe(3);
  } finally { await app.close(); }
});

test('dragging a bone origin edits setup and creates a translation key in animation', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-drag-'));
  const path = join(dir, 'drag.bonework');
  const { app, page } = await launchApp();
  try {
    await app.evaluate(({ ipcMain }, chosen) => {
      ipcMain.removeHandler('dialog:save'); ipcMain.handle('dialog:save', () => chosen);
    }, path.replaceAll('\\', '/'));
    await page.getByRole('button', { name: 'New', exact: true }).click();
    const box = await page.locator('.viewport').boundingBox();
    expect(box).not.toBeNull();
    const cx = box!.x + box!.width / 2, cy = box!.y + box!.height / 2;
    await page.mouse.move(cx, cy); await page.mouse.down();
    await page.mouse.move(cx + 35, cy - 20, { steps: 4 }); await page.mouse.up();
    expect(Number(await page.locator('.bone-properties').getByRole('spinbutton', { name: 'x', exact: true }).inputValue())).toBeCloseTo(35, 3);
    await page.getByRole('button', { name: '+ Animation' }).click();
    await page.getByRole('spinbutton', { name: 'Frame' }).fill('10');
    const animBox = await page.locator('.viewport').boundingBox();
    expect(animBox).not.toBeNull();
    const ax = animBox!.x + animBox!.width / 2 + 35, ay = animBox!.y + animBox!.height / 2 - 20;
    await page.mouse.move(ax, ay); await page.mouse.down();
    await page.mouse.move(ax + 20, ay, { steps: 4 }); await page.mouse.up();
    await expect(page.getByRole('button', { name: 'root translate key at frame 10' })).toBeVisible();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => existsSync(path)).toBe(true);
    const doc = JSON.parse(readFileSync(path, 'utf8')).doc;
    expect(doc.bones[0].x).toBeCloseTo(35, 3);
    const translation = doc.animations[0].bones[doc.bones[0].id].translate[0];
    expect(translation.time).toBe(10 / 30);
    expect(translation.x).toBeCloseTo(20, 3);
    expect(translation.y).toBeCloseTo(0, 3);
  } finally { await app.close(); }
});

test('new project imports a PNG and saves it with its attachment', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-png-'));
  const png = join(dir, 'head.png');
  const projectPath = join(dir, 'new.bonework');
  const exportPath = join(dir, 'new.json');
  writeFileSync(png, heroImages().get('a')!);
  const { app, page } = await launchApp();
  try {
    await app.evaluate(({ ipcMain }, paths) => {
      ipcMain.removeHandler('dialog:images');
      ipcMain.handle('dialog:images', () => [paths.png]);
      ipcMain.removeHandler('dialog:save');
      ipcMain.handle('dialog:save', () => paths.project);
      ipcMain.removeHandler('dialog:export');
      ipcMain.handle('dialog:export', () => paths.export);
    }, { png: png.replaceAll('\\', '/'), project: projectPath.replaceAll('\\', '/'), export: exportPath.replaceAll('\\', '/') });
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('button', { name: 'Add PNGs…' }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => existsSync(projectPath)).toBe(true);
    const project = JSON.parse(readFileSync(projectPath, 'utf8'));
    expect(project.doc.slots[0]).toMatchObject({ name: 'head', attachmentName: 'head' });
    expect(project.doc.skins[0].entries[0].attachment).toMatchObject({ type: 'region', width: 10, height: 10 });
    expect(existsSync(join(dir, 'images', 'head.png'))).toBe(true);
    await page.locator('summary').filter({ hasText: 'Export' }).click();
    await page.getByRole('button', { name: 'Spine JSON + atlas + images…' }).click();
    await page.getByRole('button', { name: 'Choose location and export' }).click();
    await expect(page.locator('.notice')).toContainText('Spine files');
    await expect.poll(() => [exportPath, join(dir, 'new.atlas.txt'), join(dir, 'new.png')].every(existsSync)).toBe(true);
    expect(JSON.parse(readFileSync(exportPath, 'utf8')).slots[0].name).toBe('head');
  } finally { await app.close(); }
  const exported = await launchApp([exportPath]);
  try {
    await expect(exported.page).toHaveTitle('new — Bonework');
    expect((await exported.page.evaluate(() => window.__boneworkDebug.state())).error).toBeNull();
  } finally { await exported.app.close(); }
});

test('animation keys survive save and interpolate after reopen', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-keys-'));
  const projectPath = join(dir, 'keys.bonework');
  const first = await launchApp();
  try {
    await first.app.evaluate(({ ipcMain }, path) => {
      ipcMain.removeHandler('dialog:save');
      ipcMain.handle('dialog:save', () => path);
    }, projectPath.replaceAll('\\', '/'));
    // Wide enough to show frame 45, so the drag below does not reach the edge and scroll the timeline.
    await first.page.setViewportSize({ width: 1440, height: 900 });
    await first.page.getByRole('button', { name: 'New', exact: true }).click();
    await first.page.getByRole('button', { name: '+ Animation' }).click();
    await first.page.getByRole('button', { name: 'Key rotate' }).click();
    await first.page.getByRole('spinbutton', { name: 'Frame' }).fill('30');
    await first.page.locator('.animate-properties').getByRole('spinbutton', { name: 'rotation' }).fill('90');
    await first.page.locator('.animate-properties').getByRole('spinbutton', { name: 'rotation' }).press('Tab');
    await expect(first.page.getByRole('button', { name: 'root rotate key at frame 30' })).toBeVisible();
    const key = first.page.getByRole('button', { name: 'root rotate key at frame 30' });
    await key.hover();
    const box = await key.boundingBox();
    expect(box).not.toBeNull();
    await first.page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await first.page.mouse.down();
    await first.page.mouse.move(box!.x + box!.width / 2 + 15 * 14, box!.y + box!.height / 2, { steps: 8 });
    await first.page.mouse.up();
    await expect(first.page.getByRole('button', { name: 'root rotate key at frame 45' })).toBeVisible();
    await first.page.getByRole('button', { name: 'Undo' }).click();
    await expect(first.page.getByRole('button', { name: 'root rotate key at frame 30' })).toBeVisible();
    await first.page.getByRole('button', { name: 'Redo' }).click();
    await expect(first.page.getByRole('button', { name: 'root rotate key at frame 45' })).toBeVisible();
    await first.page.getByRole('button', { name: 'root rotate key at frame 0' }).click();
    await first.page.getByRole('combobox', { name: 'Curve type' }).selectOption('stepped');
    await first.page.getByRole('spinbutton', { name: 'Frame' }).fill('15');
    await expect(first.page.locator('.animate-properties').getByRole('spinbutton', { name: 'rotation' })).toHaveValue('0');
    await first.page.getByRole('combobox', { name: 'Curve type' }).selectOption('bezier');
    const cy2 = first.page.locator('.curve-panel').getByRole('spinbutton', { name: 'cy2' });
    await cy2.fill('0.2'); await cy2.press('Tab');
    await first.page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => existsSync(projectPath)).toBe(true);
    const saved = JSON.parse(readFileSync(projectPath, 'utf8'));
    const boneId = saved.doc.bones[0].id;
    expect(saved.doc.animations[0].bones[boneId].rotate[0].curve).toMatchObject({ type: 'bezier', cy2: 0.2 });
  } finally { await first.app.close(); }

  const second = await launchApp([projectPath]);
  try {
    await second.page.getByText('animation', { exact: true }).click();
    await second.page.getByRole('spinbutton', { name: 'Frame' }).fill('15');
    const actual = Number(await second.page.locator('.animate-properties').getByRole('spinbutton', { name: 'rotation' }).inputValue());
    const expected = 90 * curvePercent({ type: 'bezier', cx1: 0.25, cy1: 0.1, cx2: 0.75, cy2: 0.2 }, 15 / 45);
    expect(actual).toBeCloseTo(expected, 4);
  } finally { await second.app.close(); }
});

test('one slot swaps images, hides on a key, and exports its region setup', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-slots-'));
  const face = join(dir, 'face.png'), smile = join(dir, 'smile.png');
  const projectPath = join(dir, 'slots.bonework'), exportPath = join(dir, 'slots.json');
  const png = heroImages().get('a')!;
  writeFileSync(face, png); writeFileSync(smile, png);
  const first = await launchApp();
  try {
    await first.app.evaluate(({ ipcMain }, paths) => {
      let count = 0;
      ipcMain.removeHandler('dialog:images');
      ipcMain.handle('dialog:images', () => [count++ === 0 ? paths.face : paths.smile]);
      ipcMain.removeHandler('dialog:save');
      ipcMain.handle('dialog:save', () => paths.project);
      ipcMain.removeHandler('dialog:export');
      ipcMain.handle('dialog:export', () => paths.export);
    }, { face: face.replaceAll('\\', '/'), smile: smile.replaceAll('\\', '/'),
      project: projectPath.replaceAll('\\', '/'), export: exportPath.replaceAll('\\', '/') });
    await first.page.getByRole('button', { name: 'New', exact: true }).click();
    await first.page.getByRole('button', { name: 'Add PNGs…' }).click();
    await first.page.getByRole('button', { name: 'face', exact: true }).click();
    await first.page.getByRole('button', { name: 'Add PNGs…' }).click();
    await first.page.getByRole('combobox', { name: 'Slot image' }).selectOption('smile');
    const regionX = first.page.locator('.slot-properties').getByRole('spinbutton', { name: 'x', exact: true });
    await regionX.fill('10'); await regionX.press('Tab');
    await first.page.getByRole('button', { name: '+ Animation' }).click();
    await first.page.getByRole('combobox', { name: 'Slot image' }).selectOption('face');
    await first.page.getByRole('spinbutton', { name: 'Frame' }).fill('15');
    await first.page.getByRole('combobox', { name: 'Slot image' }).selectOption('smile');
    await first.page.getByRole('spinbutton', { name: 'Frame' }).fill('30');
    await first.page.getByRole('combobox', { name: 'Slot image' }).selectOption('');
    const key = first.page.getByRole('button', { name: 'face attachment key at frame 15' });
    await key.scrollIntoViewIfNeeded();
    const box = await key.boundingBox();
    expect(box).not.toBeNull();
    await first.page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await first.page.mouse.down();
    await first.page.mouse.move(box!.x + box!.width / 2 + 5 * 14, box!.y + box!.height / 2, { steps: 5 });
    await first.page.mouse.up();
    await expect(first.page.getByRole('button', { name: 'face attachment key at frame 20' })).toBeVisible();
    await first.page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => existsSync(projectPath)).toBe(true);
    const project = JSON.parse(readFileSync(projectPath, 'utf8'));
    expect(project.doc.slots).toHaveLength(1);
    expect(project.doc.skins[0].entries).toHaveLength(2);
    expect(project.doc.skins[0].entries[1].attachment.x).toBe(10);
    const slotId = project.doc.slots[0].id;
    expect(project.doc.animations[0].slots[slotId].attachment).toMatchObject([
      { time: 0, name: 'face' }, { time: 20 / 30, name: 'smile' }, { time: 1, name: null },
    ]);
    await first.page.locator('summary').filter({ hasText: 'Export' }).click();
    await first.page.getByRole('button', { name: 'Spine JSON + atlas + images…' }).click();
    await first.page.getByRole('button', { name: 'Choose location and export' }).click();
    await expect(first.page.locator('.notice')).toContainText('Spine files');
    await expect.poll(() => existsSync(exportPath)).toBe(true);
    const exported = JSON.parse(readFileSync(exportPath, 'utf8'));
    expect(exported.skins[0].attachments.face.smile.x).toBe(10);
    expect(exported.animations.animation.slots.face.attachment[1]).toMatchObject({ name: 'smile' });
  } finally { await first.app.close(); }
  const reopened = await launchApp([projectPath]);
  try {
    await reopened.page.getByRole('button', { name: 'face', exact: true }).click();
    await reopened.page.getByText('animation', { exact: true }).click();
    await reopened.page.getByRole('spinbutton', { name: 'Frame' }).fill('25');
    await expect(reopened.page.getByRole('combobox', { name: 'Slot image' })).toHaveValue('smile');
    await reopened.page.getByRole('spinbutton', { name: 'Frame' }).fill('35');
    await expect(reopened.page.getByRole('combobox', { name: 'Slot image' })).toHaveValue('');
  } finally { await reopened.app.close(); }
});

test('convert a region to mesh, drag a vertex, and reopen the exported mesh', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-mesh-'));
  const png = join(dir, 'face.png'), projectPath = join(dir, 'mesh.bonework'), exportPath = join(dir, 'mesh.json');
  writeFileSync(png, heroImages().get('a')!);
  const first = await launchApp();
  try {
    await first.app.evaluate(({ ipcMain }, paths) => {
      ipcMain.removeHandler('dialog:images'); ipcMain.handle('dialog:images', () => [paths.png]);
      ipcMain.removeHandler('dialog:save'); ipcMain.handle('dialog:save', () => paths.project);
      ipcMain.removeHandler('dialog:export'); ipcMain.handle('dialog:export', () => paths.export);
    }, { png: png.replaceAll('\\', '/'), project: projectPath.replaceAll('\\', '/'), export: exportPath.replaceAll('\\', '/') });
    await first.page.getByRole('button', { name: 'New', exact: true }).click();
    await first.page.getByRole('button', { name: 'Add PNGs…' }).click();
    await first.page.getByRole('button', { name: 'face', exact: true }).click();
    await first.page.getByRole('button', { name: 'Convert to mesh' }).click();
    await first.page.locator('summary').filter({ hasText: 'View' }).click();
    await first.page.getByRole('button', { name: 'Fit to content (F)' }).click();
    const box = await first.page.locator('.viewport').boundingBox();
    expect(box).not.toBeNull();
    const zoom = Math.min(box!.width, box!.height) * 0.9 / 10;
    const x = box!.x + box!.width / 2 - 5 * zoom;
    const y = box!.y + box!.height / 2 + 5 * zoom;
    await first.page.mouse.move(x, y); await first.page.mouse.down();
    await first.page.mouse.move(x + 40, y - 25, { steps: 5 }); await first.page.mouse.up();
    await expect(first.page.locator('.mesh-properties').getByRole('spinbutton', { name: 'x' })).not.toHaveValue('-5');
    await first.page.getByRole('button', { name: 'Insert after vertex' }).click();
    await first.page.getByRole('button', { name: 'Delete vertex' }).click();
    await first.page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => existsSync(projectPath)).toBe(true);
    const saved = JSON.parse(readFileSync(projectPath, 'utf8'));
    expect(saved.doc.skins[0].entries[0].attachment).toMatchObject({ type: 'mesh', hull: 4 });
    expect(saved.doc.skins[0].entries[0].attachment.vertices.xy[0]).not.toBe(-5);
    await first.page.locator('summary').filter({ hasText: 'Export' }).click();
    await first.page.getByRole('button', { name: 'Spine JSON + atlas + images…' }).click();
    await first.page.getByRole('button', { name: 'Choose location and export' }).click();
    await expect(first.page.locator('.notice')).toContainText('Spine files');
    await expect.poll(() => existsSync(exportPath)).toBe(true);
    expect(JSON.parse(readFileSync(exportPath, 'utf8')).skins[0].attachments.face.face).toMatchObject({ type: 'mesh', hull: 4 });
  } finally { await first.app.close(); }
  const reopened = await launchApp([projectPath]);
  try {
    await reopened.page.getByRole('button', { name: 'face', exact: true }).click();
    await expect(reopened.page.getByRole('button', { name: 'Edit vertices' })).toBeVisible();
    expect((await reopened.page.evaluate(() => window.__boneworkDebug.state())).error).toBeNull();
  } finally { await reopened.app.close(); }
});

test('slot tint and draw order edit, animate, save and export', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-order-'));
  const back = join(dir, 'back.png'), front = join(dir, 'front.png');
  const projectPath = join(dir, 'order.bonework'), exportPath = join(dir, 'order.json');
  const png = heroImages().get('a')!;
  writeFileSync(back, png); writeFileSync(front, png);
  const { app, page } = await launchApp();
  try {
    await app.evaluate(({ ipcMain }, paths) => {
      ipcMain.removeHandler('dialog:images'); ipcMain.handle('dialog:images', () => [paths.back, paths.front]);
      ipcMain.removeHandler('dialog:save'); ipcMain.handle('dialog:save', () => paths.project);
      ipcMain.removeHandler('dialog:export'); ipcMain.handle('dialog:export', () => paths.export);
    }, { back: back.replaceAll('\\', '/'), front: front.replaceAll('\\', '/'),
      project: projectPath.replaceAll('\\', '/'), export: exportPath.replaceAll('\\', '/') });
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('button', { name: 'Add PNGs…' }).click();
    await page.getByRole('button', { name: 'back', exact: true }).first().click();
    await page.getByRole('button', { name: 'Move back toward front' }).click();
    await page.getByRole('textbox', { name: 'Slot tint' }).fill('#ff0000');
    const opacity = page.getByRole('spinbutton', { name: 'Slot opacity' });
    await opacity.fill('80'); await opacity.press('Tab');
    await page.getByRole('button', { name: '+ Animation' }).click();
    await page.getByRole('button', { name: 'Key color' }).click();
    await page.getByRole('button', { name: 'Key draw order' }).click();
    await page.getByRole('spinbutton', { name: 'Frame' }).fill('30');
    await opacity.fill('20'); await opacity.press('Tab');
    await page.getByRole('button', { name: 'Move back toward back' }).click();
    await expect(page.getByRole('button', { name: 'back color key at frame 30' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'draw order key at frame 30', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'back color key at frame 0' }).click();
    await page.getByRole('combobox', { name: 'Curve type' }).selectOption('stepped');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => existsSync(projectPath)).toBe(true);
    await page.locator('summary').filter({ hasText: 'Export' }).click();
    await page.getByRole('button', { name: 'Spine JSON + atlas + images…' }).click();
    await page.getByRole('button', { name: 'Choose location and export' }).click();
    await expect(page.locator('.notice')).toContainText('Spine files');
    await expect.poll(() => existsSync(exportPath)).toBe(true);
    const exported = JSON.parse(readFileSync(exportPath, 'utf8'));
    expect(exported.slots.map((s: { name: string }) => s.name)).toEqual(['front', 'back']);
    expect(exported.slots[1].color).toBe('ff0000cc');
    expect(exported.animations.animation.slots.back.color[1]).toMatchObject({ time: 1, color: 'ff000033' });
    expect(exported.animations.animation.drawOrder).toHaveLength(2);
  } finally { await app.close(); }
  const reopened = await launchApp([projectPath]);
  try {
    await reopened.page.getByRole('button', { name: 'back', exact: true }).first().click();
    await reopened.page.getByText('animation', { exact: true }).click();
    await reopened.page.getByRole('spinbutton', { name: 'Frame' }).fill('15');
    const actual = Number(await reopened.page.getByRole('spinbutton', { name: 'Slot opacity' }).inputValue());
    expect(actual).toBeCloseTo(80, 3);
    await reopened.page.getByRole('spinbutton', { name: 'Frame' }).fill('30');
    await expect(reopened.page.getByRole('button', { name: 'Move back toward front' })).toBeEnabled();
    expect((await reopened.page.evaluate(() => window.__boneworkDebug.state())).error).toBeNull();
  } finally { await reopened.app.close(); }
});

test('create a skin variant that replaces the visible slot image', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-skin-'));
  const base = join(dir, 'face.png'), variant = join(dir, 'smile.png');
  const projectPath = join(dir, 'skin.bonework'), exportPath = join(dir, 'skin.json');
  const png = heroImages().get('a')!;
  writeFileSync(base, png); writeFileSync(variant, png);
  const { app, page } = await launchApp();
  try {
    await app.evaluate(({ ipcMain }, paths) => {
      let count = 0;
      ipcMain.removeHandler('dialog:images');
      ipcMain.handle('dialog:images', () => [count++ === 0 ? paths.base : paths.variant]);
      ipcMain.removeHandler('dialog:save'); ipcMain.handle('dialog:save', () => paths.project);
      ipcMain.removeHandler('dialog:export'); ipcMain.handle('dialog:export', () => paths.export);
    }, { base: base.replaceAll('\\', '/'), variant: variant.replaceAll('\\', '/'),
      project: projectPath.replaceAll('\\', '/'), export: exportPath.replaceAll('\\', '/') });
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('button', { name: 'Add PNGs…' }).click();
    await page.getByRole('button', { name: 'face', exact: true }).first().click();
    await page.getByRole('button', { name: '+ Skin' }).click();
    await expect(page.getByRole('combobox', { name: 'Skin' })).toHaveValue('skin');
    await page.getByRole('button', { name: 'Replace active image in this skin…' }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => existsSync(projectPath)).toBe(true);
    const saved = JSON.parse(readFileSync(projectPath, 'utf8'));
    expect(saved.doc.skins[1].entries[0]).toMatchObject({ key: 'face', attachment: { name: 'smile' } });
    await page.locator('summary').filter({ hasText: 'Export' }).click();
    await page.getByRole('button', { name: 'Spine JSON + atlas + images…' }).click();
    await page.getByRole('button', { name: 'Choose location and export' }).click();
    await expect(page.locator('.notice')).toContainText('Spine files');
    await expect.poll(() => existsSync(exportPath)).toBe(true);
    const exported = JSON.parse(readFileSync(exportPath, 'utf8'));
    expect(exported.skins[1].attachments.face.face).toMatchObject({ name: 'smile' });
  } finally { await app.close(); }
  const reopened = await launchApp([projectPath]);
  try {
    await reopened.page.getByRole('combobox', { name: 'Skin' }).selectOption('skin');
    expect((await reopened.page.evaluate(() => window.__boneworkDebug.state())).error).toBeNull();
  } finally { await reopened.app.close(); }
});
