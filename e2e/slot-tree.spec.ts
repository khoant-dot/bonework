import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { buildDoc } from '../tests/helpers/build';
import { solidPng } from '../tests/helpers/images';
import { heroImages } from '../tests/helpers/hero';
import { addRegionToSlot } from '../src/core/edit-attachments';
import { convertRegionToMesh } from '../src/core/edit-mesh';
import { addPolygonSlot } from '../src/core/polygon-attachment';
import type { SkeletonDoc } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

/** root > body > hand. Slots a (body), b (root), c (hand: image c plus an unweighted mesh c2), and a clipping slot on root. */
function rig(): SkeletonDoc {
  let doc = buildDoc({
    bones: [['root', null], ['body', 'root', { x: 10 }], ['hand', 'body', { x: 8 }]],
    slots: [['a', 'body', { attachmentName: 'a' }], ['b', 'root', { attachmentName: 'b' }], ['c', 'hand', { attachmentName: 'c' }]],
    regions: [['a', 'a', { width: 10, height: 10 }], ['b', 'b', { width: 4, height: 4 }], ['c', 'c', { width: 6, height: 6 }]],
  });
  const slotC = doc.slots[2];
  doc = addRegionToSlot(doc, doc.skins[0].id, slotC.id, 'c2', 6, 6);
  doc = convertRegionToMesh(doc, doc.skins[0].id, slotC.id, 'c2');
  return addPolygonSlot(doc, doc.bones[0].id, 'clipping');
}

