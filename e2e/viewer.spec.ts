import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp, writeBrokenProject, writeHeroFixture } from './fixtures';

const state = (page: any) => page.evaluate(() => window.__boneworkDebug.state());
const posix = (p: string) => p.split(String.fromCharCode(92)).join('/');

test('opens from argv in a Vietnamese folder, plays, switches animation', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'bonework-')), 'thư mục thử'); mkdirSync(dir, { recursive: true });
  const json = writeHeroFixture(dir);
  const { app, page } = await launchApp([json]);
  await expect(page).toHaveTitle('hero — Bonework');
  expect(await state(page)).toMatchObject({ skin: 'default', animation: null, error: null, warnings: [] });
  await page.getByRole('listitem').filter({ hasText: 'move' }).click();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  const s = await state(page);
  expect(s.animation).toBe('move'); expect(s.playing).toBe(true); expect(s.time).toBeGreaterThan(0.1);
  await app.close();
});

test('a broken file shows an error and the app keeps working', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-'));
  writeFileSync(join(dir, 'v4.json'), JSON.stringify({ skeleton: { spine: '4.1.20' }, bones: [{ name: 'root' }] }));
  const { app, page } = await launchApp([join(dir, 'v4.json')]);
  await expect(page.getByText('Spine 4.1.20 is not supported (3.6–3.8 only).')).toBeVisible();
  const ok = writeHeroFixture(dir);
  await app.evaluate(({ BrowserWindow }, p) => BrowserWindow.getAllWindows()[0].webContents.send('app:open-file', p), posix(ok));
  await expect(page).toHaveTitle('hero — Bonework');
  expect((await state(page)).error).toBeNull();
  await app.close();
});

test('missing images are listed and drawn as placeholders; resize keeps rendering', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-'));
  const json = writeHeroFixture(dir, { withoutImage: 'b' });
  const { app, page } = await launchApp([json]);
  await expect(page.getByText("Missing image 'b'.")).toBeVisible();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 600));
  await page.waitForTimeout(200);
  expect((await page.evaluate(() => window.__boneworkDebug.frameStats())).frames).toBeGreaterThan(0);
  await app.close();
});

test('opening a second file resets playback and skin', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-'));
  const json = writeHeroFixture(dir);
  const { app, page } = await launchApp([json]);
  await page.getByRole('listitem').filter({ hasText: 'move' }).click();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  await app.evaluate(({ BrowserWindow }, p) => BrowserWindow.getAllWindows()[0].webContents.send('app:open-file', p), posix(json));
  await expect.poll(async () => (await state(page)).animation).toBeNull();
  expect(await state(page)).toMatchObject({ playing: false, time: 0, skin: 'default' });
  await app.close();
});

test('an animation that cannot be posed shows an error instead of blanking the app', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-'));
  const { app, page } = await launchApp([writeBrokenProject(dir)]);
  await expect(page).toHaveTitle('hero — Bonework');
  await page.getByRole('listitem').filter({ hasText: 'broken' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open…' })).toBeVisible();
  await page.getByRole('listitem').filter({ hasText: 'Setup pose' }).click();
  await expect(page.getByRole('alert')).toBeHidden();
  const ok = writeHeroFixture(join(dir, 'other'));
  await app.evaluate(({ BrowserWindow }, p) => BrowserWindow.getAllWindows()[0].webContents.send('app:open-file', p), posix(ok));
  await expect.poll(async () => (await state(page)).path).toBe(posix(ok));
  expect((await page.evaluate(() => window.__boneworkDebug.frameStats())).frames).toBeGreaterThan(0);
  await app.close();
});

test('Enter plays even after clicking Loop or focusing Stop, and does not activate them', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-'));
  const { app, page } = await launchApp([writeHeroFixture(dir)]);
  await page.getByRole('listitem').filter({ hasText: 'move' }).click();
  const loop = page.getByRole('checkbox', { name: 'Loop' });
  await loop.click();
  await loop.click();
  const looping = await loop.isChecked();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await state(page)).playing).toBe(true);
  expect(await loop.isChecked()).toBe(looping);
  await page.getByRole('button', { name: 'Stop' }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await state(page)).playing).toBe(false);
  await app.close();
});
