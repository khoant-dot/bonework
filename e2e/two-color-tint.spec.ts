import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Locator } from '@playwright/test';
import { createAnimation, createDoc, createRegion, createSlot } from '../src/core/model';
import { createProject, parseProject, serializeProject } from '../src/io/project';
import { decodePng } from '../src/io/png';
import { solidPng } from '../tests/helpers/images';
import { launchApp } from './fixtures';

function makeBlackSpriteFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-twocolor-'));
  const file = join(dir, 'flash.bonework');
  const doc = createDoc();
  const slot = createSlot('Hero', doc.bones[0].id, { attachmentName: 'hero' });
  doc.slots.push(slot);
  doc.skins[0].entries.push({ slotId: slot.id, key: 'hero', attachment: createRegion('black', { width: 48, height: 48 }) });
  doc.animations.push(createAnimation('HitFlash'));
  mkdirSync(join(dir, 'images'));
  // Solid opaque black PNG: single-color tint keeps it black; only true two-color dark tint colors it.
  writeFileSync(join(dir, 'images', 'black.png'), solidPng(48, 48, [0, 0, 0, 255]));
  writeFileSync(file, serializeProject(createProject(doc)));
  return { file, slotId: slot.id };
}

async function countPixels(viewport: Locator, predicate: (r: number, g: number, b: number) => boolean) {
  const img = decodePng(await viewport.screenshot());
  const yStart = Math.min(44, Math.floor(img.height / 4));
  const yEnd = Math.max(yStart + 1, img.height - yStart);
  let n = 0;
  for (let y = yStart; y < yEnd; y++) {
    for (let x = 0; x < img.width; x++) {
      const p = (y * img.width + x) * 4;
      if (predicate(img.data[p], img.data[p + 1], img.data[p + 2])) n++;
    }
  }
  return n;
}

const isRed = (r: number, g: number, b: number) => r > 200 && g < 35 && b < 35;
const isPurple = (r: number, g: number, b: number) => Math.abs(r - 128) <= 22 && g < 35 && Math.abs(b - 128) <= 22;
// Flat outgoing tangent at key 0 -> Bézier (1/3, 0, 2/3, 2/3), p(0.5) = 0.375 -> (159, 0, 96)
const isFlatOutMidpoint = (r: number, g: number, b: number) => Math.abs(r - 159) <= 20 && g < 35 && Math.abs(b - 96) <= 20;