test('slots and attachments appear under their bones with a distinct icon per kind, and the eye separates showing from editing', async () => {
  const root = mkdtempSync(join(tmpdir(), 'bonework-slot-tree-'));
  const file = join(root, 'rig.bonework');
  mkdirSync(join(root, 'images'));
  for (const [name, png] of [...heroImages(), ['c', solidPng(6, 6, [0, 255, 0, 255])] as const, ['c2', solidPng(6, 6, [255, 255, 0, 255])] as const])
    writeFileSync(join(root, 'images', `${name}.png`), png);
  writeFileSync(file, serializeProject(createProject(rig())));
  const saved = (): SkeletonDoc => JSON.parse(readFileSync(file, 'utf8')).doc;
  const { app, page } = await launchApp([file]);
  try {
    const tree = page.locator('.bone-list');
    const slotRows = tree.locator('.slot-tree-row');
    const attachmentRows = tree.locator('.attachment-tree-row');

    // Every slot sits under its bone with the slot icon; attachments stay folded until asked for.
    await expect(slotRows).toHaveCount(4);
    await expect(tree.locator('.slot-tree-row svg.icon-slot')).toHaveCount(4);
    await expect(attachmentRows).toHaveCount(0);
    await page.getByRole('button', { name: 'Expand all bones', exact: true }).click();
    await expect(tree.locator('svg.icon-region')).toHaveCount(3);
    await expect(tree.locator('svg.icon-mesh')).toHaveCount(1);
    await expect(tree.locator('svg.icon-clipping')).toHaveCount(1);
    await expect(attachmentRows).toHaveCount(5);
    // The drawn attachment of each slot is marked with a lit eye (setup mode).
    await expect(tree.locator('.attachment-eye.on')).toHaveCount(4);
    // The Draw Order list shows one artwork thumbnail per slot.
    await expect(page.locator('.draw-order-slot .art-thumb')).toHaveCount(4);

    // Picking a slot selects it; picking an attachment that is not drawn edits it without drawing it.
    await tree.getByRole('button', { name: 'Slot c', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Slot setup: c' })).toBeVisible();
    await tree.getByRole('button', { name: 'Mesh c2', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Mesh: c2' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Slot image', exact: true })).toHaveValue('c');
    await expect(page.locator('.picked-hint')).toContainText('c2');
    // The mesh button under the canvas acts on the drawn attachment, so it does not offer c2 yet.
    await expect(page.getByRole('button', { name: 'Edit vertices', exact: true })).toHaveCount(0);

    // The eye draws it: the hint goes away, the image selector follows, canvas editing unlocks.
    await page.getByRole('button', { name: 'Show c2 on c', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Hide c2 on c', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('combobox', { name: 'Slot image', exact: true })).toHaveValue('c2');
    await expect(page.locator('.picked-hint')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edit vertices', exact: true })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Show c on c', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await page.screenshot({ path: test.info().outputPath('slot-tree-expanded.png') });

    // Undo goes back to drawing c; hiding the drawn attachment through its eye leaves the slot empty.
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'Slot image', exact: true })).toHaveValue('c');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await page.getByRole('button', { name: 'Hide c2 on c', exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'Slot image', exact: true })).toHaveValue('');
    await page.getByRole('button', { name: 'Show c2 on c', exact: true }).click();

    // Search reaches slots and attachments, and the slot toggle removes them from the tree.
    const search = page.getByRole('searchbox', { name: 'Find bones' });
    await search.fill('c2');
    await expect(attachmentRows).toHaveCount(1);
    await expect(tree.locator('.attachment-tree-row')).toContainText('c2');
    await search.fill('nothing-like-this');
    await expect(tree.getByText('No matching bones or slots.')).toBeVisible();
    await search.fill('');
    // Spine-style 3-button tree filters (Bone / Slot / Attachment) can be toggled individually or combined!
    const filterBones = page.getByRole('button', { name: 'Filter bones', exact: true });
    const filterSlots = page.getByRole('button', { name: 'Filter slots', exact: true });
    const filterAttachments = page.getByRole('button', { name: 'Filter attachments', exact: true });
    // Bones only: hides slots & attachments
    await filterBones.click();
    await expect(slotRows).toHaveCount(0);
    await expect(attachmentRows).toHaveCount(0);
    await expect(tree.locator('.bone-row')).toHaveCount(3);
    // Combine Bones + Slots: shows bones and slots, hides attachments
    await filterSlots.click();
    await expect(tree.locator('.bone-row')).toHaveCount(3);
    await expect(slotRows).toHaveCount(4);
    await expect(attachmentRows).toHaveCount(0);
    // Slots only: hides bones & attachments
    await filterBones.click();
    await expect(tree.locator('.bone-row')).toHaveCount(0);
    await expect(slotRows).toHaveCount(4);
    await expect(attachmentRows).toHaveCount(0);
    // Attachments only: flat list of all attachments, hides bones & slots
    await filterSlots.click();
    await filterAttachments.click();
    await expect(tree.locator('.bone-row')).toHaveCount(0);
    await expect(slotRows).toHaveCount(0);
    await expect(attachmentRows).toHaveCount(5);
    // Clear all filters -> restores full tree
    await filterAttachments.click();
    await expect(slotRows).toHaveCount(4);
    await page.screenshot({ path: test.info().outputPath('slot-tree.png') });

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved().slots.find(s => s.name === 'c')?.attachmentName).toBe('c2');
  } finally { await app.close(); }
});

test('the Tree eye is a setup-pose control: while animating it only marks what is drawn', async () => {
  const root = mkdtempSync(join(tmpdir(), 'bonework-slot-tree-anim-'));
  const file = join(root, 'rig.bonework'), doc = rig();
  doc.animations.push({ id: 'anim-1', name: 'move', bones: {}, slots: {}, preserved: {} });
  mkdirSync(join(root, 'images'));
  for (const [name, png] of [...heroImages(), ['c', solidPng(6, 6, [0, 255, 0, 255])] as const, ['c2', solidPng(6, 6, [255, 255, 0, 255])] as const])
    writeFileSync(join(root, 'images', `${name}.png`), png);
  writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.getByRole('button', { name: 'Expand all bones', exact: true }).click();
    await expect(page.locator('.attachment-eye:not(.static)')).toHaveCount(5); // Every attachment has an eye in Setup.
    await expect(page.locator('.attachment-eye.on')).toHaveCount(4); // Four of them are the drawn ones.
    await page.getByRole('listitem').filter({ hasText: 'move' }).click();
    await expect(page.locator('.attachment-eye:not(.static)')).toHaveCount(0);
    await expect(page.locator('.attachment-eye.static')).toHaveCount(4);
  } finally { await app.close(); }
});
