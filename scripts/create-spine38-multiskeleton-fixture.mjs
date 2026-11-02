// Optional installed-Spine integration fixture. Writes only to a fresh work directory.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { heroDoc, heroImages } from '../tests/helpers/hero.ts';
import { createAnimation, LINEAR } from '../src/core/model.ts';
import { writeSpineJson } from '../src/io/spine-json/write.ts';
import { importSpineProject } from '../src/main/spine-import.ts';

if (!process.env.SPINE_EXE) throw new Error('Set SPINE_EXE to the installed Spine 3.8 command-line executable.');
const base = resolve('work');
await mkdir(base, { recursive: true });
const root = await mkdtemp(join(base, 'spine38-multiple-'));
const input = join(root, 'input');
await mkdir(input);
const project = join(root, 'multiple.spine');
for (const [index, name] of ['alpha', 'beta'].entries()) {
  const images = join(root, `${name}-images`);
  await mkdir(images);
  for (const [key, png] of heroImages()) await writeFile(join(images, `${key}.png`), png);
  const doc = heroDoc();
  const animation = createAnimation(`${name}-move`);
  animation.bones[doc.bones[1].id] = { rotate: [
    { time: 0, angle: index * 20, curve: LINEAR }, { time: 1, angle: 45 + index * 20, curve: LINEAR },
  ] };
  doc.animations.push(animation);
  const json = JSON.parse(writeSpineJson(doc));
  json.skeleton.images = images.replaceAll('\\', '/');
  await writeFile(join(input, `${name}.json`), JSON.stringify(json));
}
const { stdout, stderr } = await promisify(execFile)(process.env.SPINE_EXE,
  ['-i', input, '-o', project, '-r'], { shell: false, windowsHide: true, cwd: root, timeout: 60_000, maxBuffer: 1024 * 1024 });
const exported = await importSpineProject(process.env.SPINE_EXE, project);
if (exported.skeletons.length !== 2) throw new Error(`Expected two exported skeletons, found ${exported.skeletons.length}.`);
const report = { project, importMessages: stdout.split(/\r?\n/).filter(line => /^(Spine (Launcher|3\.)|Project import:|Complete\.)/.test(line)),
  hasStderrWarnings: stderr.trim().length > 0, skeletons: exported.skeletons.map(({ name, boneCount, animationCount, json }) => ({
  name, boneCount, animationCount, images: JSON.parse(json).skeleton.images, animations: Object.keys(JSON.parse(json).animations ?? {}),
})) };
await writeFile(join(root, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
