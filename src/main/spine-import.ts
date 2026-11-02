import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';
import type { ImportedSpineProject, ImportedSpineSkeleton } from '../shared/api';

export interface SpineRunOptions {
  shell: false;
  windowsHide: true;
  timeout: number;
  maxBuffer: number;
  cwd: string;
}
export type SpineRunner = (executable: string, args: string[], options: SpineRunOptions) => Promise<void>;

const runSpine: SpineRunner = (executable, args, options) => new Promise((accept, reject) => {
  execFile(executable, args, options, error => {
    if (error) reject(error);
    else accept();
  });
});

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Export a private JSON copy using the user's installed Spine; never save the source project. */
export async function importSpineProject(
  executable: string, projectPath: string, runner: SpineRunner = runSpine,
): Promise<ImportedSpineProject> {
  if (typeof projectPath !== 'string' || !isAbsolute(projectPath) || extname(projectPath).toLowerCase() !== '.spine') {
    throw new Error('Choose an absolute path to a .spine project.');
  }
  if (typeof executable !== 'string' || !isAbsolute(executable)) throw new Error('Choose the installed Spine command-line executable.');
  if (!(await stat(projectPath)).isFile()) throw new Error('The Spine project is not a file.');
  if (!(await stat(executable)).isFile()) throw new Error('The Spine command-line executable is not a file.');
  const temporary = await mkdtemp(join(tmpdir(), 'bonework-spine-import-'));
  try {
    const output = join(temporary, 'output');
    const settings = join(temporary, 'settings.json');
    await mkdir(output);
    await writeFile(settings, JSON.stringify({
      class: 'json', extension: '.json', format: 'JSON', nonessential: true, prettyPrint: true,
    }), 'utf8');
    try {
      await runner(executable, ['-i', projectPath, '-o', output, '-e', settings], {
        shell: false, windowsHide: true, timeout: 60_000, maxBuffer: 1024 * 1024, cwd: dirname(projectPath),
      });
    } catch (error) {
      const failure = error as { killed?: boolean; code?: unknown; message?: string };
      if (failure.killed) throw new Error('Spine export timed out or exceeded its output limit. Try exporting JSON in Spine first.');
      throw new Error(`Spine could not export this project. Check the selected installation and project version. ${String(failure.message ?? error).slice(0, 500)}`);
    }
    const files = (await readdir(output, { withFileTypes: true })).filter(file => file.isFile() && /\.json$/i.test(file.name))
      .sort((a, b) => a.name.localeCompare(b.name, 'en'));
    if (files.length === 0) throw new Error('Spine did not export a skeleton JSON. Check that the project contains a skeleton.');
    let totalBytes = 0;
    for (const file of files) totalBytes += (await stat(join(output, file.name))).size;
    if (totalBytes > 64 * 1024 * 1024) throw new Error('The exported skeletons exceed the combined 64 MB import limit.');
    const skeletons: ImportedSpineSkeleton[] = [];
    for (const file of files) {
      let data: unknown;
      try { data = JSON.parse((await readFile(join(output, file.name), 'utf8')).replace(/^\uFEFF/, '')); }
      catch { throw new Error(`Spine exported invalid JSON in '${file.name}'. Export the project manually to inspect the problem.`); }
      if (!record(data) || !record(data.skeleton) || !Array.isArray(data.bones) || data.bones.length === 0
        || data.bones.some(bone => !record(bone) || typeof bone.name !== 'string')
        || (data.slots !== undefined && (!Array.isArray(data.slots)
          || data.slots.some(slot => !record(slot) || typeof slot.name !== 'string' || typeof slot.bone !== 'string')))) {
        throw new Error(`Spine exported '${file.name}' without valid skeleton, bones, or slots data.`);
      }
      const images = typeof data.skeleton.images === 'string' && data.skeleton.images.length > 0 ? data.skeleton.images : 'images';
      data.skeleton.images = resolve(dirname(projectPath), images).replace(/\\/g, '/');
      skeletons.push({ name: basename(file.name, extname(file.name)), json: JSON.stringify(data),
        boneCount: data.bones.length, animationCount: record(data.animations) ? Object.keys(data.animations).length : 0 });
    }
    return { skeletons };
  } finally {
    // Only the fresh mkdtemp directory created above is removed, never a user-provided path.
    await rm(temporary, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}