test('renders dark tint on a black sprite, animates twoColor interpolation, and saves/reopens cleanly', async () => {
  const { file, slotId } = makeBlackSpriteFixture();
  const { app, page } = await launchApp([file]);
  try {
    // Select Hero slot in Setup
    await page.getByRole('button', { name: 'Hero', exact: true }).first().click();
    const stage = page.locator('.viewport');
    expect(await countPixels(stage, isRed)).toBeLessThan(15);

    // Enable Tint black and pick pure red dark tint -> black sprite turns red on WebGL2 canvas
    await page.getByRole('checkbox', { name: 'Tint black', exact: true }).check();
    const darkPicker = page.getByLabel('Slot dark tint', { exact: true });
    await expect(darkPicker).toBeVisible();
    await darkPicker.fill('#ff0000');
    await expect.poll(() => countPixels(stage, isRed)).toBeGreaterThan(200);

    // Animate: key dark red at frame 0 and dark blue at frame 20 -> midpoint frame 10 renders purple
    await page.locator('.scene-sidebar .list').getByText('HitFlash', { exact: true }).click();
    await page.getByRole('button', { name: 'Key two-color', exact: true }).click();

    const frameInput = page.getByRole('spinbutton', { name: 'Frame', exact: true });
    await frameInput.fill('20');
    await frameInput.press('Enter');
    await page.getByLabel('Slot dark tint', { exact: true }).fill('#0000ff');

    // Dopesheet shows the twoColor track keys
    await expect(page.getByRole('button', { name: 'Hero twoColor key at frame 0', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Hero twoColor key at frame 20', exact: true })).toBeVisible();

    // Midpoint frame 10 renders purple (128, 0, 128)
    await frameInput.fill('10');
    await frameInput.press('Enter');
    await expect.poll(() => countPixels(stage, isPurple)).toBeGreaterThan(200);
    await page.screenshot({ path: test.info().outputPath('two-color-purple.png') });

    // Save and wait for persisted project to contain setup darkColor and twoColor timeline
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => {
      const saved = parseProject(readFileSync(file, 'utf8')).doc;
      const two = saved.animations[0]?.slots[slotId]?.preserved?.twoColor;
      return {
        hasDark: saved.slots.find(s => s.id === slotId)?.darkColor !== null,
        keys: Array.isArray(two) ? two.length : 0,
      };
    }).toEqual({ hasDark: true, keys: 2 });
  } finally { await app.close(); }
});

test('edits twoColor channels and stepped/Bézier curves in Graph, updates viewport, and persists on save', async () => {
  const { file, slotId } = makeBlackSpriteFixture();
  const { app, page } = await launchApp([file]);
  try {
    await page.setViewportSize({ width: 1024, height: 600 });
    await page.getByRole('button', { name: 'Hero', exact: true }).first().click();
    await page.getByRole('checkbox', { name: 'Tint black', exact: true }).check();
    await page.getByLabel('Slot dark tint', { exact: true }).fill('#ff0000');

    // Animate: key dark red at frame 0 and dark blue at frame 20
    await page.locator('.scene-sidebar .list').getByText('HitFlash', { exact: true }).click();
    await page.getByRole('button', { name: 'Key two-color', exact: true }).click();
    const frameInput = page.getByRole('spinbutton', { name: 'Frame', exact: true });
    await frameInput.fill('20');
    await frameInput.press('Enter');
    await page.getByLabel('Slot dark tint', { exact: true }).fill('#0000ff');

    // Open Graph tab and isolate Hero / twoColor dark r channel
    await page.getByRole('tab', { name: 'Graph', exact: true }).click();
    const darkRChannel = page.locator('.graph-channel-row button', { hasText: 'twoColor dark r' });
    await expect(darkRChannel).toBeVisible();
    await darkRChannel.click();

    const key0 = page.locator('svg[aria-label="Selected bone value curves"] circle[aria-label="Hero / twoColor dark r key at frame 0"]');
    await expect(key0).toBeVisible();
    await key0.click();
    await expect(page.locator('circle[aria-label="Outgoing Bézier handle"]')).toBeVisible();

    // Apply Stepped tangent -> midpoint frame 10 holds frame 0 pure red instead of interpolating to purple
    await page.getByRole('button', { name: 'Stepped tangents', exact: true }).click();
    await frameInput.fill('10');
    await frameInput.press('Enter');
    const stage = page.locator('.viewport');
    await expect.poll(() => countPixels(stage, isRed)).toBeGreaterThan(200);

    // Switch to Flat tangents on key 0 -> nonlinear Bézier (1/3, 0, 2/3, 2/3) shifts midpoint from (128,0,128) to (159,0,96)
    await page.getByRole('button', { name: 'Flat tangents', exact: true }).click();
    await expect(page.locator('[aria-label="Selected segment: bezier"]')).toBeVisible();
    await expect.poll(() => countPixels(stage, isFlatOutMidpoint)).toBeGreaterThan(200);
    await page.screenshot({ path: test.info().outputPath('two-color-graph.png') });

    // Edit darkR value at frame 0 numerically via Graph value input -> dark red turns off at frame 0
    await key0.click();
    const valInput = page.getByRole('spinbutton', { name: 'Graph key value', exact: true });
    await valInput.fill('0');
    await valInput.press('Enter');
    await expect.poll(() => countPixels(stage, isRed)).toBeLessThan(15);

    // Undo restores darkR = 1 and keeps the Bézier curve; save persists it
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => countPixels(stage, isRed)).toBeGreaterThan(200);

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => {
      const saved = parseProject(readFileSync(file, 'utf8')).doc;
      const two = saved.animations[0]?.slots[slotId]?.preserved?.twoColor as Array<Record<string, unknown>> | undefined;
      return typeof two?.[0]?.curve === 'number';
    }).toBe(true);
  } finally { await app.close(); }
});
