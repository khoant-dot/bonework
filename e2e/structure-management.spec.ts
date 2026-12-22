import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { buildDoc } from '../tests/helpers/build';
import { solidPng } from '../tests/helpers/images';
import { heroImages } from '../tests/helpers/hero';
import { createAnimation, LINEAR, type SkeletonDoc } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

/** root > body > hand. Slots: a (body), b (root), c (hand). 'hand' has an IK constraint and an animation 'move'. */
function rig(): SkeletonDoc {
  const doc = buildDoc({
    bones: [['root', null], ['body', 'root', { x: 10 }], ['hand', 'body', { x: 8 }]],
    slots: [['a', 'body', { attachmentName: 'a' }], ['b', 'root', { attachmentName: 'b' }], ['c', 'hand', { attachmentName: 'c' }]],
    regions: [['a', 'a', { width: 10, height: 10 }], ['b', 'b', { width: 4, height: 4 }], ['c', 'c', { width: 6, height: 6 }]],
  });
  const move = createAnimation('move');
  move.bones[doc.bones[2].id] = { rotate: [{ time: 0, angle: 0, curve: LINEAR }, { time: 1, angle: 45, curve: LINEAR }] };
  move.slots[doc.slots[2].id] = { attachment: [{ time: 0, name: 'c' }] };
  doc.animations.push(move);
  return doc;
}

