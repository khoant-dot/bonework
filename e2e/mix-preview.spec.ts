import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { parseColor } from '../src/core/color';
import { createAnimation, createBone, createDoc, createRegion, createSkin, createSlot, LINEAR } from '../src/core/model';
import { createProject, parseProject, serializeProject } from '../src/io/project';
import { decodePng } from '../src/io/png';
import { solidPng } from '../tests/helpers/images';
import { launchApp } from './fixtures';

function makeFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-mixing-')), file = join(dir, 'mix.bonework');
  const doc = createDoc(), body = createBone('body', doc.bones[0].id);
  doc.bones.push(body);
  const sprite = createSlot('Sprite', body.id, { attachmentName: 'sprite' });
  const marker = createSlot('Marker', doc.bones[0].id, { attachmentName: 'marker' });
  const markerSkin = createSkin('reference');
  doc.slots.push(sprite, marker);
  doc.skins[0].entries.push({ slotId: sprite.id, key: 'sprite', attachment: createRegion('paper') });
  markerSkin.entries.push({ slotId: marker.id, key: 'marker', attachment: createRegion('green', { x: -48, width: 18, height: 18 }) });
  doc.skins.push(markerSkin);
  const warm = createAnimation('Warm'), blue = createAnimation('Blue'), slide = createAnimation('Slide');
  warm.slots[sprite.id] = { color: [{ time: 0, color: parseColor('ff0000'), curve: LINEAR },
    { time: 2, color: parseColor('ffff00'), curve: LINEAR }] };
  blue.slots[sprite.id] = { color: [{ time: 0, color: parseColor('0000ff'), curve: LINEAR },
    { time: 2, color: parseColor('0000ff'), curve: LINEAR }] };
  slide.bones[body.id] = { translate: [{ time: 0, x: 40, y: 0, curve: LINEAR },
    { time: 2, x: 40, y: 0, curve: LINEAR }] };
  doc.animations.push(warm, blue, slide);
  mkdirSync(join(dir, 'images'));
  for (const [name, color] of [['paper', [255, 255, 255, 255]], ['green', [0, 255, 0, 255]]] as const) {
    writeFileSync(join(dir, 'images', name + '.png'), solidPng(32, 32, [...color]));
  }
  const project = createProject(doc);
  project.editor.skinPreview = { activeSkinId: doc.skins[0].id, pinnedSkinIds: [markerSkin.id] };
  writeFileSync(file, serializeProject(project));
  return { file, doc };
}

const trigger = (page: Page) => page.getByRole('button', { name: 'Mix preview', exact: true });
const panel = (page: Page) => page.getByRole('dialog', { name: 'Mix preview', exact: true });
const previewFrame = (page: Page) => panel(page).getByRole('slider', { name: 'Preview frame' });
const surface = (page: Page) => panel(page).getByLabel('Mixed animation preview', { exact: true });
const anim = (page: Page, name: string) => page.locator('.scene-sidebar .list').getByText(name, { exact: true }).click();
const editorState = (page: Page) => page.evaluate(() => window.__boneworkDebug.state());

// Measures rendered artwork, including any pin-only attachments. The luminance of the window chrome
// cannot satisfy the saturated colour predicates. Small colour-management differences are tolerated.
async function pigment(canvas: Locator, rgb: [number, number, number]) {
  const image = decodePng(await canvas.screenshot());
  let count = 0, sumX = 0;
  for (let p = 0; p < image.data.length; p += 4) {
    if (rgb.every((channel, i) => Math.abs(image.data[p + i] - channel) <= 5)) {
      count++; sumX += (p / 4) % image.width;
    }
  }
  return { count, x: count ? sumX / count : NaN };
}
async function hasPigment(canvas: Locator, rgb: [number, number, number]) {
  await expect.poll(async () => (await pigment(canvas, rgb)).count).toBeGreaterThan(40);
}
async function seekByKeyboard(slider: Locator, frame: number) {
  await slider.press('Home');
  for (let i = 0; i < frame; i++) await slider.press('ArrowRight');
  await expect(slider).toHaveValue(String(frame));
}
function changedPixels(first: Buffer, second: Buffer) {
  const a = decodePng(first), b = decodePng(second);
  expect([b.width, b.height]).toEqual([a.width, a.height]);
  let n = 0;
  for (let p = 0; p < a.data.length; p += 4) {
    if (Math.max(...[0, 1, 2].map(i => Math.abs(a.data[p + i] - b.data[p + i]))) > 12) n++;
  }
  return n;
}

