import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { createAnimation, createBone, createDoc, createRegion, createSlot, LINEAR } from '../src/core/model';
import { createProject, parseProject, serializeProject } from '../src/io/project';
import { decodePng } from '../src/io/png';
import { solidPng } from '../tests/helpers/images';
import { launchApp } from './fixtures';

function makeSlideFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-ghost-'));
  const file = join(dir, 'slide.bonework');
  const doc = createDoc();
  const body = createBone('body', doc.bones[0].id, { length: 30 });
  doc.bones.push(body);
  const sprite = createSlot('Sprite', body.id, { attachmentName: 'box' });
  doc.slots.push(sprite);
  doc.skins[0].entries.push({ slotId: sprite.id, key: 'box', attachment: createRegion('white', { width: 24, height: 60 }) });
  const move = createAnimation('Move');
  move.bones[body.id] = {
    translate: [
      { time: 0, x: -54, y: 0, curve: LINEAR },
      { time: 0.5, x: 0, y: 0, curve: LINEAR },
      { time: 1.0, x: 54, y: 0, curve: LINEAR },
    ],
  };
  doc.animations.push(move);
  mkdirSync(join(dir, 'images'));
  writeFileSync(join(dir, 'images', 'white.png'), solidPng(24, 60, [255, 255, 255, 255]));
  writeFileSync(file, serializeProject(createProject(doc)));
  return { file, doc };
}

async function countTintPixels(viewport: Locator, predicate: (r: number, g: number, b: number) => boolean) {
  const img = decodePng(await viewport.screenshot());
  // Ignore top/bottom 44px HUD strips so only the rendered skeleton canvas area is measured.
  const yStart = Math.min(44, Math.floor(img.height / 4));
  const yEnd = Math.max(yStart + 1, img.height - yStart);
  let count = 0;
  for (let y = yStart; y < yEnd; y++) {
    for (let x = 0; x < img.width; x++) {
      const p = (y * img.width + x) * 4;
      if (predicate(img.data[p], img.data[p + 1], img.data[p + 2])) count++;
    }
  }
  return count;
}

const isCoolBlueGhost = (r: number, g: number, b: number) => b - r > 35 && b > 100;
const isWarmOrangeGhost = (r: number, g: number, b: number) => r - b > 35 && r > 100;
const anim = (page: Page, name: string) => page.locator('.scene-sidebar .list').getByText(name, { exact: true }).click();

test('renders blue before and orange after ghosts, stays active after closing panel, and leaves doc intact', async () => {
  const { file, doc } = makeSlideFixture();
  const { app, page } = await launchApp([file]);
  try {
    await anim(page, 'Move');
    // Hide bones so pixel counts strictly reflect WebGL tinted image ghosts
    await page.locator('summary').filter({ hasText: 'View' }).click();
    await page.getByRole('checkbox', { name: 'Bones' }).uncheck();
    await page.locator('summary').filter({ hasText: 'View' }).click();

    const frameInput = page.getByRole('spinbutton', { name: 'Frame', exact: true });
    await frameInput.fill('15');
    await frameInput.press('Enter');

    const stage = page.locator('.viewport');
    const baseBlue = await countTintPixels(stage, isCoolBlueGhost);
    const baseOrange = await countTintPixels(stage, isWarmOrangeGhost);

    const trigger = page.getByRole('button', { name: 'Ghosting', exact: true });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: 'Ghosting', exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('checkbox', { name: 'Enable ghosting' })).toBeChecked();

    await dialog.getByRole('spinbutton', { name: 'Ghost frame step' }).fill('10');
    await expect.poll(async () => (await countTintPixels(stage, isCoolBlueGhost)) - baseBlue).toBeGreaterThan(80);
    await expect.poll(async () => (await countTintPixels(stage, isWarmOrangeGhost)) - baseOrange).toBeGreaterThan(80);

    // Disable "before" ghosts -> blue returns to baseline, warm orange remains
    await dialog.getByRole('spinbutton', { name: 'Ghosts before' }).fill('0');
    await expect.poll(async () => Math.abs((await countTintPixels(stage, isCoolBlueGhost)) - baseBlue)).toBeLessThan(20);
    await expect.poll(async () => (await countTintPixels(stage, isWarmOrangeGhost)) - baseOrange).toBeGreaterThan(80);

    // Close panel via Escape: focus returns to trigger and ghosts stay visible while editing
    await dialog.getByRole('spinbutton', { name: 'Ghosts before' }).press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-pressed', 'true');
    expect((await countTintPixels(stage, isWarmOrangeGhost)) - baseOrange).toBeGreaterThan(80);

    // Switching to Setup pose suppresses ghosts (no orange pixels remain in viewport)
    await anim(page, 'Setup pose');
    await expect.poll(() => countTintPixels(stage, isWarmOrangeGhost)).toBeLessThan(20);

    // Non-destructive: Undo disabled and saved document unchanged
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    expect(parseProject(readFileSync(file, 'utf8')).doc).toEqual(doc);
  } finally { await app.close(); }
});

const defaultDuck = join(process.cwd(), 'work', 'spine3875-user-export', 'nuoc.json');
const studio = process.env.BONEWORK_GHOST_STUDIO_JSON || (existsSync(defaultDuck) ? defaultDuck : '');

test('shows ghosting panel cleanly inside 1024x600 on studio duck blobbing animation', async () => {
  test.skip(!studio, 'Set BONEWORK_GHOST_STUDIO_JSON to the animated source JSON.');
  const dir = mkdtempSync(join(tmpdir(), 'bonework-ghost-duck-'));
  const file = join(dir, 'nuoc.json');
  writeFileSync(file, readFileSync(studio));
  cpSync(join(dirname(studio), 'images'), join(dir, 'images'), { recursive: true });
  const { app, page } = await launchApp([file]);
  try {
    await page.setViewportSize({ width: 1024, height: 600 });
    await anim(page, 'blobbing');
    const frameInput = page.getByRole('spinbutton', { name: 'Frame', exact: true });
    await frameInput.fill('20');
    await frameInput.press('Enter');

    const stage = page.locator('.viewport');
    const beforeShot = await stage.screenshot();

    await page.getByRole('button', { name: 'Ghosting', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Ghosting', exact: true });
    await expect(dialog).toBeVisible();
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(1025);
    expect(box.y + box.height).toBeLessThanOrEqual(601);

    await dialog.getByRole('spinbutton', { name: 'Ghost frame step' }).fill('6');
    await page.waitForTimeout(150);
    const afterShot = await stage.screenshot();
    expect(Buffer.compare(beforeShot, afterShot)).not.toBe(0);
    await page.screenshot({ path: test.info().outputPath('studio-ghosting.png') });

    // Keyframes-only toggles step input disabled
    await dialog.getByRole('checkbox', { name: 'Keyframes only' }).check();
    await expect(dialog.getByRole('spinbutton', { name: 'Ghost frame step' })).toBeDisabled();
  } finally { await app.close(); }
});