test('branches and slots can be duplicated, renamed and deleted with dependency checks, undo, and save/reopen', async () => {
  const root = mkdtempSync(join(tmpdir(), 'bonework-structure-'));
  const file = join(root, 'rig.bonework'), doc = rig();
  mkdirSync(join(root, 'images'));
  for (const [name, png] of [...heroImages(), ['c', solidPng(6, 6, [0, 255, 0, 255])] as const])
    writeFileSync(join(root, 'images', `${name}.png`), png);
  writeFileSync(file, serializeProject(createProject(doc)));
  const saved = (): SkeletonDoc => JSON.parse(readFileSync(file, 'utf8')).doc;
  const { app, page } = await launchApp([file]);
  try {
    const bone = (name: string) => page.getByRole('button', { name, exact: true });
    const actions = page.getByRole('group', { name: 'Bone actions' });

    // The root bone can be neither duplicated nor deleted.
    await bone('root').click();
    await expect(page.getByRole('button', { name: 'Duplicate bone', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Delete bone', exact: true })).toBeDisabled();

    // Duplicate the body branch: body copy > hand copy, both selected-aware and undoable.
    await bone('body').click();
    await page.getByRole('button', { name: 'Duplicate bone', exact: true }).click();
    await expect(bone('body copy')).toHaveAttribute('aria-pressed', 'true');
    await expect(bone('hand copy')).toHaveCount(1);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(bone('body copy')).toHaveCount(0);
    await expect(bone('hand copy')).toHaveCount(0);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(bone('body copy')).toHaveCount(1);

    // Deleting the copy asks first; cancel keeps it, confirm removes the branch and selects the parent.
    await bone('body copy').click();
    await page.getByRole('button', { name: 'Delete bone', exact: true }).click();
    const confirm = page.getByRole('dialog', { name: 'Confirm bone deletion' });
    await expect(confirm).toContainText('1 child bone');
    await expect(confirm).toContainText('2 slots');
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(bone('body copy')).toHaveCount(1);
    await page.getByRole('button', { name: 'Delete bone', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm delete bone', exact: true }).click();
    await expect(bone('body copy')).toHaveCount(0);
    await expect(bone('hand copy')).toHaveCount(0);
    await expect(bone('root')).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(bone('body copy')).toHaveCount(1);
    await expect(bone('body copy')).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(bone('body copy')).toHaveCount(0);
    await expect(actions).toBeVisible();

    // Keep one copy and save: the file holds the new branch, its slots in draw order, and copied animation keys.
    await bone('body').click();
    await page.getByRole('button', { name: 'Duplicate bone', exact: true }).click();
    await expect(bone('hand copy')).toHaveCount(1);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved().bones.length).toBe(5);
    const after = saved();
    expect(after.bones.map(b => b.name)).toEqual(['root', 'body', 'hand', 'body copy', 'hand copy']);
    expect(after.slots.map(s => s.name)).toEqual(['a', 'a copy', 'b', 'c', 'c copy']);
    const handCopy = after.bones.find(b => b.name === 'hand copy')!;
    expect(after.animations[0].bones[handCopy.id]?.rotate).toHaveLength(2);
    expect(after.slots.find(s => s.name === 'c copy')!.boneId).toBe(handCopy.id);
  } finally { await app.close(); }
  const reopened = await launchApp([file]);
  try {
    await expect(reopened.page.getByRole('button', { name: 'body copy', exact: true })).toHaveCount(1);
    await expect(reopened.page.getByRole('button', { name: 'hand copy', exact: true })).toHaveCount(1);
  } finally { await reopened.app.close(); }
});

test('slot and attachment rename/delete follow references, are blocked by animation keys, and persist', async () => {
  const root = mkdtempSync(join(tmpdir(), 'bonework-slots-'));
  const file = join(root, 'rig.bonework'), doc = rig();
  mkdirSync(join(root, 'images'));
  for (const [name, png] of [...heroImages(), ['c', solidPng(6, 6, [0, 255, 0, 255])] as const])
    writeFileSync(join(root, 'images', `${name}.png`), png);
  writeFileSync(file, serializeProject(createProject(doc)));
  const saved = (): SkeletonDoc => JSON.parse(readFileSync(file, 'utf8')).doc;
  const { app, page } = await launchApp([file]);
  try {
    const slotButton = (name: string) => page.locator('.draw-order-panel').getByRole('button', { name, exact: true });
    const tree = page.locator('.bone-list'), treePanel = page.getByRole('region', { name: 'Tree panel', exact: true });
    const properties = page.getByRole('region', { name: 'Selected item properties', exact: true });

    // A selected bone has nothing to show there: the properties panel is gone, not an empty "Select a slot" box.
    await tree.getByRole('button', { name: 'hand', exact: true }).click();
    await expect(properties).toHaveCount(0);
    await expect(page.getByText('Select a slot', { exact: true })).toHaveCount(0);
    // The project tree (Draw Order and the other folders) takes the freed space, down to the bottom of the sidebar.
    const gapUnderProjectTree = () => page.evaluate(() => Math.round(
      document.querySelector('.scene-sidebar')!.getBoundingClientRect().bottom - document.querySelector('.project-tree')!.getBoundingClientRect().bottom));
    await expect.poll(gapUnderProjectTree).toBeLessThanOrEqual(1);
    // The polygon buttons of the bone sit in the Tree heading, with the other bone actions.
    await expect(treePanel.getByRole('button', { name: 'Add clipping', exact: true })).toBeVisible();
    await expect(treePanel.getByRole('button', { name: 'Add bounding box', exact: true })).toBeVisible();

    await slotButton('c').click();
    await expect(page.getByRole('heading', { name: 'Slot setup: c' })).toBeVisible();
    await expect.poll(gapUnderProjectTree).toBeGreaterThan(90); // The properties panel is back under the project tree.
    await expect(slotButton('c')).toBeInViewport();
    // The panel has no name rows: names change in the Tree, and the actions of the slot sit in the Tree heading.
    await expect(page.getByRole('textbox', { name: 'Slot name', exact: true })).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Attachment name', exact: true })).toHaveCount(0);
    await expect(properties.getByRole('button', { name: /^(Rename|Duplicate|Delete) (slot|attachment)$/ })).toHaveCount(0);
    const slotActions = treePanel.getByRole('group', { name: 'Slot actions', exact: true });
    await expect(slotActions.getByRole('button', { name: 'Duplicate slot', exact: true })).toBeVisible();
    await expect(slotActions.getByRole('button', { name: 'Delete slot', exact: true })).toBeVisible();
    await expect(treePanel.getByRole('group', { name: 'Bone actions' })).toHaveCount(0);
    await expect(treePanel.getByRole('button', { name: 'Add clipping', exact: true })).toHaveCount(0);

    // Rename the slot, then the attachment (which every skin, the setup image and the animation key follow).
    await page.keyboard.press('F2');
    const slotInput = tree.getByRole('textbox', { name: 'Rename slot c', exact: true });
    await slotInput.fill('palm'); await slotInput.press('Enter');
    await expect(page.getByRole('heading', { name: 'Slot setup: palm' })).toBeVisible();
    await expect(slotButton('palm')).toHaveCount(1);
    await tree.getByRole('button', { name: 'Image c', exact: true }).dblclick();
    const imageInput = tree.getByRole('textbox', { name: 'Rename attachment c', exact: true });
    await imageInput.fill('skin'); await imageInput.press('Enter');
    await expect(page.getByRole('combobox', { name: 'Slot image', exact: true })).toHaveValue('skin');

    // A clashing name is rejected in place.
    await tree.getByRole('button', { name: 'Slot palm', exact: true }).dblclick();
    const clash = tree.getByRole('textbox', { name: 'Rename slot palm', exact: true });
    await clash.fill('a'); await clash.press('Enter');
    await expect(page.locator('.tree-rename-error')).toContainText('A slot named "a" already exists.');
    await clash.press('Escape');

    // With the attachment picked in the Tree, the heading offers to delete it, not the slot. Animation 'move' keys
    // it, so deleting is blocked until that key is gone.
    await tree.getByRole('button', { name: 'Image skin', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Delete slot', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Delete attachment', exact: true }).click();
    const blocked = page.getByRole('dialog', { name: 'Confirm attachment deletion' });
    await expect(blocked).toContainText('Animation "move" keys attachment "skin"');
    await expect(blocked.getByRole('button', { name: 'Confirm delete attachment' })).toBeDisabled();
    await blocked.getByRole('button', { name: 'Cancel' }).click();

    // Deleting the slot is allowed (nothing links to it): its animation keys go with it.
    await tree.getByRole('button', { name: 'Slot palm', exact: true }).click();
    await page.getByRole('button', { name: 'Delete slot', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Confirm slot deletion' })).toContainText('Delete slot “palm” with 1 attachment');
    await page.getByRole('button', { name: 'Confirm delete slot', exact: true }).click();
    await expect(slotButton('palm')).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(slotButton('palm')).toHaveCount(1);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(slotButton('palm')).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath('structure-management.png') });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved().slots.map(s => s.name)).toEqual(['a', 'b']);
    const after = saved();
    expect(after.skins[0].entries.map(e => e.key)).toEqual(['a', 'b']);
    expect(Object.keys(after.animations[0].slots)).toEqual([]);
    expect(Object.keys(after.animations[0].bones)).toHaveLength(1);
  } finally { await app.close(); }
  const reopened = await launchApp([file]);
  try {
    await expect(reopened.page.locator('.draw-order-panel').getByRole('button', { name: 'palm', exact: true })).toHaveCount(0);
    await expect(reopened.page.locator('.draw-order-panel').getByRole('button', { name: 'a', exact: true })).toHaveCount(1);
  } finally { await reopened.app.close(); }
});

test('one slot can be duplicated, undone, redone and saved without copying its bone', async () => {
  const root = mkdtempSync(join(tmpdir(), 'bonework-slot-copy-'));
  const file = join(root, 'rig.bonework'), doc = rig();
  mkdirSync(join(root, 'images'));
  for (const [name, png] of [...heroImages(), ['c', solidPng(6, 6, [0, 255, 0, 255])] as const])
    writeFileSync(join(root, 'images', `${name}.png`), png);
  writeFileSync(file, serializeProject(createProject(doc)));
  const saved = (): SkeletonDoc => JSON.parse(readFileSync(file, 'utf8')).doc;
  const { app, page } = await launchApp([file]);
  try {
    const slotButton = (name: string) => page.locator('.draw-order-panel').getByRole('button', { name, exact: true });
    await slotButton('c').click();
    await page.getByRole('button', { name: 'Duplicate slot', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Slot setup: c copy' })).toBeVisible();
    await expect(slotButton('c copy')).toHaveCount(1);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(slotButton('c copy')).toHaveCount(0);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(slotButton('c copy')).toHaveCount(1);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved().slots.length).toBe(4);
    const after = saved(), copy = after.slots.find(slot => slot.name === 'c copy')!;
    expect(after.bones).toHaveLength(doc.bones.length);
    expect(copy.boneId).toBe(doc.slots[2].boneId);
    expect(after.skins[0].entries.some(entry => entry.slotId === copy.id && entry.key === 'c')).toBe(true);
    expect(after.animations[0].slots[copy.id]?.attachment).toEqual([{ time: 0, name: 'c' }]);
  } finally { await app.close(); }
  const reopened = await launchApp([file]);
  try {
    await expect(reopened.page.locator('.draw-order-panel').getByRole('button', { name: 'c copy', exact: true })).toHaveCount(1);
  } finally { await reopened.app.close(); }
});

test('a bone that a constraint uses cannot be deleted, and the dialog names the constraint', async () => {
  const root = mkdtempSync(join(tmpdir(), 'bonework-blocked-'));
  const file = join(root, 'rig.bonework'), doc = rig();
  doc.extras.ik = [{ name: 'reach', order: 0, bones: ['hand'], target: 'root', mix: 1, bendPositive: true }];
  mkdirSync(join(root, 'images'));
  for (const [name, png] of [...heroImages(), ['c', solidPng(6, 6, [0, 255, 0, 255])] as const])
    writeFileSync(join(root, 'images', `${name}.png`), png);
  writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.getByRole('button', { name: 'body', exact: true }).click();
    await page.getByRole('button', { name: 'Delete bone', exact: true }).click();
    const confirm = page.getByRole('dialog', { name: 'Confirm bone deletion' });
    await expect(confirm).toContainText('IK constraint "reach" uses bone "hand"');
    await expect(confirm.getByRole('button', { name: 'Confirm delete bone' })).toBeDisabled();
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('button', { name: 'hand', exact: true })).toHaveCount(1);
  } finally { await app.close(); }
});

test('bones, slots and image attachments can be renamed inline in Tree (double-click, F2, button) in both Setup and Animate', async () => {
  const root = mkdtempSync(join(tmpdir(), 'bonework-inline-rename-'));
  const file = join(root, 'rig.bonework'), doc = rig();
  mkdirSync(join(root, 'images'));
  for (const [name, png] of [...heroImages(), ['c', solidPng(6, 6, [0, 255, 0, 255])] as const])
    writeFileSync(join(root, 'images', `${name}.png`), png);
  writeFileSync(file, serializeProject(createProject(doc)));
  const saved = (): SkeletonDoc => JSON.parse(readFileSync(file, 'utf8')).doc;
  const { app, page } = await launchApp([file]);
  try {
    const tree = page.locator('.bone-list');
    // 1. Double-click a bone in Setup to rename inline
    await tree.getByRole('button', { name: 'body', exact: true }).dblclick();
    const boneInput = tree.getByRole('textbox', { name: 'Rename bone body', exact: true });
    await expect(boneInput).toBeFocused();
    await boneInput.fill('torso');
    await boneInput.press('Enter');
    await expect(tree.getByRole('button', { name: 'torso', exact: true })).toHaveCount(1);

    // 2. Escape cancels inline rename without mutating
    await tree.getByRole('button', { name: 'torso', exact: true }).dblclick();
    const cancelInput = tree.getByRole('textbox', { name: 'Rename bone torso', exact: true });
    await cancelInput.fill('ignored');
    await cancelInput.press('Escape');
    await expect(tree.getByRole('button', { name: 'torso', exact: true })).toHaveCount(1);

    // 3. Switch to Animate mode: rename bone with F2, slot with Rename button, and image attachment with double-click
    await page.locator('.scene-sidebar .list').getByText('move', { exact: true }).click();
    await tree.getByRole('button', { name: 'hand', exact: true }).click();
    await page.keyboard.press('F2');
    const handInput = tree.getByRole('textbox', { name: 'Rename bone hand', exact: true });
    await expect(handInput).toBeFocused();
    await handInput.fill('wrist');
    await handInput.press('Enter');
    await expect(tree.getByRole('button', { name: 'wrist', exact: true })).toHaveCount(1);

    // Rename slot 'c' via F2 in Animate mode
    await tree.getByRole('button', { name: 'Slot c', exact: true }).click();
    await page.keyboard.press('F2');
    const slotInput = tree.getByRole('textbox', { name: 'Rename slot c', exact: true });
    await expect(slotInput).toBeFocused();
    await slotInput.fill('glove_slot');
    await slotInput.press('Enter');
    await expect(tree.getByRole('button', { name: 'Slot glove_slot', exact: true })).toHaveCount(1);

    // Double-click image attachment 'c' under 'glove_slot' in Animate mode to rename it
    await tree.getByRole('button', { name: 'Image c', exact: true }).dblclick();
    const attInput = tree.getByRole('textbox', { name: 'Rename attachment c', exact: true });
    await expect(attInput).toBeFocused();
    await attInput.fill('glove_img');
    await attInput.press('Enter');
    await expect(tree.getByRole('button', { name: 'Image glove_img', exact: true })).toHaveCount(1);

    // Duplicate name is rejected with an inline alert and keeps original name intact
    await tree.getByRole('button', { name: 'wrist', exact: true }).dblclick();
    const dupInput = tree.getByRole('textbox', { name: 'Rename bone wrist', exact: true });
    await dupInput.fill('torso');
    await dupInput.press('Enter');
    await expect(page.locator('.tree-rename-error')).toContainText("already used");
    await dupInput.press('Escape');

    // Save and verify renamed bone, slot, attachment AND animation key references persisted
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved().bones.map(b => b.name)).toEqual(['root', 'torso', 'wrist']);
    const after = saved();
    expect(after.slots.map(s => s.name)).toEqual(['a', 'b', 'glove_slot']);
    expect(after.skins[0].entries.some(e => e.key === 'glove_img')).toBe(true);
    const gloveSlot = after.slots.find(s => s.name === 'glove_slot')!;
    expect(after.animations[0].slots[gloveSlot.id]?.attachment).toEqual([{ time: 0, name: 'glove_img' }]);
  } finally { await app.close(); }
});
