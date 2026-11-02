import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { findSpineJsonFiles } from '../tests/helpers/find-skeletons';
import { launchApp } from './fixtures';
import { animationDuration } from '../src/core/animation';
import { readSpineJson } from '../src/io/spine-json/read';

const roots = (process.env.BONEWORK_USER_FIXTURES ?? '').split(';').map(root => root.trim()).filter(Boolean);
const posix = (p: string) => p.split(String.fromCharCode(92)).join('/');
const fixtureFiles = () => {
  for (const root of roots) expect(findSpineJsonFiles([root]).length, `No skeleton JSON found in ${root}`).toBeGreaterThan(0);
  return findSpineJsonFiles(roots);
};

test.describe('studio files', () => {
  test.skip(roots.length === 0, 'set BONEWORK_USER_FIXTURES');
  test.setTimeout(20 * 60 * 1000);

  test('every studio file opens and every animation plays without errors', async () => {
    const files = fixtureFiles();
    const { app, page } = await launchApp();
    const consoleErrors: string[] = [];
    page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', e => consoleErrors.push(e.message));
    try { for (const file of files) {
      const path = posix(file);
      await app.evaluate(({ BrowserWindow }, p) => BrowserWindow.getAllWindows()[0].webContents.send('app:open-file', p), path);
      await expect.poll(() => page.evaluate(() => window.__boneworkDebug.state().path), { message: path }).toBe(path);
      expect((await page.evaluate(() => window.__boneworkDebug.state())).error, path).toBeNull();
      const names: string[] = Object.keys(JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')).animations ?? {});
      for (const name of names) {
        await page.locator('.list li').getByText(name, { exact: true }).click();
        await page.keyboard.press('Enter');
        await page.waitForTimeout(300);
        await page.keyboard.press('Enter');
        expect((await page.evaluate(() => window.__boneworkDebug.state())).animation, `${path} ${name}`).toBe(name);
        expect((await page.evaluate(() => window.__boneworkDebug.state())).error, `${path} ${name}`).toBeNull();
      }
      expect(consoleErrors, path).toEqual([]);
    } } finally { await app.close(); }
  });

  test('representative studio file renders at 1920×1080 and timed playback stays within budget', async () => {
    const candidates = fixtureFiles().map(file => {
      const doc = readSpineJson(readFileSync(file, 'utf8')).doc;
      const longest = doc.animations.slice().sort((a, b) => animationDuration(b) - animationDuration(a))[0];
      return { file, doc, longest, duration: longest ? animationDuration(longest) : 0 };
    }).sort((a, b) => Number(b.duration > 0) - Number(a.duration > 0)
      || b.doc.bones.length - a.doc.bones.length || a.file.localeCompare(b.file));
    const fixture = candidates.find(item => /[\\/]character\.json$/.test(item.file)) ?? candidates[0];
    expect(fixture).toBeDefined();
    const { file, longest, duration } = fixture;
    const { app, page } = await launchApp([file]);
    try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1920, 1080));
    await expect.poll(() => page.evaluate(() => window.__boneworkDebug.state().path)).not.toBeNull();
    if (longest && duration > 0) {
      await page.locator('.list li').getByText(longest.name, { exact: true }).click();
      await page.getByRole('button', { name: 'Play', exact: true }).click();
      await expect.poll(() => page.evaluate(() => window.__boneworkDebug.frameStats().frames)).toBeGreaterThan(60);
      const stats = await page.evaluate(() => window.__boneworkDebug.frameStats());
      console.log(`${file} ${longest.name}: ${JSON.stringify(stats)}`);
      expect(stats.avgMs).toBeLessThan(16);
    } else {
      test.info().annotations.push({ type: 'coverage', description: 'Fixture has no timed animation; static rendering only, no playback performance claim.' });
      await page.locator('summary').filter({ hasText: 'View' }).click();
    await page.getByRole('button', { name: 'Fit to content (F)' }).click();
      await expect.poll(() => page.evaluate(() => window.__boneworkDebug.frameStats().frames)).toBeGreaterThan(0);
    }
    const stats = await page.evaluate(() => window.__boneworkDebug.frameStats());
    expect(Number.isFinite(stats.avgMs)).toBe(true);
    expect((await page.evaluate(() => window.__boneworkDebug.state())).error).toBeNull();
    } finally { await app.close(); }
  });
});
