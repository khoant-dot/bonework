import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createBone, createDoc } from '../src/core/model';
import { createProject, parseProject, serializeProject } from '../src/io/project';
import { writeSpineJson } from '../src/io/spine-json/write';
import { validateForExport } from '../src/io/validate';
import { launchApp } from './fixtures';

test('a particle emitter is added, changed, saved, deleted and brought back in the editor', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-particles-'));
  const file = join(dir, 'rig.bonework');
  const doc = createDoc();
  doc.bones.push(createBone('hand', doc.bones[0].id, { x: 100, y: 50, length: 20 }));
  writeFileSync(file, serializeProject(createProject(doc)));
  const saved = () => JSON.parse(readFileSync(file, 'utf8')).doc;
  const { app, page } = await launchApp([file]);
  try {
    // Particles are keys of an animation: in Setup there is nothing to add them to.
    await page.getByRole('button', { name: 'Particles', exact: true }).click();
    await page.getByRole('button', { name: '+ Particles' }).click();
    await expect(page.getByRole('alert')).toContainText('Open an animation first');
    await expect(page.getByRole('button', { name: /^Edit particles / })).toHaveCount(0);

    await page.getByRole('button', { name: '+ Animation' }).click();
    await page.locator('.bone-list').getByRole('button', { name: 'hand', exact: true }).click();
    await page.getByRole('button', { name: 'Particles', exact: true }).click();
    await page.getByRole('button', { name: '+ Particles' }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edit particles particles', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('spinbutton', { name: 'Particle count' })).toHaveValue('12');
    await expect(page.getByRole('combobox', { name: 'Particle image' })).toHaveValue('particle-spark');
    // The bone that holds the particles starts folded, so the tree stays short.
    await expect(page.locator('.bone-list').getByRole('button', { name: 'particles', exact: true })).toBeVisible();
    await expect(page.locator('.bone-list').getByRole('button', { name: 'particles_01', exact: true })).toHaveCount(0);

    // The keys of particles are made by the emitter: the dopesheet keeps them out of the way until asked.
    await expect(page.locator('.dopesheet-row').filter({ hasText: 'particles_01' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Show particle keys' }).click();
    await expect(page.locator('.dopesheet-row').filter({ hasText: 'particles_01' }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Show particle keys' }).click();
    await expect(page.locator('.dopesheet-row').filter({ hasText: 'particles_01' })).toHaveCount(0);

    // A particle cannot outlive its loop: the panel says so instead of cutting the life without a word.
    await expect(page.getByRole('status', { name: 'Life is cut' })).toHaveCount(0);
    await page.getByRole('spinbutton', { name: 'Longest life' }).fill('5');
    await page.getByRole('spinbutton', { name: 'Longest life' }).press('Tab');
    await expect(page.getByRole('status', { name: 'Life is cut' })).toContainText('29 frame');

    await page.getByRole('combobox', { name: 'Particle preset' }).selectOption('fire');
    await expect(page.getByRole('status', { name: 'Life is cut' })).toHaveCount(0);
    await expect(page.getByRole('spinbutton', { name: 'Particle count' })).toHaveValue('24');
    await expect(page.getByRole('combobox', { name: 'Particle image' })).toHaveValue('particle-dot');
    await page.getByRole('spinbutton', { name: 'Particle count' }).fill('6');
    await page.getByRole('spinbutton', { name: 'Particle count' }).press('Tab');
    await page.getByRole('checkbox', { name: /^Follow bone/ }).uncheck();
    await page.getByLabel('Color at birth').fill('#ff0000');
    await expect(page.getByRole('alert')).toHaveCount(0);

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved().extras.particles?.[0]?.settings.count).toBe(6);
    const project = parseProject(readFileSync(file, 'utf8')).doc, emitter = project.extras.particles![0];
    expect(project.bones.map(bone => bone.name)).toEqual(['root', 'hand', 'particles', ...[1, 2, 3, 4, 5, 6].map(i => `particles_0${i}`)]);
    expect(project.bones.find(bone => bone.id === emitter.holderId)!.parentId).toBe(project.bones[0].id);
    expect(project.slots).toHaveLength(6);
    expect(emitter.settings).toMatchObject({ follow: false, blend: 'additive', colorStart: { r: 1, g: 0, b: 0, a: 1 } });
    expect(emitter.image).toBe('particle-dot');
    expect(existsSync(join(dir, 'images', 'particle-dot.png'))).toBe(true);
    // What a game gets is plain Spine data without a word about particles.
    expect(validateForExport(project, { has: () => true }).errors).toEqual([]);
    expect(writeSpineJson(project)).not.toContain('particles":');

    await page.getByRole('button', { name: 'Delete particles particles' }).click();
    await expect(page.getByRole('button', { name: /^Edit particles / })).toHaveCount(0);
    await expect(page.locator('.bone-list').getByRole('button', { name: 'particles', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Edit particles particles', exact: true })).toBeVisible();
    await expect(page.locator('.bone-list').getByRole('button', { name: 'particles', exact: true })).toBeVisible();

    // A copied animation gets an emitter of its own; a deleted animation takes its emitter along.
    const row = (name: string) => page.getByRole('listitem').filter({ hasText: name });
    await row('animation').first().getByRole('button', { name: /^Duplicate / }).click();
    await expect(page.getByRole('button', { name: 'Edit particles particles2', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved().extras.particles?.length).toBe(2);
    const two = parseProject(readFileSync(file, 'utf8')).doc, [first, second] = two.extras.particles!;
    expect(two.animations.map(animation => animation.id)).toEqual([first.animationId, second.animationId]);
    expect(second.boneIds.some(id => first.boneIds.includes(id))).toBe(false);
    expect(Object.keys(two.animations[1].bones).some(id => first.boneIds.includes(id))).toBe(false);
    expect(validateForExport(two, { has: () => true }).errors).toEqual([]);
    await row(two.animations[1].name).getByRole('button', { name: `Delete ${two.animations[1].name}`, exact: true }).click();
    await page.getByRole('button', { name: 'Confirm delete animation', exact: true }).click();
    await expect(page.getByRole('button', { name: /^Edit particles / })).toHaveCount(1);
    await expect(page.locator('.bone-list').getByRole('button', { name: 'particles2', exact: true })).toHaveCount(0);
  } finally { await app.close(); }
});
