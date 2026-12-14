// Capture the same project, selection, frame and window sizes on two built versions.
import { _electron, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const fixture = resolve(process.env.BONEWORK_STUDIO_FIXTURE ?? 'work/spine3875-user-export/nuoc.json');
const stage = process.argv[2], expectedVersion = process.argv[3];
if (!['before', 'after'].includes(stage) || !expectedVersion) throw new Error('Use before|after and a package version.');
const directory = resolve('work/studio-0.28.24');
mkdirSync(directory, { recursive: true });
const hash = () => createHash('sha256').update(readFileSync(fixture)).digest('hex');
const original = hash();
const records = [];
const errors = [];
const executablePath = resolve(process.env.BONEWORK_STUDIO_EXE ?? 'dist/win-unpacked/Bonework.exe');
const app = await _electron.launch({ executablePath, args: [fixture] });
try {
  expect(await app.evaluate(({ app }) => app.getVersion())).toBe(expectedVersion);
  const page = await app.firstWindow();
  page.on('pageerror', error => errors.push(error.message));
  await expect(page).toHaveTitle(/nuoc/);
  await expect(page.getByRole('combobox', { name: 'Skin', exact: true }).locator('option')).toHaveCount(6);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const layers = page.getByRole('region', { name: 'Draw Order folder', exact: true });
  const setMode = async (name) => page.locator('.scene-sidebar .list li').getByText(name, { exact: true }).click();
  for (const [width, height] of [[1366, 768], [1024, 600]]) {
    await setMode('Setup pose');
    await page.setViewportSize({ width, height });
    await page.getByRole('combobox', { name: 'Skin', exact: true }).selectOption({ label: 'Angle_3' });
    await layers.getByRole('button', { name: 'Layer 1', exact: true }).click();
    for (const mode of ['setup', 'animate']) {
      if (mode === 'animate') {
        await setMode('blobbing');
        await page.getByRole('spinbutton', { name: 'Frame', exact: true }).fill('8');
        await page.getByRole('spinbutton', { name: 'Frame', exact: true }).press('Enter');
      }
      await page.locator('summary[title="View"]').click();
      await button('Fit to content (F)').click();
      await page.mouse.move(2, 2);
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      const capture = `${stage}-${mode}-${width}.png`;
      await page.screenshot({ path: join(directory, capture) });
      const layout = await page.evaluate(() => {
        const bounds = (selector) => { const el = document.querySelector(selector); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; };
        const transformInputWidths = [...document.querySelectorAll('.tf-row input')].map(input => Math.round(input.getBoundingClientRect().width));
        return { viewport: [innerWidth, innerHeight], stage: bounds('.stage'), right: bounds('.right-dock'), timeline: bounds('.bottom-dock'), playback: bounds('.playback'), transformInputWidths };
      });
      expect(layout.stage.width).toBeGreaterThan(250);
      expect(layout.right.right).toBeLessThanOrEqual(width + 1);
      if (layout.timeline) { expect(layout.timeline.right).toBeLessThanOrEqual(layout.right.x + 1); expect(layout.playback.bottom).toBeLessThanOrEqual(height + 1); }
      const debug = await page.evaluate(() => window.__boneworkDebug.state());
      expect(debug.error).toBeNull();
      records.push({ capture, mode, layout });
    }
  }
  if (stage === 'after') {
    await setMode('Setup pose');
    const folder = page.getByRole('region', { name: 'Skins folder' });
    await folder.getByRole('button', { name: 'Skins', exact: true }).click();
    await page.locator('.skin-list .skin-select[title="Angle_3"]').click();
    await button('Pin skin Angle_1').click();
    await button('Pin skin Angle_3').click();
    const thumbnails = page.locator('.skin-list img');
    await expect(thumbnails).toHaveCount(6);
    const distinct = await thumbnails.evaluateAll(imgs => new Set(imgs.filter(img => img.complete && img.naturalWidth > 0).map(img => img.src)).size);
    expect(distinct).toBeGreaterThanOrEqual(5);
    for (const [width, height] of [[1366, 768], [1024, 600]]) {
      await page.setViewportSize({ width, height });
      await page.locator('summary[title="View"]').click();
      await button('Fit to content (F)').click();
      const raise = button('Raise pinned skin Angle_1');
      await raise.click({ trial: true });
      await raise.focus();
      await raise.press('Space');
      await expect(raise).toBeDisabled();
      const lower = button('Lower pinned skin Angle_1');
      await lower.click();
      await expect(lower).toBeDisabled();
      await page.mouse.move(2, 2);
      const capture = `${stage}-skins-${width}.png`;
      await page.screenshot({ path: join(directory, capture) });
      records.push({ capture, mode: 'skins', width, height, distinctThumbnails: distinct, keyboardAndPointerReorder: true });
    }
    await button('Unpin skin Angle_1').click();
    await button('Unpin skin Angle_3').click();
  }
  expect(errors).toEqual([]);
  expect(hash()).toBe(original);
  writeFileSync(join(directory, `${stage}-layout.json`), JSON.stringify({ expectedVersion, fixture, sha256: original, records, errors }, null, 2));
  console.log(`${stage} ${expectedVersion}: ${records.length} captures, source unchanged`);
} finally { await app.close(); }
