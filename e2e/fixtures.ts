import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { _electron, type ElectronApplication, type Page } from '@playwright/test';
import { createAnimation, LINEAR } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { writeSpineJson } from '../src/io/spine-json/write';
import { heroDoc, heroImages } from '../tests/helpers/hero';

const MAIN = join(import.meta.dirname, '..', 'out', 'main', 'index.js');

/**
 * Starts the built app (run `npm run build` first) and waits for its first window. With BONEWORK_TEST_PROFILE set the
 * app keeps its settings in that folder, so that two test runs can go side by side.
 */
export async function launchApp(args: string[] = []): Promise<{ app: ElectronApplication; page: Page }> {
  const executablePath = process.env.BONEWORK_TEST_EXECUTABLE;
  const profile = process.env.BONEWORK_TEST_PROFILE ? [`--user-data-dir=${process.env.BONEWORK_TEST_PROFILE}`] : [];
  const app = await _electron.launch(executablePath ? { executablePath, args: [...profile, ...args] }
    : { args: [...profile, MAIN, ...args] });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  return { app, page };
}

/**
 * Writes the hero skeleton (tests/helpers/hero.ts) plus an animation 'move' (body rotates 0 → 90° over 1 s)
 * into `dir` as `hero.json` + `images/*.png`. Returns the JSON path.
 */
export function writeHeroFixture(dir: string, opts: { withoutImage?: string } = {}): string {
  const doc = heroDoc();
  const move = createAnimation('move');
  move.bones[doc.bones[1].id] = { rotate: [{ time: 0, angle: 0, curve: LINEAR }, { time: 1, angle: 90, curve: LINEAR }] };
  doc.animations.push(move);
  mkdirSync(join(dir, 'images'), { recursive: true });
  for (const [name, png] of heroImages()) if (name !== opts.withoutImage) writeFileSync(join(dir, 'images', `${name}.png`), png);
  const json = join(dir, 'hero.json');
  writeFileSync(json, writeSpineJson(doc));
  return json;
}

/**
 * Writes the hero skeleton as `hero.bonework` + `images/*.png` with one animation 'broken' whose bone timelines are
 * null, i.e. a project the loader accepts but that cannot be posed. Returns the project path.
 */
export function writeBrokenProject(dir: string): string {
  const doc = heroDoc();
  doc.animations.push({ ...createAnimation('broken'), bones: null as never });
  mkdirSync(join(dir, 'images'), { recursive: true });
  for (const [name, png] of heroImages()) writeFileSync(join(dir, 'images', `${name}.png`), png);
  const path = join(dir, 'hero.bonework');
  writeFileSync(path, serializeProject(createProject(doc)));
  return path;
}

/** Selects a project-tree folder; historical names keep existing fixtures readable. */
export async function sidebarTab(page: Page, name: 'Slots' | 'Skins' | 'Rig'): Promise<void> {
  await page.getByRole('button', { name: name === 'Slots' ? 'Draw Order' : name === 'Rig' ? 'Constraints' : name, exact: true }).click();
}

export async function newConstraint(page: Page, kind: 'IK' | 'Transform' | 'Path'): Promise<void> {
  await sidebarTab(page, 'Rig');
  await page.getByRole('button', { name: `New ${kind} constraint`, exact: true }).click();
}
