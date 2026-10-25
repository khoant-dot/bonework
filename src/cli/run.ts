/**
 * The `bonework` command line: export, import and check. It only talks to the disk through FileAccess and to the
 * user through CliOutput, so the tests run it on an in-memory disk; `main.ts` plugs in Node.
 */
import { parseArgs } from 'node:util';
import { imageNameOf, type SkeletonDoc } from '../core/model';
import { DEFAULT_EXPORT_SETTINGS, ExportValidationError, decodeImages, exportSkeleton, type ExportSettings } from '../io/export';
import type { FileAccess } from '../io/file-access';
import { loadSpineSkeleton } from '../io/load-spine';
import { basenamePath, joinPath, toPosix } from '../io/path';
import { PROJECT_EXTENSION, createProject, openProject, saveProject } from '../io/project';
import { validateForExport } from '../io/validate';

export interface CliOutput { out(line: string): void; err(line: string): void }

const USAGE = [
  'Usage:',
  '  bonework export <project.bonework|skeleton.json> <outDir> [options]',
  '  bonework import <skeleton.json> <projectDir> [--atlas-straight]',
  '  bonework check <project.bonework|skeleton.json>',
  'Export options: --scale <n> --padding <n> --max-size <n> --pot --no-pma --no-trim --atlas-ext <.atlas.txt|.atlas> --name <name>',
];

/** A wrong command line; `message` says what is wrong when the usage text alone would not. */
class UsageError extends Error {}

const OPTIONS = {
  scale: { type: 'string' },
  padding: { type: 'string' },
  'max-size': { type: 'string' },
  pot: { type: 'boolean' },
  'no-pma': { type: 'boolean' },
  'no-trim': { type: 'boolean' },
  'atlas-ext': { type: 'string' },
  name: { type: 'string' },
  'atlas-straight': { type: 'boolean' },
} as const;

