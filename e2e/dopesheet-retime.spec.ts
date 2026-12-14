import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { createAnimation, LINEAR, type Curve } from '../src/core/model';
import { createProject, parseProject, serializeProject } from '../src/io/project';
import { readSpineJson } from '../src/io/spine-json/read';
import { heroDoc, heroImages } from '../tests/helpers/hero';
import { launchApp } from './fixtures';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const key = (page: Page, track: string, frame: number) => button(page, `${track} key at frame ${frame}`);
const startCurve: Curve = { type: 'bezier', cx1: 0.125, cy1: 0.75, cx2: 0.5, cy2: 0.875 };
const otherCurve: Curve = { type: 'bezier', cx1: 0.25, cy1: -0.125, cx2: 0.625, cy2: 1.25 };
const normalizedTimes = <T extends { time: number }>(keys: T[] | undefined) =>
  keys?.map(k => ({ ...k, time: Number(k.time.toFixed(8)) }));

function makeFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-retime-'));
  const file = join(dir, 'rig.bonework');
  const doc = heroDoc(), animation = createAnimation('flight');
  doc.fps = 30;
  const boneId = doc.bones[0].id, slotId = doc.slots[0].id;
  animation.bones[boneId] = { rotate: [
    { time: 0.1, angle: 5, curve: startCurve },
    { time: 0.3, angle: 34, curve: otherCurve },
    { time: 0.5, angle: -7, curve: LINEAR },
    { time: 1, angle: 10, curve: LINEAR },
  ] };
  animation.slots[slotId] = { attachment: [{ time: 0.1, name: 'a' }, { time: 0.5, name: null }] };
  doc.animations.push(animation);
  mkdirSync(join(dir, 'images'));
  for (const [name, png] of heroImages()) writeFileSync(join(dir, 'images', name + '.png'), png);
  writeFileSync(file, serializeProject(createProject(doc)));
  return { dir, file, animation, boneId, slotId };
}

async function enterAnimation(page: Page, name: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('.scene-sidebar .list li').getByText(name, { exact: true }).click();
  await expect(page.getByRole('region', { name: 'Dopesheet', exact: true })).toBeVisible();
}

async function selectRange(page: Page) {
  await key(page, 'root rotate', 3).click();
  for (const frame of [9, 15]) await key(page, 'root rotate', frame).click({ modifiers: ['Control'] });
  for (const frame of [3, 15]) await key(page, 'a attachment', frame).click({ modifiers: ['Control'] });
  await expect(page.locator('.dopesheet-selection-count')).toHaveText('5 keys selected');
}

async function dragRange(page: Page, edge: 'end' | 'start', deltaFrames: number, cancel = false) {
  const handle = button(page, 'Drag range ' + edge);
  await handle.scrollIntoViewIfNeeded();
  const rect = (await handle.boundingBox())!;
  const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + deltaFrames * 14, y, { steps: 7 });
  if (cancel) await page.keyboard.press('Escape');
  await page.mouse.up();
}

async function exportJson(app: ElectronApplication, page: Page, output: string) {
  await app.evaluate(({ ipcMain }, path) => {
    ipcMain.removeHandler('dialog:export');
    ipcMain.handle('dialog:export', () => path);
  }, output);
  await page.locator('summary[title="Export"]').click();
  await page.getByRole('button', { name: /Spine JSON \+ atlas/ }).click();
  await button(page, 'Choose location and export').click();
  await expect.poll(() => existsSync(output)).toBe(true);
  return readSpineJson(readFileSync(output, 'utf8')).doc;
}

