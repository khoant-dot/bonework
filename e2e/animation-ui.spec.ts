import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createAnimation, createBone, createDoc, LINEAR, type SkeletonDoc } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp, newConstraint } from './fixtures';

function rig(): { doc: SkeletonDoc; file: string } {
  const doc = createDoc(), arm = createBone('arm', doc.bones[0].id, { x: 20 });
  doc.bones.push(arm);
  const move = createAnimation('move');
  move.bones[arm.id] = {
    rotate: [{ time: 0, angle: 0, curve: LINEAR }, { time: 1, angle: 60, curve: LINEAR }],
    translate: [{ time: 0, x: 0, y: 0, curve: LINEAR }, { time: 1, x: 30, y: 10, curve: LINEAR }],
  };
  doc.animations.push(move, createAnimation('idle'));
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-animation-ui-')), 'rig.bonework');
  writeFileSync(file, serializeProject(createProject(doc)));
  return { doc, file };
}

test('keys are deleted from the Dopesheet, and the cluttered Keys list is gone', async () => {
  const { file } = rig();
  const saved = (): SkeletonDoc => JSON.parse(readFileSync(file, 'utf8')).doc;
  const { app, page } = await launchApp([file]);
  try {
    await page.getByRole('listitem').filter({ hasText: 'move' }).click();
    await page.locator('.bone-list').getByRole('button', { name: 'arm', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Keys (frames)' })).toHaveCount(0);
    await expect(page.locator('.key-row')).toHaveCount(0);

    const key = (channel: string, frame: number) => page.getByRole('button', { name: `arm ${channel} key at frame ${frame}`, exact: true });
    const remove = page.getByRole('button', { name: 'Delete selected key', exact: true });
    await expect(remove).toBeDisabled();

    // Select a key, then delete it with the button; Undo brings it back.
    await key('rotate', 30).click();
    await expect(remove).toBeEnabled();
    await remove.click();
    await expect(key('rotate', 30)).toHaveCount(0);
    await expect(remove).toBeDisabled();
    await expect(key('translate', 30)).toHaveCount(1);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(key('rotate', 30)).toHaveCount(1);

    // Escape unselects; the Delete key removes the selected one.
    await key('rotate', 30).click();
    await page.keyboard.press('Escape');
    await expect(remove).toBeDisabled();
    await key('translate', 30).click();
    await page.keyboard.press('Delete');
    await expect(key('translate', 30)).toHaveCount(0);
    await expect(key('translate', 0)).toHaveCount(1);
    await expect(key('rotate', 30)).toHaveCount(1);

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved().animations[0].bones[saved().bones[1].id].translate?.length).toBe(1);
    expect(saved().animations[0].bones[saved().bones[1].id].rotate).toHaveLength(2);
  } finally { await app.close(); }
});

test('the Animations list has icons and frame counts, and constraints and events can be added while animating', async () => {
  const { file } = rig();
  const { app, page } = await launchApp([file]);
  try {
    const list = page.locator('.scene-sidebar .list').first();
    await expect(list.locator('svg.icon-setup')).toHaveCount(1);
    await expect(list.locator('svg.icon-animation')).toHaveCount(2);
    await expect(list.getByRole('listitem').filter({ hasText: 'move' }).locator('small')).toHaveText('30f');
    await expect(list.getByRole('listitem').filter({ hasText: 'idle' }).locator('small')).toHaveText('0f');
    await expect(page.locator('.scene-sidebar h2.icon-heading svg.icon-animation')).toHaveCount(1);

    await page.getByRole('listitem').filter({ hasText: 'move' }).click();
    await page.locator('.bone-list').getByRole('button', { name: 'arm', exact: true }).click();
    await newConstraint(page, 'IK');
    const badge = (heading: string) => page.locator('h2.icon-heading').filter({ hasText: heading }).locator('.count-badge');
    await expect(badge('IK constraints')).toHaveText('0');
    await expect(page.locator('svg.icon-ik')).toHaveCount(1);
    await expect(page.getByRole('combobox', { name: 'Transform target', exact: true })).toHaveCount(0);

    // IK, a transform constraint and an event are all creatable in Animate mode.
    await page.getByRole('combobox', { name: 'IK target', exact: true }).selectOption({ label: 'root' });
    await page.getByRole('button', { name: '+ IK', exact: true }).click();
    await expect(badge('IK constraints')).toHaveText('1');
    await expect(page.getByRole('button', { name: 'Edit ik constraint ik', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.locator('.ik-panel').screenshot({ path: test.info().outputPath('ik-panel.png') });
    await newConstraint(page, 'Transform');
    await expect(page.locator('.constraint-panel svg.icon-transform')).toHaveCount(1);
    await page.getByRole('combobox', { name: 'Transform target', exact: true }).selectOption({ label: 'root' });
    await page.getByRole('button', { name: '+ Transform', exact: true }).click();
    await expect(badge('Transform constraints')).toHaveText('1');
    await expect(page.locator('.ik-panel')).toHaveCount(0);
    await page.locator('.constraint-panel').screenshot({ path: test.info().outputPath('constraint-panel.png') });
    await page.getByRole('button', { name: 'Events', exact: true }).click();
    await page.getByRole('button', { name: '+ Event', exact: true }).click();
    await expect(badge('Events')).toHaveText('1');
    await expect(page.getByRole('button', { name: 'Edit event event', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.event-panel .list-name')).toHaveText('event');
    await expect(page.getByRole('combobox', { name: 'Event name', exact: true })).toHaveCount(0);
    await page.locator('.event-panel').screenshot({ path: test.info().outputPath('event-panel.png') });
    await page.locator('.scene-sidebar .animation-heading').screenshot({ path: test.info().outputPath('animations-heading.png') });
    await list.screenshot({ path: test.info().outputPath('animations-list.png') });
    await page.screenshot({ path: test.info().outputPath('animation-ui.png') });
  } finally { await app.close(); }
});
