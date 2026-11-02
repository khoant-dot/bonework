import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createAnimation, createBone, createDoc, LINEAR } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

test('graph channels are grouped per bone, fold, and a click draws only the chosen curve', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-graph-channels-')), 'rig.bonework');
  const doc = createDoc(), confetti = createBone('confetti-1', doc.bones[0].id), arm = createBone('arm', doc.bones[0].id);
  doc.bones.push(confetti, arm);
  const anim = createAnimation('move');
  anim.bones[confetti.id] = {
    translate: [{ time: 0, x: 0, y: 0, curve: LINEAR }, { time: 1, x: 40, y: 25, curve: LINEAR }],
    rotate: [{ time: 0, angle: 0, curve: LINEAR }, { time: 1, angle: 90, curve: LINEAR }],
    scale: [{ time: 0, x: 1, y: 1, curve: LINEAR }, { time: 1, x: 2, y: 1.5, curve: LINEAR }],
  };
  anim.bones[arm.id] = { rotate: [{ time: 0, angle: 10, curve: LINEAR }, { time: 1, angle: 70, curve: LINEAR }] };
  doc.animations.push(anim);
  writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.getByRole('listitem').filter({ hasText: 'move' }).click();
    await page.getByRole('tab', { name: 'Graph', exact: true }).click();
    await page.locator('.bone-list').getByRole('button', { name: 'confetti-1', exact: true }).click();
    await page.locator('.bone-list').getByRole('button', { name: 'arm', exact: true }).click({ modifiers: ['Control'] });

    const key = (label: string) => page.locator(`circle[aria-label="${label} key at frame 0"]`);
    const list = page.getByRole('region', { name: 'Graph channels' }).or(page.locator('.graph-channel-list'));
    const group = (name: string) => list.getByRole('group', { name: `${name} channels` });
    const channel = (name: string, label: string) => group(name).getByRole('button', { name: label, exact: true });
    const curves = page.locator('.graph-canvas-area path.selected-curve, .graph-canvas-area path.other-curve');

    // One group per bone, every keyed channel listed, and by default every curve is drawn.
    await expect(group('confetti-1')).toBeVisible();
    await expect(group('arm')).toBeVisible();
    await expect(group('confetti-1').locator('.graph-channel-row')).toHaveCount(5);
    await expect(group('arm').locator('.graph-channel-row')).toHaveCount(1);
    await expect(curves).toHaveCount(6);

    // Clicking a channel draws only that curve: no other curve is left behind, highlighted or not.
    await channel('confetti-1', 'scaleX').click();
    await expect(curves).toHaveCount(1);
    await expect(page.locator('.graph-canvas-area path.selected-curve')).toHaveCount(1);
    await expect(key('confetti-1 / scaleX')).toHaveCount(1);
    await expect(key('confetti-1 / x')).toHaveCount(0);
    await expect(key('arm / rotation')).toHaveCount(0);
    await expect(channel('confetti-1', 'scaleX')).toHaveAttribute('aria-pressed', 'true');

    // Ctrl-click adds a second curve; the clicked channel becomes the active one.
    await channel('confetti-1', 'y').click({ modifiers: ['Control'] });
    await expect(curves).toHaveCount(2);
    await expect(key('confetti-1 / y')).toHaveCount(1);
    await expect(key('confetti-1 / scaleX')).toHaveCount(1);
    await expect(channel('confetti-1', 'y')).toHaveAttribute('aria-pressed', 'true');
    // Ctrl-clicking a drawn channel hides it again.
    await channel('confetti-1', 'scaleX').click({ modifiers: ['Control'] });
    await expect(key('confetti-1 / scaleX')).toHaveCount(0);
    await expect(curves).toHaveCount(1);

    // Folding a group hides its rows, not its curves.
    await list.getByRole('button', { name: 'Fold confetti-1', exact: true }).click();
    await expect(group('confetti-1').locator('.graph-channel-row')).toHaveCount(0);
    await expect(key('confetti-1 / y')).toHaveCount(1);
    await list.getByRole('button', { name: 'Unfold confetti-1', exact: true }).click();
    await expect(group('confetti-1').locator('.graph-channel-row')).toHaveCount(5);

    // Clicking a group draws all of its curves and none of the other bone's.
    await group('confetti-1').locator('.graph-channel-group-name').click();
    await expect(curves).toHaveCount(5);
    await expect(key('arm / rotation')).toHaveCount(0);
    await expect(key('confetti-1 / rotation')).toHaveCount(1);

    // The group checkbox reflects and sets visibility for the whole group.
    const groupBox = list.getByRole('checkbox', { name: 'Show confetti-1 curves', exact: true });
    await expect(groupBox).toBeChecked();
    await groupBox.uncheck();
    await expect(curves).toHaveCount(0);
    await groupBox.check();
    await expect(curves).toHaveCount(5);

    // "All" brings every curve back, and fold-all/unfold-all work on every group at once.
    await list.getByRole('button', { name: 'Show all curves', exact: true }).click();
    await expect(curves).toHaveCount(6);
    await list.getByRole('button', { name: 'Fold all channel groups', exact: true }).click();
    await expect(list.locator('.graph-channel-row')).toHaveCount(0);
    await expect(curves).toHaveCount(6);
    await list.getByRole('button', { name: 'Unfold all channel groups', exact: true }).click();
    await expect(list.locator('.graph-channel-row')).toHaveCount(6);

    // The existing per-curve checkbox still works.
    await page.getByRole('checkbox', { name: 'Show confetti-1 / y curve', exact: true }).uncheck();
    await expect(key('confetti-1 / y')).toHaveCount(0);
    await expect(curves).toHaveCount(5);
    await channel('confetti-1', 'rotation').click();
    await page.screenshot({ path: test.info().outputPath('graph-channels.png') });
  } finally { await app.close(); }
});