test('stretches and reverses a mixed selection, retains Graph selection, saves and exports reversed curves', async () => {
  const { file, dir, boneId, slotId, animation } = makeFixture();
  const { app, page } = await launchApp([file]);
  const saved = () => parseProject(readFileSync(file, 'utf8')).doc.animations[0];
  const reversed = [
    { time: 0.1, angle: -7, curve: { type: 'bezier', cx1: 0.375, cy1: -0.25, cx2: 0.75, cy2: 1.125 } },
    { time: 0.4, angle: 34, curve: { type: 'bezier', cx1: 0.5, cy1: 0.125, cx2: 0.875, cy2: 0.25 } },
    { time: 0.7, angle: 5, curve: LINEAR }, animation.bones[boneId].rotate![3],
  ];
  try {
    await enterAnimation(page, 'flight');
    await selectRange(page);
    await dragRange(page, 'end', 6, true);
    await expect(button(page, 'Undo')).toBeDisabled();
    await expect(key(page, 'root rotate', 15)).toHaveAttribute('aria-pressed', 'true');
    await dragRange(page, 'end', 6);
    for (const frame of [3, 12, 21]) await expect(key(page, 'root rotate', frame)).toHaveAttribute('aria-pressed', 'true');
    await button(page, 'Retime keys').click();
    await button(page, 'Reverse keys').click();
    await page.getByRole('tab', { name: 'Graph', exact: true }).click();
    await expect(page.locator('.graph-selection-count')).toHaveText('3 keys selected'); // Rotation keys are numeric; attachments are discrete.
    for (const frame of [3, 12, 21]) {
      await expect(page.locator(`circle[aria-label="root / rotation key at frame ${frame}"]`)).toHaveClass(/selected-key/);
    }
    await page.getByRole('tab', { name: 'Dopesheet', exact: true }).click();
    await expect(page.locator('.dopesheet-selection-count')).toHaveText('5 keys selected');
    await button(page, 'Save').click();
    await expect.poll(() => normalizedTimes(saved().bones[boneId].rotate)).toEqual(reversed);
    expect(normalizedTimes(saved().slots[slotId].attachment)).toEqual([{ time: 0.1, name: null }, { time: 0.7, name: 'a' }]);
    await button(page, 'Undo').click();
    await button(page, 'Undo').click();
    await expect(button(page, 'Undo')).toBeDisabled();
    await button(page, 'Save').click();
    await expect.poll(saved).toEqual(animation);
    await button(page, 'Redo').click();
    await button(page, 'Redo').click();
    await button(page, 'Save').click();
    await expect.poll(() => normalizedTimes(saved().bones[boneId].rotate)).toEqual(reversed);
    const exported = await exportJson(app, page, join(dir, 'export', 'rig.json'));
    expect(normalizedTimes(exported.animations[0].bones[exported.bones[0].id].rotate)).toEqual(reversed);
    expect(normalizedTimes(exported.animations[0].slots[exported.slots[0].id].attachment)).toEqual(normalizedTimes(saved().slots[slotId].attachment));
  } finally { await app.close(); }
  const reopened = await launchApp([file]);
  try {
    await enterAnimation(reopened.page, 'flight');
    for (const frame of [3, 12, 21, 30]) await expect(key(reopened.page, 'root rotate', frame)).toHaveCount(1);
    await expect(key(reopened.page, 'a attachment', 21)).toHaveCount(1);
  } finally { await reopened.app.close(); }
});

test('numeric range collision leaves all tracks and Undo history intact, then accepts another range', async () => {
  const { file, animation, boneId } = makeFixture();
  const { app, page } = await launchApp([file]);
  try {
    await enterAnimation(page, 'flight');
    await selectRange(page);
    await button(page, 'Retime keys').click();
    const end = page.getByRole('spinbutton', { name: 'End frame', exact: true });
    await end.fill('30'); // The unselected rotation key occupies this destination.
    await button(page, 'Apply range').click();
    await expect(page.getByRole('alert').filter({ hasText: /occup|exist|collision|another key/i }).first()).toBeVisible();
    await expect(button(page, 'Undo')).toBeDisabled();
    await expect(page.locator('.dopesheet-selection-count')).toHaveText('5 keys selected');
    expect(parseProject(readFileSync(file, 'utf8')).doc.animations[0]).toEqual(animation);
    if (!(await end.isVisible())) await button(page, 'Retime keys').click();
    await page.getByRole('spinbutton', { name: 'Start frame', exact: true }).fill('6');
    await end.fill('24');
    await button(page, 'Apply range').click();
    await expect(key(page, 'root rotate', 24)).toHaveAttribute('aria-pressed', 'true');
    await button(page, 'Save').click();
    await expect.poll(() => normalizedTimes(parseProject(readFileSync(file, 'utf8')).doc.animations[0].bones[boneId].rotate)?.map(k => k.time))
      .toEqual([0.2, 0.5, 0.8, 1]);
  } finally { await app.close(); }
});

