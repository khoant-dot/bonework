import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createAnimation, createDoc, LINEAR, type SkeletonDoc } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

test('rename, duplicate, and delete animations with validation, undo, and saved keys', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-animation-actions-'));
  const projectPath = join(dir, 'animations.bonework');
  const doc = createDoc();
  const walk = createAnimation('walk');
  walk.bones[doc.bones[0].id] = {
    rotate: [{ time: 0, angle: 15, curve: LINEAR }, { time: 1, angle: 45, curve: LINEAR }],
  };
  walk.preserved.events = [{ time: 0.5, name: 'step', int: 2 }];
  doc.extras.events = { step: { int: 0 } };
  doc.animations = [walk, createAnimation('idle')];
  writeFileSync(projectPath, serializeProject(createProject(doc)));
  const saved = (): SkeletonDoc => JSON.parse(readFileSync(projectPath, 'utf8')).doc;
  const { app, page } = await launchApp([projectPath]);
  try {
    const rows = page.locator('.sidebar .list > li');
    // Rows also carry an icon and a frame count, so rows are found by their name element.
    const rowNamed = (name: string) => rows.filter({ has: page.locator('.list-name').getByText(name, { exact: true }) });
    await rowNamed('walk').click();
    const name = page.getByRole('textbox', { name: 'Animation name', exact: true });
    await expect(name).toHaveValue('walk');
    await name.fill(' idle ');
    await page.getByRole('button', { name: 'Rename animation', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('already exists');
    await expect(rowNamed('walk')).toHaveCount(1);
    await name.fill(' run ');
    await name.press('Enter');
    await expect(name).toHaveValue('run');
    await expect(rowNamed('walk')).toHaveCount(0);
    await page.getByRole('button', { name: 'Duplicate animation', exact: true }).click();
    await expect(name).toHaveValue('run copy');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved().animations.map(animation => animation.name)).toEqual(['run', 'idle', 'run copy']);
    const [source, , copy] = saved().animations;
    expect(copy.id).not.toBe(source.id);
    expect(copy.bones).toEqual(source.bones);
    expect(copy.preserved.events).toEqual(source.preserved.events);

    await page.getByRole('button', { name: 'Delete animation', exact: true }).click();
    const confirmation = page.getByRole('group', { name: 'Confirm animation deletion', exact: true });
    await expect(confirmation).toContainText('run copy');
    await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(confirmation).toHaveCount(0);
    await expect(rowNamed('run copy')).toHaveCount(1);
    await page.getByRole('button', { name: 'Delete animation', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm delete animation', exact: true }).click();
    await expect(rowNamed('run copy')).toHaveCount(0);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved().animations.map(animation => animation.name)).toEqual(['run', 'idle']);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(rowNamed('run copy')).toHaveCount(1);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved().animations.map(animation => animation.name)).toEqual(['run', 'idle', 'run copy']);
    expect(saved().animations[2]).toEqual(copy);
  } finally { await app.close(); }
});