function parseCommandLine(argv: string[]) {
  try {
    return parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (e) {
    throw new UsageError(e instanceof Error ? e.message : String(e));
  }
}
type Parsed = ReturnType<typeof parseCommandLine>;

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function number(option: string, text: string | undefined): number | undefined {
  if (text === undefined) return undefined;
  const n = Number(text);
  if (text.trim() === '' || !Number.isFinite(n)) throw new UsageError(`--${option} needs a number, got '${text}'.`);
  return n;
}

/** The paths after the command, which must be exactly `count`; only the options in `allowed` may be given. Paths go through toPosix. */
function expectArgs(parsed: Parsed, count: number, allowed: readonly string[]): string[] {
  const paths = parsed.positionals.slice(1).map(toPosix);
  if (paths.length !== count) throw new UsageError('');
  for (const option of Object.keys(parsed.values)) {
    if (!allowed.includes(option)) throw new UsageError(`Option --${option} does not apply to '${parsed.positionals[0]}'.`);
  }
  return paths;
}

type InputKind = 'project' | 'json';

function inputKind(path: string): InputKind {
  const lower = path.toLowerCase();
  if (lower.endsWith(PROJECT_EXTENSION)) return 'project';
  if (lower.endsWith('.json')) return 'json';
  throw new UsageError(`Unsupported input '${path}': expected a ${PROJECT_EXTENSION} or .json file.`);
}

/** The file name without its extension; the extension is matched ignoring letter case (`HERO.JSON` is `HERO`). */
function stemOf(path: string, kind: InputKind): string {
  const base = basenamePath(path);
  const ext = kind === 'project' ? PROJECT_EXTENSION : '.json';
  return base.length > ext.length && base.toLowerCase().endsWith(ext) ? base.slice(0, -ext.length) : base;
}

function printWarnings(warnings: readonly string[], io: CliOutput): void {
  for (const w of warnings) io.err(`warning: ${w}`);
}

/** The loader also reports a missing image; validateForExport says it with the attachment, slot and skin, so that one is dropped. */
function loaderWarnings(warnings: readonly string[]): string[] {
  return warnings.filter(w => !w.startsWith('Missing image '));
}

/** `fs` with a record of every file read through it (lower-cased), so that an export can refuse to overwrite what it was made from. */
function trackReads(fs: FileAccess): { fs: FileAccess; reads: Set<string> } {
  const reads = new Set<string>();
  const seen = (path: string): void => { reads.add(joinPath(path).toLowerCase()); };
  return {
    reads,
    fs: {
      readText: path => { seen(path); return fs.readText(path); },
      readBytes: path => { seen(path); return fs.readBytes(path); },
      writeText: (path, text) => fs.writeText(path, text),
      writeBytes: (path, data) => fs.writeBytes(path, data),
      exists: path => fs.exists(path),
      isDirectory: path => fs.isDirectory(path),
      listFiles: dir => fs.listFiles(dir),
      listDir: dir => fs.listDir(dir),
      mkdirp: path => fs.mkdirp(path),
      rename: (from, to) => fs.rename(from, to),
    },
  };
}

async function exportCommand(parsed: Parsed, plainFs: FileAccess, io: CliOutput): Promise<number> {
  const { fs, reads } = trackReads(plainFs);
  const [input, outDir] = expectArgs(parsed, 2, ['scale', 'padding', 'max-size', 'pot', 'no-pma', 'no-trim', 'atlas-ext', 'name']);
  const kind = inputKind(input);
  const v = parsed.values;
  // The name becomes the file stem of the atlas pages, which spine-unity looks up next to the atlas.
  if (v.name !== undefined && (v.name === '' || v.name.includes('/') || v.name.includes('\\'))) {
    throw new UsageError('--name must be a file name without folders.');
  }
  if (v['atlas-ext'] !== undefined && v['atlas-ext'] !== '.atlas.txt' && v['atlas-ext'] !== '.atlas') {
    throw new UsageError("--atlas-ext must be '.atlas.txt' or '.atlas'.");
  }
  const scale = number('scale', v.scale);
  const padding = number('padding', v.padding);
  const maxSize = number('max-size', v['max-size']);

  let base: Omit<ExportSettings, 'name'> = DEFAULT_EXPORT_SETTINGS;
  let doc;
  let loadImage: (name: string) => Promise<Uint8Array | null>;
  if (kind === 'project') {
    const opened = await openProject(fs, input);
    base = opened.project.exportSettings;
    doc = opened.project.doc;
    loadImage = async image => {
      const path = joinPath(opened.imagesDir, `${image}.png`);
      return await fs.exists(path) ? fs.readBytes(path) : null;
    };
  } else {
    const loaded = await loadSpineSkeleton(fs, input, { atlasPremultiplied: true });
    doc = loaded.doc;
    printWarnings(loaderWarnings(loaded.warnings), io);
    loadImage = async image => loaded.images.get(image) ?? null;
  }

  const settings: ExportSettings = {
    ...base,
    ...(scale !== undefined && { scale }),
    ...(padding !== undefined && { padding }),
    ...(maxSize !== undefined && { maxSize }),
    ...(v.pot && { pot: true }),
    ...(v['no-pma'] && { pma: false }),
    ...(v['no-trim'] && { trim: false }),
    ...(v['atlas-ext'] !== undefined && { atlasExtension: v['atlas-ext'] }),
    name: v.name ?? stemOf(input, kind),
  };

  const result = await exportSkeleton(doc, loadImage, settings);
  // Everything has been read by now. An output that is a file we read would destroy the source (and with --scale its original pixels).
  reads.add(joinPath(input).toLowerCase());
  for (const file of result.files) {
    const path = joinPath(outDir, file.path);
    if (reads.has(path.toLowerCase())) throw new Error(`Output '${path}' would overwrite an input file; choose another output folder.`);
  }
  await fs.mkdirp(outDir);
  for (const file of result.files) {
    const path = joinPath(outDir, file.path);
    if (typeof file.data === 'string') await fs.writeText(path, file.data);
    else await fs.writeBytes(path, file.data);
    io.out(`wrote ${path}`);
  }
  printWarnings(result.warnings, io);
  return 0;
}

async function importCommand(parsed: Parsed, fs: FileAccess, io: CliOutput): Promise<number> {
  const [input, projectDir] = expectArgs(parsed, 2, ['atlas-straight']);
  if (inputKind(input) !== 'json') throw new UsageError('import needs a Spine .json file.');
  const loaded = await loadSpineSkeleton(fs, input, { atlasPremultiplied: !parsed.values['atlas-straight'] });
  const path = joinPath(projectDir, `${loaded.name}${PROJECT_EXTENSION}`);
  await saveProject(fs, path, createProject(loaded.doc), loaded.images);
  io.out(`wrote ${path}`);
  printWarnings(loaded.warnings, io);
  return 0;
}

/** The name of every image the skeleton draws, in the order of its skins. */
function usedImages(doc: SkeletonDoc): string[] {
  const names = new Set<string>();
  for (const skin of doc.skins) {
    for (const { key, attachment } of skin.entries) {
      const name = imageNameOf(key, attachment);
      if (name !== null) names.add(name);
    }
  }
  return [...names];
}

async function checkCommand(parsed: Parsed, fs: FileAccess, io: CliOutput): Promise<number> {
  const [input] = expectArgs(parsed, 1, []);
  let result;
  let extra: string[] = [];
  let unreadable: string[];
  if (inputKind(input) === 'project') {
    const { project, imageNames, imagesDir } = await openProject(fs, input);
    const names = new Set(imageNames);
    result = validateForExport(project.doc, { has: name => names.has(name), names: imageNames });
    // An image the skeleton draws must also decode; one that is only lying in the folder is not checked.
    const present = usedImages(project.doc).filter(name => names.has(name));
    const bytes = await Promise.all(present.map(name => fs.readBytes(joinPath(imagesDir, `${name}.png`))));
    unreadable = decodeImages(present.map((name, i): [string, Uint8Array] => [name, bytes[i]])).errors;
  } else {
    const loaded = await loadSpineSkeleton(fs, input, { atlasPremultiplied: true });
    extra = loaderWarnings(loaded.warnings);
    result = validateForExport(loaded.doc, { has: name => loaded.images.has(name) });
    unreadable = decodeImages(loaded.images).errors;
  }
  printWarnings([...extra, ...result.warnings], io);
  const errors = [...result.errors, ...unreadable];
  for (const e of errors) io.err(`error: ${e}`);
  if (errors.length > 0) return 1;
  io.out('OK');
  return 0;
}

/** 0 when it worked, 1 for an error in the files, 2 for a wrong command line. Warnings and errors go to `io.err`, results to `io.out`. */
export async function runCli(argv: string[], fs: FileAccess, io: CliOutput): Promise<number> {
  try {
    const parsed = parseCommandLine(argv);
    switch (parsed.positionals[0]) {
      case 'export': return await exportCommand(parsed, fs, io);
      case 'import': return await importCommand(parsed, fs, io);
      case 'check': return await checkCommand(parsed, fs, io);
      default: throw new UsageError('');
    }
  } catch (e) {
    if (e instanceof UsageError) {
      if (e.message !== '') io.err(`error: ${e.message}`);
      for (const line of USAGE) io.err(line);
      return 2;
    }
    if (e instanceof ExportValidationError) {
      for (const line of e.errors) io.err(`error: ${line}`);
      return 1;
    }
    io.err(`error: ${messageOf(e)}`);
    return 1;
  }
}