test('renders the source playhead, midpoint and destination of a fade and leaves the authoring timeline intact', async () => {
  const { file, doc } = makeFixture();
  const { app, page } = await launchApp([file]);
  try {
    await anim(page, 'Warm');
    await page.getByRole('button', { name: 'Sprite color key at frame 0', exact: true }).click();
    const mainFrame = page.getByRole('spinbutton', { name: 'Frame', exact: true });
    await mainFrame.fill('15'); await mainFrame.press('Enter');
    await trigger(page).click();
    const dialog = panel(page), canvas = surface(page);
    await expect(dialog).toBeVisible();
    await dialog.getByRole('combobox', { name: 'To animation' }).selectOption({ label: 'Blue' });
    const duration = dialog.getByRole('spinbutton', { name: 'Mix duration in frames' });
    await duration.fill('20'); await duration.press('Tab');
    await hasPigment(canvas, [255, 64, 0]);
    await hasPigment(canvas, [0, 255, 0]);
    await seekByKeyboard(previewFrame(page), 10);
    await hasPigment(canvas, [128, 53, 128]);
    await seekByKeyboard(previewFrame(page), 20);
    await hasPigment(canvas, [0, 0, 255]);
    await previewFrame(page).press('Delete');
    await previewFrame(page).press('Space');
    expect(await editorState(page)).toMatchObject({ animation: 'Warm', time: 0.5, playing: false });
    await duration.fill('0'); await duration.press('Tab');
    await seekByKeyboard(previewFrame(page), 0);
    await hasPigment(canvas, [0, 0, 255]);
    await previewFrame(page).press('Escape');
    await expect(dialog).toBeHidden(); await expect(trigger(page)).toBeFocused();
    await expect(mainFrame).toHaveValue('15');
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await expect(page.locator('.dopesheet-selection-count')).toHaveText('1 keys selected');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    expect(parseProject(readFileSync(file, 'utf8')).doc).toEqual(doc);
  } finally { await app.close(); }
});

test('layer influence moves an overlay-keyed bone and preserves base-only slot tint, and Setup dismisses preview', async () => {
  const { file } = makeFixture();
  const { app, page } = await launchApp([file]);
  try {
    await anim(page, 'Warm'); await trigger(page).click();
    const dialog = panel(page), canvas = surface(page);
    await dialog.getByRole('combobox', { name: 'Preview mode' }).selectOption({ label: 'Layer' });
    await dialog.getByRole('combobox', { name: 'To animation' }).selectOption({ label: 'Slide' });
    const influence = dialog.getByRole('slider', { name: 'Layer influence' });
    await influence.press('Home'); await expect(influence).toHaveValue('0');
    await hasPigment(canvas, [255, 0, 0]);
    const atZero = await pigment(canvas, [255, 0, 0]);
    await influence.press('End'); await expect(influence).toHaveValue('100');
    await hasPigment(canvas, [255, 0, 0]);
    await hasPigment(canvas, [0, 255, 0]);
    const full = await pigment(canvas, [255, 0, 0]);
    expect(full.x - atZero.x).toBeGreaterThan(8);
    await anim(page, 'Setup pose');
    await expect(dialog).toBeHidden();
  } finally { await app.close(); }
});

