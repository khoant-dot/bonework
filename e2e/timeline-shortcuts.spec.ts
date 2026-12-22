import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createAnimation, createDoc, createSlot, LINEAR } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

/** `move`: root rotate keys at frames 0, 15 and 30, and the slot hidden at frame 10. `second`: keys at 0 and 20. */
async function open() {
  const doc = createDoc(), move = createAnimation('move'), second = createAnimation('second'), boneId = doc.bones[0].id;
  const slot = createSlot('art', boneId); doc.slots.push(slot); doc.fps = 30;
  move.bones[boneId] = { rotate: [0, 15, 30].map(frame => ({ time: frame / 30, angle: frame, curve: LINEAR })) };
  move.slots[slot.id] = { attachment: [{ time: 10 / 30, name: null }] };
  second.bones[boneId] = { rotate: [0, 20].map(frame => ({ time: frame / 30, angle: frame, curve: LINEAR })) };
  doc.animations.push(move, second);
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-shortcuts-')), 'rig.bonework');
  writeFileSync(file, serializeProject(createProject(doc)));
  const launched = await launchApp([file]);
  await launched.page.setViewportSize({ width: 1540, height: 1040 });
  return launched;
}
const animate = async (page: Page, name: string) => {
  await page.locator('.scene-sidebar .list').getByRole('listitem').filter({ hasText: name }).click();
  await expect(page.getByRole('region', { name: 'Dopesheet', exact: true })).toBeVisible();
};
const key = (page: Page, label: string, frame: number) => page.getByRole('button', { name: `${label} key at frame ${frame}`, exact: true });
const state = (page: Page) => page.evaluate(() => window.__boneworkDebug.state());

test('the Left and Right arrows move the playhead to the nearest key on that side', async () => {
  const { app, page } = await open();
  try {
    await animate(page, 'move');
    const frame = page.getByRole('spinbutton', { name: 'Frame' });
    const press = async (name: string, expected: string) => { await page.keyboard.press(name); await expect(frame).toHaveValue(expected); };
    await page.getByRole('region', { name: 'Dopesheet', exact: true }).focus();
    await expect(frame).toHaveValue('0');
    await press('ArrowRight', '10'); await press('ArrowRight', '15'); await press('ArrowRight', '30');
    await press('ArrowRight', '30'); // No key further right: the playhead stays.
    await press('ArrowLeft', '15'); await press('ArrowLeft', '10'); await press('ArrowLeft', '0'); await press('ArrowLeft', '0');

    // A field and a list keep their own arrow keys.
    await frame.fill('12');
    await press('ArrowRight', '12');
    await page.getByRole('combobox', { name: 'Speed', exact: true }).focus();
    await press('ArrowRight', '12');
    // From a frame between two keys.
    await page.getByRole('region', { name: 'Dopesheet', exact: true }).focus();
    await press('ArrowLeft', '10');
    await frame.fill('12');
    await page.getByRole('region', { name: 'Dopesheet', exact: true }).focus();
    await press('ArrowRight', '15');
    expect((await state(page)).error).toBeNull();
  } finally { await app.close(); }
});

test('Alt with an arrow moves the selected keys by one frame', async () => {
  const { app, page } = await open();
  try {
    await animate(page, 'move');
    await key(page, 'root rotate', 15).click();
    await page.keyboard.press('Alt+ArrowRight');
    await expect(key(page, 'root rotate', 16)).toHaveAttribute('aria-pressed', 'true');
    await expect(key(page, 'root rotate', 15)).toHaveCount(0);
    await page.keyboard.press('Alt+ArrowLeft'); await page.keyboard.press('Alt+ArrowLeft');
    await expect(key(page, 'root rotate', 14)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.dopesheet-key')).toHaveCount(4); // Three rotate keys and the attachment key: none lost.
    // One undo for each step.
    await page.keyboard.press('Control+z');
    await expect(key(page, 'root rotate', 15)).toHaveCount(1);
    // With no key selected nothing moves.
    await page.keyboard.press('Escape');
    await page.keyboard.press('Alt+ArrowRight');
    await expect(key(page, 'root rotate', 15)).toHaveCount(1);
    await expect(key(page, 'art attachment', 10)).toHaveCount(1);
    expect((await state(page)).error).toBeNull();
  } finally { await app.close(); }
});

test('Tab switches between Setup and Animate and comes back to the same animation and frame', async () => {
  const { app, page } = await open();
  try {
    await animate(page, 'second');
    const frame = page.getByRole('spinbutton', { name: 'Frame' }), mode = page.locator('.mode-switch');
    await frame.fill('7');
    // In a field Tab still goes to the next field.
    await page.keyboard.press('Tab');
    await expect(mode).toHaveText('Animate');
    await page.getByRole('region', { name: 'Dopesheet', exact: true }).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(mode).toHaveText('Animate');

    await page.locator('.viewport').click({ position: { x: 200, y: 380 } });
    await page.keyboard.press('Tab');
    await expect(mode).toHaveText('Setup');
    expect((await state(page)).animation).toBeNull();
    await page.keyboard.press('Tab');
    await expect(mode).toHaveText('Animate');
    expect((await state(page)).animation).toBe('second');
    await expect(frame).toHaveValue('7');

    // The button does the same.
    await mode.click();
    await expect(mode).toHaveText('Setup');
    await mode.click();
    await expect(mode).toHaveText('Animate');
    expect((await state(page)).animation).toBe('second');
    await expect(frame).toHaveValue('7');
    await expect(mode).toHaveAttribute('title', 'Switch Setup / Animate mode (Tab)');
    expect((await state(page)).error).toBeNull();
  } finally { await app.close(); }
});