test('dragging past the other handle reverses the selection and Shift retains subframes', async () => {
  const { file, boneId } = makeFixture();
  const { app, page } = await launchApp([file]);
  try {
    await enterAnimation(page, 'flight');
    await selectRange(page);
    await page.keyboard.down('Shift');
    try { await dragRange(page, 'start', 17.5); } finally { await page.keyboard.up('Shift'); }
    await button(page, 'Save').click();
    const keys = () => parseProject(readFileSync(file, 'utf8')).doc.animations[0].bones[boneId].rotate!;
    await expect.poll(() => keys().map(k => k.angle)).toEqual([-7, 34, 5, 10]);
    for (const [index, frame] of [15, 17.75, 20.5, 30].entries()) expect(keys()[index].time * 30).toBeCloseTo(frame, 4);
  } finally { await app.close(); }
});

const studio = process.env.BONEWORK_RETIME_STUDIO_JSON;
test('reverses a full idle animation on a scratch copy of the studio duck and exports the new timing', async () => {
  test.skip(!studio, 'Set BONEWORK_RETIME_STUDIO_JSON to the animated TESTVIT JSON to run this studio case.');
  const source = readFileSync(studio!, 'utf8');
  const dir = mkdtempSync(join(tmpdir(), 'bonework-retime-studio-'));
  const file = join(dir, 'nuoc.json');
  writeFileSync(file, source);
  cpSync(join(dirname(studio!), 'images'), join(dir, 'images'), { recursive: true });
  const before = readSpineJson(source).doc;
  const { app, page } = await launchApp([file]);
  try {
    await enterAnimation(page, 'idle');
    await page.locator('.dopesheet').focus();
    await page.keyboard.press('Control+a');
    const count = await page.locator('.dopesheet-key').count();
    expect(count).toBeGreaterThan(10);
    await expect(page.locator('.dopesheet-selection-count')).toHaveText(count + ' keys selected');
    await button(page, 'Retime keys').click();
    await page.screenshot({ path: test.info().outputPath('studio-duck-range.png') });
    await button(page, 'Reverse keys').click();
    const after = await exportJson(app, page, join(dir, 'export', 'nuoc.json'));
    const oldIdle = before.animations.find(a => a.name === 'idle')!, newIdle = after.animations.find(a => a.name === 'idle')!;
    const oldBone = before.bones.find(b => b.name === 'Water')!, newBone = after.bones.find(b => b.name === 'Water')!;
    const oldKeys = oldIdle.bones[oldBone.id].translate!, newKeys = newIdle.bones[newBone.id].translate!;
    expect(newKeys.map(k => [k.x, k.y])).toEqual([...oldKeys].reverse().map(k => [k.x, k.y]));
    const end = oldKeys[oldKeys.length - 1].time;
    for (const [index, old] of [...oldKeys].reverse().entries()) expect(newKeys[index].time).toBeCloseTo(end - old.time, 3);
    const otherA = before.animations.find(a => a.name === 'blobbing')!, otherB = after.animations.find(a => a.name === 'blobbing')!;
    const oldLayer = before.bones.find(b => b.name === 'Layer 1')!, newLayer = after.bones.find(b => b.name === 'Layer 1')!;
    expect(otherB.bones[newLayer.id].rotate).toEqual(otherA.bones[oldLayer.id].rotate);
    expect(readFileSync(studio!, 'utf8')).toBe(source);
  } finally { await app.close(); }
});