const studio = process.env.BONEWORK_MIX_STUDIO_JSON;
test('plays and scrubs the studio duck in a compact preview, then restores keyboard focus', async () => {
  test.skip(!studio, 'Set BONEWORK_MIX_STUDIO_JSON to the animated source JSON.');
  const before = readFileSync(studio!);
  const dir = mkdtempSync(join(tmpdir(), 'bonework-mix-duck-')), file = join(dir, 'nuoc.json');
  writeFileSync(file, before);
  cpSync(join(dirname(studio!), 'images'), join(dir, 'images'), { recursive: true });
  const { app, page } = await launchApp([file]);
  try {
    await page.setViewportSize({ width: 1024, height: 600 });
    await anim(page, 'idle'); await trigger(page).click();
    const dialog = panel(page), slider = previewFrame(page), canvas = surface(page);
    await dialog.getByRole('combobox', { name: 'To animation' }).selectOption({ label: 'blobbing' });
    await dialog.getByRole('spinbutton', { name: 'Mix duration in frames' }).fill('20');
    await slider.focus();
    const bounds = (await dialog.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(1025);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(601);
    const start = await canvas.screenshot();
    await seekByKeyboard(slider, 10);
    const middle = await canvas.screenshot();
    expect(changedPixels(start, middle)).toBeGreaterThan(80);
    await page.screenshot({ path: test.info().outputPath('studio-mix-preview.png') });
    await dialog.getByRole('button', { name: 'Play preview' }).click();
    await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(12);
    await dialog.getByRole('button', { name: 'Pause preview' }).click();
    const paused = await slider.inputValue();
    await page.waitForTimeout(125); expect(await slider.inputValue()).toBe(paused);
    expect(await editorState(page)).toMatchObject({ animation: 'idle', time: 0, playing: false, error: null });
    await dialog.getByRole('button', { name: 'Close mix preview' }).click();
    await expect(dialog).toBeHidden(); await expect(trigger(page)).toBeFocused();
    expect(readFileSync(file)).toEqual(before);
    expect(readFileSync(studio!)).toEqual(before);
  } finally { await app.close(); }
});

test('additive mode stacks motion onto base pose and multi-track supports add, mute and remove', async () => {
  const { file, doc } = makeFixture();
  // Give Warm a base X translation (+25) so Replace (x=40) vs Additive (x=25+40=65) is visually distinct.
  const body = doc.bones[1];
  const warm = doc.animations.find(a => a.name === 'Warm')!;
  warm.bones[body.id] = { translate: [{ time: 0, x: 25, y: 0, curve: LINEAR }, { time: 2, x: 25, y: 0, curve: LINEAR }] };
  const project = parseProject(readFileSync(file, 'utf8'));
  project.doc = doc;
  writeFileSync(file, serializeProject(project));

  const { app, page } = await launchApp([file]);
  try {
    await page.setViewportSize({ width: 1024, height: 600 });
    await anim(page, 'Warm');
    await trigger(page).click();
    const dialog = panel(page), canvas = surface(page);
    await expect(dialog).toBeVisible();

    const modeSelect = dialog.getByRole('combobox', { name: 'Preview mode' });
    await modeSelect.selectOption({ label: 'Layer' });
    await dialog.getByRole('combobox', { name: 'To animation' }).selectOption({ label: 'Slide' });
    await hasPigment(canvas, [255, 0, 0]);
    const replacePos = await pigment(canvas, [255, 0, 0]);

    // Switching to Additive stacks Slide (+40) ON TOP of Warm (+25) -> farther right than Replace (+40).
    await modeSelect.selectOption({ label: 'Additive' });
    await expect.poll(async () => (await pigment(canvas, [255, 0, 0])).x - replacePos.x).toBeGreaterThan(4);

    // Add Track 2 with Blue (Replace) to tint the sprite blue while preserving Track 1 additive offset.
    await dialog.getByRole('button', { name: 'Add track' }).click();
    await dialog.getByRole('combobox', { name: 'Track 2 animation' }).selectOption({ label: 'Blue' });
    await dialog.getByRole('combobox', { name: 'Track 2 blend' }).selectOption({ label: 'Replace' });
    await hasPigment(canvas, [0, 0, 255]);

    const bounds = (await dialog.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(1025);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(601);
    await page.screenshot({ path: test.info().outputPath('multi-track-mix-preview.png') });

    // Mute Track 2 -> sprite returns to red; then remove Track 2.
    const muteBtn = dialog.getByRole('button', { name: 'Mute track 2' });
    await muteBtn.click();
    await expect(muteBtn).toHaveAttribute('aria-pressed', 'true');
    await hasPigment(canvas, [255, 0, 0]);

    await dialog.getByRole('button', { name: 'Remove track 2' }).click();
    await expect(dialog.getByRole('combobox', { name: 'Track 2 animation' })).toHaveCount(0);

    await dialog.getByRole('button', { name: 'Close mix preview' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  } finally { await app.close(); }
});
