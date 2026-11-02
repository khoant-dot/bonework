import { _electron, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { createAnimation, createBone, createDoc, LINEAR } from '../src/core/model.ts';
import { createProject, serializeProject } from '../src/io/project.ts';

const file = join(mkdtempSync(join(tmpdir(), 'bonework-02810-package-')), 'rig.bonework');
const doc = createDoc(), arm = createBone('arm', doc.bones[0].id, { x: 20 });
doc.bones.push(arm);
const move = createAnimation('move');
move.bones[arm.id] = {
  rotate: [{ time: 0, angle: 0, curve: LINEAR }, { time: 1, angle: 40, curve: LINEAR }, { time: 2, angle: 100, curve: LINEAR }],
  translate: [{ time: 0, x: 0, y: 0, curve: LINEAR }, { time: 1, x: 30, y: 10, curve: LINEAR }],
};
doc.animations.push(move);
writeFileSync(file, serializeProject(createProject(doc)));
const saved = () => JSON.parse(readFileSync(file, 'utf8')).doc.animations[0].bones[arm.id];

const app = await _electron.launch({ executablePath: resolve('dist/win-unpacked/Bonework.exe'), args: [file] });
try {
  const page = await app.firstWindow();
  // Animations list icons and frame count.
  await expect(page.locator('.scene-sidebar .list svg.icon-animation')).toHaveCount(1);
  await expect(page.getByRole('listitem').filter({ hasText: 'move' }).locator('small')).toHaveText('60f');
  await page.getByRole('listitem').filter({ hasText: 'move' }).click();
  await page.locator('.bone-list').getByRole('button', { name: 'arm', exact: true }).click();

  // IK is creatable while animating.
  await page.getByRole('combobox', { name: 'IK target', exact: true }).selectOption({ label: 'root' });
  await page.getByRole('button', { name: '+ IK', exact: true }).click();
  await expect(page.locator('h2.icon-heading').filter({ hasText: 'IK constraints' }).locator('.count-badge')).toHaveText('1');

  // Dopesheet key deletion.
  await page.getByRole('button', { name: 'arm translate key at frame 30', exact: true }).click();
  await page.getByRole('button', { name: 'Delete selected key', exact: true }).click();
  await expect(page.getByRole('button', { name: 'arm translate key at frame 30', exact: true })).toHaveCount(0);

  // Graph icon toolbar: Flat on the middle rotation key edits its two ends.
  await page.getByRole('tab', { name: 'Graph', exact: true }).click();
  const tools = page.getByRole('toolbar', { name: 'Graph tools' });
  await expect(tools.locator('svg.graph-icon')).toHaveCount(20);
  await page.locator('circle[aria-label="arm / rotation key at frame 30"]').click();
  await tools.getByRole('button', { name: 'Flat tangents', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => saved().rotate.map(k => k.curve.type)).toEqual(['bezier', 'bezier', 'linear']);
  expect(saved().rotate[0].curve.cy2).toBe(1); expect(saved().rotate[1].curve.cy1).toBe(0);
  expect(saved().translate).toHaveLength(1);
  await page.screenshot({ path: 'work/ui-02810-packaged.png' });
  const version = await app.evaluate(({ app }) => app.getVersion()); expect(version).toBe('0.28.10');
  const report = { version, fixture: file, animationIcons: true, ikWhileAnimating: true, dopesheetKeyDelete: true,
    graphIconToolbar: true, flatTangentOnSelectedKey: true, saved: true };
  writeFileSync('work/smoke-02810-packaged.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} finally { await app.close(); }
