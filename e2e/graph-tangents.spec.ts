import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createAnimation, createBone, createDoc, LINEAR } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

test('tangent buttons act on every selected key in one undo step, Maya style', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-graph-tangents-')), 'rig.bonework');
  const doc = createDoc(), arm = createBone('arm', doc.bones[0].id);
  doc.bones.push(arm);
  const move = createAnimation('move');
  move.bones[arm.id] = { rotate: [{ time: 0, angle: 0, curve: LINEAR }, { time: 1, angle: 40, curve: LINEAR }, { time: 2, angle: 100, curve: LINEAR }] };
  doc.animations.push(move);
  writeFileSync(file, serializeProject(createProject(doc)));
  const rotate = () => JSON.parse(readFileSync(file, 'utf8')).doc.animations[0].bones[arm.id].rotate;
  const save = async (check: () => unknown, expected: unknown) => {
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(check).toEqual(expected);
  };
  const { app, page } = await launchApp([file]);
  try {
    await page.locator('.bone-list').getByRole('button', { name: 'arm', exact: true }).click();
    await page.getByRole('listitem').filter({ hasText: 'move' }).click();
    await page.getByRole('tab', { name: 'Graph', exact: true }).click();
    const tool = (name: string) => page.getByRole('toolbar', { name: 'Graph tools' }).getByRole('button', { name, exact: true });
    const key = (frame: number) => page.locator(`circle[aria-label="arm / rotation key at frame ${frame}"]`);

    // Nothing selected: the tangent buttons are visibly unavailable and say why.
    await expect(tool('Flat tangents')).toBeDisabled();
    await expect(tool('Flat tangents')).toHaveAttribute('title', /Select keys first/);

    // Flat on the middle key: only the two ends that belong to it change.
    await key(30).click();
    await expect(tool('Flat tangents')).toBeEnabled();
    await tool('Flat tangents').click();
    await save(() => rotate().map((k: any) => k.curve.type), ['bezier', 'bezier', 'linear']);
    expect(rotate()[0].curve.cy2).toBe(1); expect(rotate()[1].curve.cy1).toBe(0);
    expect(rotate()[0].curve.cx2).toBeCloseTo(2 / 3); // incoming handle of key 30 sits at x = 2/3
    expect([rotate()[0].curve.cx1, rotate()[0].curve.cy1]).toEqual([1 / 3, 1 / 3]); // key 0 keeps its own (linear) tangent
    await expect(page.getByRole('img', { name: 'Selected segment: bezier', exact: true })).toBeVisible();

    // Undo is one step; Ctrl+A then Step makes every outgoing segment stepped, and one Undo reverts all of them.
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await key(30).click();
    await page.keyboard.press('Control+a');
    await expect(page.locator('.graph-selection-count')).toHaveText('3 keys selected');
    await tool('Stepped tangents').click();
    await save(() => rotate().map((k: any) => k.curve.type), ['stepped', 'stepped', 'linear']);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await save(() => rotate().map((k: any) => k.curve.type), ['linear', 'linear', 'linear']);

    // Auto on the middle key follows its neighbours: slope 50/s, so 1 - 50/3/40 coming in and 50/3/60 going out.
    await key(30).click();
    await tool('Auto tangents').click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => rotate()[1].curve.type).toBe('bezier');
    expect(rotate()[0].curve.cy2).toBeCloseTo(1 - 50 / 3 / 40, 4);
    expect(rotate()[1].curve.cy1).toBeCloseTo(50 / 3 / 60, 4);

    // Linear brings both segments back to straight lines.
    await tool('Linear tangents').click();
    await save(() => rotate().map((k: any) => k.curve.type), ['linear', 'linear', 'linear']);

    // Move-axis and paste-mode buttons are toggles that show which one is on.
    await tool('Move time only').click();
    await expect(tool('Move time only')).toHaveAttribute('aria-pressed', 'true');
    await expect(tool('Move time and value')).toHaveAttribute('aria-pressed', 'false');
    await tool('Paste inserting time').click();
    await expect(tool('Paste inserting time')).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('toolbar', { name: 'Graph tools' }).screenshot({ path: test.info().outputPath('graph-toolbar.png') });
    await tool('Easing handles').click();
    await page.locator('.graph-easing-inspector').screenshot({ path: test.info().outputPath('graph-easing.png') });
  } finally { await app.close(); }
});
