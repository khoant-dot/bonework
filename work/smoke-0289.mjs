import { _electron, expect } from '@playwright/test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { buildDoc } from '../tests/helpers/build.ts';
import { solidPng } from '../tests/helpers/images.ts';
import { addRegionToSlot } from '../src/core/edit-attachments.ts';
import { convertRegionToMesh } from '../src/core/edit-mesh.ts';
import { createAnimation, LINEAR } from '../src/core/model.ts';
import { createProject, serializeProject } from '../src/io/project.ts';

const dir = mkdtempSync(join(tmpdir(), 'bonework-0289-package-')), file = join(dir, 'rig.bonework');
let doc = buildDoc({
  bones: [['root', null], ['arm', 'root', { x: 20 }]],
  slots: [['pic', 'arm', { attachmentName: 'pic' }]],
  regions: [['pic', 'pic', { width: 8, height: 8 }]],
});
doc = addRegionToSlot(doc, doc.skins[0].id, doc.slots[0].id, 'pic2', 8, 8);
doc = convertRegionToMesh(doc, doc.skins[0].id, doc.slots[0].id, 'pic2');
const move = createAnimation('move');
move.bones[doc.bones[1].id] = {
  translate: [{ time: 0, x: 0, y: 0, curve: LINEAR }, { time: 1, x: 30, y: 10, curve: LINEAR }],
  rotate: [{ time: 0, angle: 0, curve: LINEAR }, { time: 1, angle: 60, curve: LINEAR }],
  scale: [{ time: 0, x: 1, y: 1, curve: LINEAR }, { time: 1, x: 1.5, y: 1.2, curve: LINEAR }],
};
doc.animations.push(move);
mkdirSync(join(dir, 'images'));
writeFileSync(join(dir, 'images', 'pic.png'), solidPng(8, 8, [0, 255, 0, 255]));
writeFileSync(join(dir, 'images', 'pic2.png'), solidPng(8, 8, [255, 255, 0, 255]));
writeFileSync(file, serializeProject(createProject(doc)));

const app = await _electron.launch({ executablePath: resolve('dist/win-unpacked/Bonework.exe'), args: [file] });
try {
  const page = await app.firstWindow();
  const tree = page.locator('.bone-list');
  const image = page.getByRole('combobox', { name: 'Slot image', exact: true });

  // Tree: slot and attachments under the bone, icons per kind, eye on the drawn one.
  await expect(tree.locator('.slot-tree-row svg.icon-slot')).toHaveCount(1);
  await page.getByRole('button', { name: 'Expand all bones', exact: true }).click();
  await expect(tree.locator('svg.icon-region')).toHaveCount(1);
  await expect(tree.locator('svg.icon-mesh')).toHaveCount(1);
  await expect(tree.locator('.attachment-eye.on')).toHaveCount(1);

  // Picking an attachment that is not drawn edits it without drawing it; the eye draws it; Undo restores.
  await tree.getByRole('button', { name: 'Slot pic', exact: true }).click();
  await tree.getByRole('button', { name: 'Mesh pic2', exact: true }).click();
  await expect(image).toHaveValue('pic');
  await expect(page.locator('.picked-hint')).toContainText('pic2');
  await page.getByRole('button', { name: 'Show pic2 on pic', exact: true }).click();
  await expect(image).toHaveValue('pic2');
  await expect(page.locator('.picked-hint')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(image).toHaveValue('pic');

  // Graph: channels grouped per bone, and a click draws only that curve.
  await page.getByRole('listitem').filter({ hasText: 'move' }).click();
  await page.getByRole('tab', { name: 'Graph', exact: true }).click();
  await tree.getByRole('button', { name: 'arm', exact: true }).click();
  const group = page.locator('.graph-channel-list').getByRole('group', { name: 'arm channels' });
  await expect(group.locator('.graph-channel-row')).toHaveCount(5);
  const curves = page.locator('.graph-canvas-area path.selected-curve, .graph-canvas-area path.other-curve');
  await expect(curves).toHaveCount(5);
  await group.getByRole('button', { name: 'scaleX', exact: true }).click();
  await expect(curves).toHaveCount(1);
  await page.locator('.graph-channel-list').getByRole('button', { name: 'Fold arm', exact: true }).click();
  await expect(group.locator('.graph-channel-row')).toHaveCount(0);
  await expect(curves).toHaveCount(1);
  await page.screenshot({ path: 'work/ui-0289-packaged.png' });
  const version = await app.evaluate(({ app }) => app.getVersion()); expect(version).toBe('0.28.9');
  const report = { version, fixture: file, treeSlotsAndAttachments: true, attachmentIcons: true, eyeDrawsAttachment: true,
    pickedAttachmentNotDrawn: true, undo: true, graphChannelGroups: true, singleCurveOnClick: true, foldKeepsCurve: true };
  writeFileSync('work/smoke-0289-packaged.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} finally { await app.close(); }
