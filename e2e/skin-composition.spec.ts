import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createAnimation, createDoc, createRegion, createSkin, createSlot, type Skin, type Slot } from '../src/core/model';
import { decodePng } from '../src/io/png';
import { createProject, parseProject, serializeProject } from '../src/io/project';
import { solidPng } from '../tests/helpers/images';
import { launchApp, sidebarTab } from './fixtures';

const inks = {
  red: [236, 28, 36], green: [36, 228, 68], blue: [36, 60, 236],
  gold: [244, 196, 44], purple: [220, 36, 228],
} satisfies Record<string, [number, number, number]>;
type Ink = keyof typeof inks;

function makeFixture() {
  const folder = mkdtempSync(join(tmpdir(), 'bonework-preview-mix-'));
  const file = join(folder, 'three-skins.bonework');
  const doc = createDoc(), base = doc.skins[0], jade = createSkin('jade'), azure = createSkin('azure');
  const torso = createSlot('Torso', doc.bones[0].id, { attachmentName: 'body' });
  const badge = createSlot('Badge', doc.bones[0].id, { attachmentName: 'badge' });
  const feet = createSlot('Feet', doc.bones[0].id, { attachmentName: 'feet' });
  const add = (skin: Skin, slot: Slot, ink: Ink, x: number) => skin.entries.push({
    slotId: slot.id, key: slot.attachmentName!, attachment: createRegion(ink, { x, width: 24, height: 24 }),
  });
  add(base, torso, 'red', -34);
  add(base, feet, 'purple', 34);
  add(jade, torso, 'green', -34);
  add(jade, badge, 'gold', 0);
  add(azure, torso, 'blue', -34);
  doc.slots.push(torso, badge, feet);
  doc.skins.push(jade, azure);
  doc.animations.push(createAnimation('still'));
  mkdirSync(join(folder, 'images'));
  for (const [name, rgb] of Object.entries(inks)) {
    writeFileSync(join(folder, 'images', name + '.png'), solidPng(24, 24, [...rgb, 255]));
  }
  const project = createProject(doc);
  writeFileSync(file, serializeProject(project));
  return { folder, file, project, base, jade, azure };
}

// Quantization tolerates a small color-management rounding difference between the viewport and PNG.
function pigments(png: Buffer): string[] {
  const bucket = (r: number, g: number, b: number) => (r >> 3) * 1024 + (g >> 3) * 32 + (b >> 3);
  const names = new Map(Object.entries(inks).map(([name, rgb]) => [bucket(...rgb), name]));
  const counts = new Map<string, number>();
  const { data } = decodePng(png);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 240) continue;
    const name = names.get(bucket(data[i], data[i + 1], data[i + 2]));
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].filter(([, n]) => n >= 24).map(([name]) => name).sort();
}

async function expectArt(page: Page, ...expected: Ink[]) {
  const canvas = page.locator('.viewport canvas').first();
  await expect.poll(async () => pigments(await canvas.screenshot())).toEqual(expected.sort());
}

const skinList = (page: Page) => page.locator('.skin-list');
const active = (page: Page) => page.getByRole('combobox', { name: 'Skin', exact: true });
const select = (page: Page, name: string) => skinList(page).locator('.skin-select').getByText(name, { exact: true }).click();
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const pins = (page: Page) => page.getByLabel('Pinned skins', { exact: true });

test('orders real skin artwork, isolates edits by owner and restores the saved preview', async () => {
  const { file, jade, azure, project } = makeFixture();
  const running = await launchApp([file]);
  try {
    const { page } = running;
    await sidebarTab(page, 'Skins');
    await expectArt(page, 'red', 'purple');
    await button(page, 'Pin skin jade').click();
    await expect(active(page)).toHaveValue('default');
    await expectArt(page, 'green', 'gold', 'purple');

    // A selected unpinned skin takes the shared body, while the pinned skin still supplies the badge.
    await select(page, 'azure');
    await expectArt(page, 'blue', 'gold', 'purple');
    await button(page, 'Pin skin azure').click();
    await pins(page).getByRole('button', { name: 'Raise pinned skin jade' }).click();
    await expect(active(page)).toHaveValue('azure');
    await expectArt(page, 'green', 'gold', 'purple');
    await button(page, 'Undo').click();
    await expectArt(page, 'blue', 'gold', 'purple');
    await button(page, 'Redo').click();
    await expectArt(page, 'green', 'gold', 'purple');

    await sidebarTab(page, 'Slots');
    await page.locator('.draw-order-panel').getByRole('button', { name: 'Torso', exact: true }).click();
    const owner = button(page, 'Edit skin jade');
    await expect(owner).toBeVisible();
    const editableX = page.locator('.region-properties input[aria-label="x"]:enabled');
    await expect(editableX).toHaveCount(0);
    await owner.click();
    await expect(active(page)).toHaveValue('jade');
    await expect(editableX).toHaveCount(1);
    await editableX.fill('-30');
    await editableX.press('Enter');
    await button(page, 'Undo').click();
    await expect(editableX).toHaveValue('-34');

    await sidebarTab(page, 'Skins');
    await pins(page).getByRole('button', { name: 'Lower pinned skin jade' }).click();
    await expectArt(page, 'blue', 'gold', 'purple');
    await button(page, 'Unpin skin jade').click();
    await expectArt(page, 'green', 'gold', 'purple');
    await button(page, 'Undo').click();
    await expectArt(page, 'blue', 'gold', 'purple');
    await button(page, 'Save').click();
    await expect.poll(() => parseProject(readFileSync(file, 'utf8')).editor.skinPreview).toEqual({
      activeSkinId: jade.id, pinnedSkinIds: [azure.id, jade.id],
    });
    expect(parseProject(readFileSync(file, 'utf8')).doc.skins).toEqual(project.doc.skins);
  } finally { await running.app.close(); }

  const reopened = await launchApp([file]);
  try {
    const { page } = reopened;
    await expect(active(page)).toHaveValue('jade');
    await expectArt(page, 'blue', 'gold', 'purple');
    await sidebarTab(page, 'Skins');
    await expect(pins(page).getByRole('button', { name: 'Raise pinned skin azure' })).toBeDisabled();
    await expect(pins(page).getByRole('button', { name: 'Lower pinned skin jade' })).toBeDisabled();
    await button(page, 'Delete skin').click();
    await button(page, 'Confirm delete skin').click();
    await expect(pins(page).getByRole('button', { name: 'Raise pinned skin jade' })).toHaveCount(0);
    await expectArt(page, 'blue', 'purple');
    await button(page, 'Undo').click();
    await expect(active(page)).toHaveValue('jade');
    await expect(pins(page).getByRole('button', { name: 'Lower pinned skin jade' })).toBeDisabled();
    await expectArt(page, 'blue', 'gold', 'purple');
  } finally { await reopened.app.close(); }
});

