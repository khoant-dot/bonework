import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createBone, createDoc, type SkeletonDoc } from '../src/core/model';
import { addImageSlot } from '../src/core/edit-attachments';
import { poseAt } from '../src/core/animation';
import { transformPoint } from '../src/core/pose';
import { createProject, serializeProject } from '../src/io/project';
import { heroImages } from '../tests/helpers/hero';
import { launchApp, sidebarTab, newConstraint } from './fixtures';

/**
 * Walks the right-hand panels on the real app and checks what each one does to the saved skeleton and its pose:
 * IK (mix, bend, target move, keys), transform and path constraints, events, draw order, animations, clipping.
 */
test('right panel tour: constraints, events, draw order, animations and polygons work end to end', async () => {
  const root = mkdtempSync(join(tmpdir(), 'bonework-right-panel-'));
  const file = join(root, 'tour.bonework');
  let doc = createDoc();
  const upper = createBone('upper', doc.bones[0].id, { length: 50 });
  const lower = createBone('lower', upper.id, { x: 50, length: 50 });
  const target = createBone('target', doc.bones[0].id, { x: 60, y: 60 });
  const follower = createBone('follower', doc.bones[0].id, { x: -50 });
  const driver = createBone('driver', doc.bones[0].id, { x: -80, y: 40, rotation: 30 });
  const rider = createBone('rider', doc.bones[0].id, { x: 0, y: -60 });
  doc.bones.push(upper, lower, target, follower, driver, rider);
  doc = addImageSlot(addImageSlot(doc, upper.id, 'a', 10, 10), lower.id, 'b', 4, 4);
  mkdirSync(join(root, 'images'));
  for (const [name, png] of heroImages()) writeFileSync(join(root, 'images', `${name}.png`), png);
  writeFileSync(file, serializeProject(createProject(doc)));

  const saved = (): SkeletonDoc => JSON.parse(readFileSync(file, 'utf8')).doc;
  const index = (d: SkeletonDoc, name: string) => d.bones.findIndex(b => b.name === name);
  const tip = (d: SkeletonDoc, anim = null as SkeletonDoc['animations'][number] | null, time = 0) => {
    const pose = poseAt(d, anim, time);
    return transformPoint(pose.world[index(d, 'lower')], 50, 0);
  };
  const { app, page } = await launchApp([file]);
  const shots: string[] = [];
  const shot = async (name: string) => { const path = test.info().outputPath(`${name}.png`); shots.push(path);
    await page.locator('.scene-sidebar').screenshot({ path }); };
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const bone = (name: string) => page.locator('.bone-list').getByRole('button', { name, exact: true }).click();
  const save = () => button('Save').click();
  const scrollTo = (selector: string) => page.locator(selector).scrollIntoViewIfNeeded();
  try {
    // ---- IK: a two-bone chain reaches the target.
    await bone('upper');
    await newConstraint(page, 'IK');
    await scrollTo('.ik-panel');
    await page.getByRole('combobox', { name: 'IK second bone', exact: true }).selectOption({ label: 'lower' });
    await page.getByRole('combobox', { name: 'IK target', exact: true }).selectOption({ label: 'target' });
    await button('+ IK').click();
    await expect(page.locator('.ik-constraint')).toHaveCount(1);
    await save();
    await expect.poll(() => saved().extras.ik?.length ?? 0).toBe(1);
    const [tx, ty] = tip(saved());
    expect(Math.hypot(tx - 60, ty - 60)).toBeLessThan(0.5);
    const ikName = (saved().extras.ik as { name: string }[])[0].name;
    await shot('ik');

    // Mix 0 lets the chain go back to its setup line.
    const mix = page.getByRole('spinbutton', { name: `${ikName} mix`, exact: true });
    await mix.fill('0'); await mix.press('Enter');
    await save();
    await expect.poll(() => tip(saved())[0]).toBeCloseTo(100, 3);
    await mix.fill('1'); await mix.press('Enter');

    // Bend direction flips the elbow to the other side; the tip stays on the target.
    const elbow = (d: SkeletonDoc) => poseAt(d, null, 0).world[index(d, 'lower')];
    await save();
    await expect.poll(() => Math.hypot(tip(saved())[0] - 60, tip(saved())[1] - 60)).toBeLessThan(0.5);
    const before = elbow(saved());
    await page.getByRole('checkbox', { name: `${ikName} bend positive`, exact: true }).click();
    await save();
    await expect.poll(() => Math.sign(elbow(saved()).worldY - 30 - (elbow(saved()).worldX - 30)))
      .not.toBe(Math.sign(before.worldY - 30 - (before.worldX - 30)));
    expect(Math.hypot(tip(saved())[0] - 60, tip(saved())[1] - 60)).toBeLessThan(0.5);

    // Moving the target in the Transform panel drags the chain with it.
    await bone('target');
    const targetX = page.locator('.transform-properties').getByRole('spinbutton', { name: 'x', exact: true });
    await targetX.fill('20'); await targetX.press('Enter');
    await save();
    await expect.poll(() => Math.hypot(tip(saved())[0] - 20, tip(saved())[1] - 60)).toBeLessThan(0.5);

    // ---- Transform constraint: the follower copies the driver's world position and rotation.
    await bone('follower');
    await newConstraint(page, 'Transform');
    await scrollTo('.constraint-panel');
    await page.getByRole('combobox', { name: 'Transform target', exact: true }).selectOption({ label: 'driver' });
    await button('+ Transform').click();
    await save();
    await expect.poll(() => (saved().extras.transform as unknown[] | undefined)?.length ?? 0).toBe(1);
    {
      const d = saved(), pose = poseAt(d, null, 0), f = pose.world[index(d, 'follower')], g = pose.world[index(d, 'driver')];
      expect(f.worldX).toBeCloseTo(g.worldX, 3); expect(f.worldY).toBeCloseTo(g.worldY, 3);
      expect(Math.atan2(f.c, f.a)).toBeCloseTo(Math.atan2(g.c, g.a), 3);
    }
    await shot('transform');

    // ---- Path constraint: a new path runs through the rider, which then moves along it.
    await bone('rider');
    await newConstraint(page, 'Path');
    await button('+ Path slot').click();
    await sidebarTab(page, 'Rig');
    await page.getByRole('combobox', { name: 'Path target', exact: true }).selectOption({ index: 1 });
    await button('+ Path constraint').click();
    await save();
    await expect.poll(() => (saved().extras.path as unknown[] | undefined)?.length ?? 0).toBe(1);
    {
      const rider = () => { const d = saved(); return poseAt(d, null, 0, d.skins[0]).world[index(d, 'rider')]; };
      expect(Math.hypot(rider().worldX, rider().worldY + 60)).toBeLessThan(0.5);
      const position = page.getByRole('spinbutton', { name: 'position', exact: true });
      await position.fill('0.5'); await position.press('Enter');
      await save();
      await expect.poll(() => rider().worldX).toBeCloseTo(30, 0);
      expect(rider().worldY).toBeCloseTo(-60, 3);
    }
    await shot('path');

    // ---- Clipping and bounding box on a bone.
    await bone('upper');
    await sidebarTab(page, 'Slots');
    await button('Add clipping').click();
    await bone('upper'); // The new clipping slot is selected; polygons are created from a selected bone.
    await button('Add bounding box').click();
    await save();
    await expect.poll(() => saved().skins[0].entries.filter(e => e.attachment.type === 'preserved').length).toBe(3); // + the path

    // ---- Event, draw order, animations.
    await button('Events').click();
    await button('+ Event').click();
    await save();
    await expect.poll(() => Object.keys((saved().extras.events ?? {}) as object).length).toBe(1);
    const order = () => saved().slots.map(s => s.name);
    expect(order().indexOf('a')).toBeLessThan(order().indexOf('b'));
    await sidebarTab(page, 'Slots');
    await page.locator('.draw-order-panel').getByRole('button', { name: 'Move a toward front', exact: true }).click();
    await save();
    await expect.poll(() => order().indexOf('a') - order().indexOf('b')).toBe(1); // a moved one step toward the front, past b

    await button('+ Animation').click();
    await page.getByRole('spinbutton', { name: 'Frame', exact: true }).fill('10');
    await button('Events').click();
    await button('Edit event event').click();
    await button('Key event').click();
    await sidebarTab(page, 'Slots');
    await button('Key draw order').click();
    await bone('upper');
    await sidebarTab(page, 'Rig');
    await button(`Edit ik constraint ${ikName}`).click();
    await scrollTo('.ik-panel');
    await page.getByRole('spinbutton', { name: `${ikName} mix`, exact: true }).fill('0.5');
    await page.getByRole('spinbutton', { name: `${ikName} mix`, exact: true }).press('Enter');
    await expect(button(`Delete ${ikName} IK key at frame 10`)).toBeVisible();
    await save();
    await expect.poll(() => saved().animations.length).toBe(1);
    {
      const d = saved(), anim = d.animations[0], ik = (anim.preserved.ik as Record<string, { time: number; mix: number }[]>)[ikName];
      expect(ik.map(k => [Math.round(k.time * 30), k.mix])).toEqual([[10, 0.5]]);
      expect(anim.drawOrder).toHaveLength(1);
      expect(JSON.stringify(anim.preserved.events ?? anim)).toContain('event');
      // Half mix leaves the tip between the target and the straight chain.
      const [hx] = tip(d, anim, 10 / 30);
      expect(hx).toBeGreaterThan(20.5); expect(hx).toBeLessThan(100);
    }
    await shot('animate');

    // Rename, duplicate and delete the animation.
    await page.locator('.anim-row.active .list-name').dblclick();
    const name = page.getByRole('textbox', { name: 'Animation name', exact: true });
    await name.fill('walk'); await name.press('Enter');
    await button('Duplicate walk').click();
    await save();
    await expect.poll(() => saved().animations.map(a => a.name)).toEqual(['walk', 'walk copy']);
    await button('Delete walk copy').click();
    await button('Confirm delete animation').click();
    await save();
    await expect.poll(() => saved().animations.map(a => a.name)).toEqual(['walk']);

    expect((await page.evaluate(() => window.__boneworkDebug.state())).error).toBeNull();
  } finally { await app.close(); }
  writeFileSync(join(test.info().outputDir, 'shots.json'), JSON.stringify(shots));
});