test('exports current mix and a single skin as distinct PNGs and retains original Spine skin definitions', async () => {
  const { folder, file, project, jade, azure } = makeFixture();
  project.editor.skinPreview = { activeSkinId: azure.id, pinnedSkinIds: [azure.id, jade.id] };
  writeFileSync(file, serializeProject(project));
  const { app, page } = await launchApp([file]);
  const jsonPath = join(folder, 'out', 'rig.json');
  try {
    await app.evaluate(({ ipcMain }, path) => {
      ipcMain.removeHandler('dialog:export');
      ipcMain.handle('dialog:export', () => path);
    }, jsonPath);
    await expectArt(page, 'blue', 'gold', 'purple');
    await page.locator('summary[title="Export"]').click();
    await page.getByRole('button', { name: /Spine JSON \+ atlas/ }).click();
    await button(page, 'Choose location and export').click();
    await expect.poll(() => existsSync(jsonPath)).toBe(true);
    const json = JSON.parse(readFileSync(jsonPath, 'utf8'));
    expect(json.skins.map((skin: Skin) => skin.name)).toEqual(['default', 'jade', 'azure']);
    expect(json.skins.map((skin: { attachments: Record<string, object> }) => Object.keys(skin.attachments))).toEqual([
      ['Torso', 'Feet'], ['Torso', 'Badge'], ['Torso'],
    ]);
    expect(json.skins.map((skin: { attachments: { Torso: { body: { name: string } } } }) => skin.attachments.Torso.body.name))
      .toEqual(['red', 'green', 'blue']);
    expect(json.skins[1].attachments.Badge.badge.name).toBe('gold');
    expect(JSON.stringify(json)).not.toContain('pinnedSkinIds');

    await page.locator('.scene-sidebar .list li').getByText('still', { exact: true }).click();
    for (const source of ['Current skin mix', 'azure']) {
      const name = source === 'azure' ? 'azure' : 'mix';
      await app.evaluate(({ ipcMain }, path) => {
        ipcMain.removeHandler('dialog:frames');
        ipcMain.handle('dialog:frames', () => path);
      }, join(folder, name + '.png'));
      await page.locator('summary[title="Export"]').click();
      await page.getByRole('button', { name: /PNG frames/ }).click();
      const chooser = page.getByRole('combobox', { name: 'Export skin' });
      await chooser.selectOption({ label: source });
      await expect(chooser).toHaveValue(source === 'azure' ? azure.id : '');
      await page.getByLabel('Export width').fill('160');
      await page.getByLabel('Export height').fill('64');
      await page.getByLabel('Export end frame').fill('0');
      await button(page, 'Choose location and export').click();
      const result = join(folder, name + '_0000.png');
      await expect.poll(() => existsSync(result), { timeout: 30000 }).toBe(true);
      expect(pigments(readFileSync(result))).toEqual(source === 'azure' ? ['blue', 'purple'] : ['blue', 'gold', 'purple']);
    }
  } finally { await app.close(); }
});

test('discards obsolete, duplicate and default pin IDs in a reopened project', async () => {
  const { file, project, base, jade } = makeFixture();
  project.editor.skinPreview = { activeSkinId: 'deleted', pinnedSkinIds: ['removed', base.id, jade.id, jade.id] };
  writeFileSync(file, serializeProject(project));
  const { app, page } = await launchApp([file]);
  try {
    await expect(active(page)).toHaveValue('default');
    await expectArt(page, 'green', 'gold', 'purple');
    await sidebarTab(page, 'Skins');
    await expect(pins(page).getByRole('button', { name: /^Raise pinned skin / })).toHaveCount(1);
    await expect(pins(page).getByRole('button', { name: 'Raise pinned skin jade' })).toBeDisabled();
    await button(page, 'Unpin skin jade').click();
    await expectArt(page, 'red', 'purple');
    await button(page, 'Save').click();
    await expect.poll(() => parseProject(readFileSync(file, 'utf8')).editor.skinPreview).toEqual({
      activeSkinId: base.id, pinnedSkinIds: [],
    });
  } finally { await app.close(); }
});
