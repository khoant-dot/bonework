import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { decodePng } from '../io/png';
import { readSpineJson } from '../io/spine-json/read';
import type { AttachmentRef, SkeletonDoc } from '../core/model';
import type { SaveNativeSpinePayload } from '../shared/api';
import {
  parseSpine38Buffer, resolveImagesFolder, skeletonToSpine38Json, skinFullName, spine38Bindings, spine38ConstraintSkins,
  spine38NotExported, spineRevision, type Spine38Binding, type Spine38NotExported,
} from './spine-native-38';
import { writeSpine38Buffer, type Spine38SkeletonInput } from './spine-native-38-write';

async function existingFile(file: string): Promise<Buffer | undefined> {
  try {
    const info = await lstat(file);
    if (!info.isFile()) throw new Error('Not a regular file: ' + file);
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

function sameImage(a: Buffer, b: Uint8Array): boolean {
  if (a.equals(b)) return true;
  const left = decodePng(a), right = decodePng(b);
  return left.width === right.width && left.height === right.height &&
    Buffer.from(left.data).equals(Buffer.from(right.data));
}

// Never overwrite a different studio image or follow a directory link out of the images folder.
async function addImages(root: string, images: [string, Uint8Array][]) {
  const plans = images.map(([name, bytes]) => {
    const parts = name.replaceAll('\\', '/').split('/');
    if (parts.some(p => !p || p === '.' || p === '..' || p.includes(':') || /[. ]$/.test(p))) {
      throw new Error('Invalid image path: ' + name);
    }
    return { parts, bytes };
  });
  for (const { parts, bytes } of plans) {
    const leaf = parts.pop()!;
    let dir = root;
    for (const segment of ['', ...parts]) {
      dir = join(dir, segment);
      try { await mkdir(dir, { recursive: !segment }); }
      catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e; }
      if (!(await lstat(dir)).isDirectory()) throw new Error('Invalid images directory: ' + dir);
    }
    const dest = join(dir, leaf + '.png');
    const current = await existingFile(dest);
    if (!current) await writeFile(dest, bytes, { flag: 'wx' });
    else if (!sameImage(current, bytes)) throw new Error('Different image already exists: ' + dest + '. Use Save As in a new folder.');
  }
}

// Compare per-channel key counts by name, since IDs are regenerated on import.
// Unknown timelines must fail safely instead of disappearing on Ctrl+S.
function timelineShape(channels: unknown): unknown {
  if (Array.isArray(channels)) return channels.length || undefined;
  if (!channels || typeof channels !== 'object') return undefined;
  const entries = Object.entries(channels)
    .map(([name, value]) => [name, timelineShape(value)] as const)
    .filter(([, value]) => value !== undefined).sort();
  return entries.length ? entries : undefined;
}

function structure(doc: SkeletonDoc) {
  const boneNames = new Map(doc.bones.map(b => [b.id, b.name]));
  const slotNames = new Map(doc.slots.map(s => [s.id, s.name]));
  return JSON.stringify({
    bones: doc.bones.map(b => b.name).sort(),
    slots: doc.slots.map(s => s.name),
    skins: doc.skins.map(s => [s.name, s.entries.map(e => [slotNames.get(e.slotId), e.key,
      e.attachment.type === 'preserved' ? e.attachment.spineType : e.attachment.type]).sort()]).sort(),
    animations: doc.animations.map(a => {
      const { paths, ffd, ...preserved } = a.preserved;
      return [a.name, timelineShape({
        bones: Object.fromEntries(Object.entries(a.bones).map(([id, keys]) => [boneNames.get(id), keys])),
        slots: Object.fromEntries(Object.entries(a.slots).map(([id, keys]) => [slotNames.get(id), keys])),
        drawOrder: a.drawOrder,
        preserved: { path: paths, deform: ffd, ...preserved },
      })];
    }).sort(),
    constraints: [doc.extras.ik, doc.extras.transform, doc.extras.path].map(a => a?.length ?? 0),
    events: Object.keys(doc.extras.events ?? {}).sort(),
  });
}

/** The skin, slot and key of an attachment by the names they have now; `skin` is null for the default skin. */
function attachmentNames(doc: SkeletonDoc, ref: AttachmentRef): { skin: string | null; slot: string; key: string } | null {
  const skin = doc.skins.find(item => item.id === ref.skinId), slot = doc.slots.find(item => item.id === ref.slotId);
  return skin && slot ? { skin: skin.name === 'default' ? null : skin.name, slot: slot.name, key: ref.key } : null;
}

/** What the document keeps out of exports, by name. Undefined when it does not say. */
function docNotExported(doc: SkeletonDoc): Spine38NotExported | undefined {
  const hidden = doc.extras.notExported;
  if (!hidden) return undefined;
  return {
    attachments: hidden.attachments.flatMap(ref => attachmentNames(doc, ref) ?? []),
    skins: hidden.skins.flatMap(id => doc.skins.find(skin => skin.id === id)?.name ?? []),
    animations: hidden.animations.flatMap(id => doc.animations.find(animation => animation.id === id)?.name ?? []),
  };
}

/** The bones the document's weighted attachments were bound to in their project, by name. Undefined when it does not say. */
function docBindings(doc: SkeletonDoc): Spine38Binding[] | undefined {
  const names = new Map(doc.bones.map(bone => [bone.id, bone.name]));
  const named = (ids: readonly string[]): string[] => ids.flatMap(id => names.get(id) ?? []);
  return doc.extras.bindings?.flatMap(binding => {
    const at = attachmentNames(doc, binding);
    return at ? [{ ...at, bones: named(binding.boneIds), idle: named(binding.idle) }] : [];
  });
}

/** Rebuild the native project, check it with the independent reader, then replace atomically. */
export async function saveNativeSpine38Project(payload: SaveNativeSpinePayload): Promise<string> {
  const { projectPath, source, skeletonName, doc, images } = payload;
  if (!isAbsolute(projectPath) || extname(projectPath).toLowerCase() !== '.spine' || !skeletonName.trim()) {
    throw new Error('Choose an absolute .spine project path and a skeleton name.');
  }
  const base = dirname(projectPath);
  const before = await existingFile(projectPath);
  if (before) parseSpine38Buffer(before); // never replace corrupt or newer projects
  await mkdir(base, { recursive: true });
  const dirs = await readdir(base, { withFileTypes: true });
  const folder = dirs.find(d => d.isDirectory() && d.name.toLowerCase() === 'images')?.name ?? 'images';
  const current: Spine38SkeletonInput = { name: skeletonName, doc, imagesRelPath: './' + folder + '/' };
  let imagesDir = join(base, folder);
  let inputs = [current];
  if (source) {
    if (!isAbsolute(source.path) || !/\.spine$/i.test(source.path)) throw new Error('Invalid source project.');
    const bytes = resolve(source.path) === resolve(projectPath) ? before : await existingFile(source.path);
    if (!bytes || spineRevision(bytes) !== source.revision) {
      throw new Error('The source .spine changed on disk. Reopen it or save a separate .bonework copy.');
    }
    const { skeletons, version, fps } = parseSpine38Buffer(bytes);
    if (skeletons.filter(sk => sk.name === skeletonName).length !== 1) throw new Error('Cannot identify the edited skeleton.');
    // The dev's copy of the project has the images folders it records. Only a copy saved to
    // another folder gets an images folder of its own.
    const inPlace = relative(dirname(source.path), base) === '';
    inputs = await Promise.all(skeletons.map(async sk => {
      const dir = await resolveImagesFolder(source.path, sk.imagesPath);
      const selectedSkin = sk.selectedSkin ? skinFullName(sk.selectedSkin) : null;
      const storedWeights = spine38Bindings(sk, true);
      // The document carries the Export switches and the bound bones by id, so they follow what was renamed in
      // Bonework. One that does not carry them gets them from the file, by name.
      const metadata = (edited: SkeletonDoc) => ({
        audioPath: sk.audioPath, bounds: sk.bounds, selectedSkin, constraintSkins: spine38ConstraintSkins(sk),
        notExported: docNotExported(edited) ?? spine38NotExported(sk),
        bindings: docBindings(edited) ?? storedWeights, storedWeights,
      });
      const recorded = inPlace && sk.imagesPath?.trim() ? sk.imagesPath : undefined;
      if (sk.name === skeletonName) {
        if (!recorded) return { ...current, ...metadata(doc) };
        imagesDir = dir;
        return { ...current, imagesRelPath: recorded, ...metadata(doc) };
      }
      const json = skeletonToSpine38Json(sk, version, fps, dir);
      const sibling = readSpineJson(JSON.stringify(json)).doc;
      const imagesRelPath = recorded ?? (relative(base, dir) || '.').replaceAll('\\', '/') + '/';
      return { name: sk.name, doc: sibling, imagesRelPath, ...metadata(sibling) };
    }));
  }
  const bytes = writeSpine38Buffer(inputs, doc.fps);
  const check = parseSpine38Buffer(bytes);
  if (check.skeletons.length !== inputs.length) throw new Error('Spine skeleton count changed on save.');
  for (const [i, sk] of check.skeletons.entries()) {
    const roundtrip = readSpineJson(JSON.stringify(skeletonToSpine38Json(sk, check.version, check.fps, 'images'))).doc;
    if (sk.name !== inputs[i].name || structure(roundtrip) !== structure(inputs[i].doc)) {
      throw new Error('Saving would change the structure of ' + sk.name + '. Save as .bonework to keep your edits.');
    }
  }
  const temporary = projectPath + '.' + randomUUID() + '.tmp';
  await writeFile(temporary, bytes, { flag: 'wx' });
  try {
    await addImages(imagesDir, images);
    const latest = await existingFile(projectPath);
    if (before ? !latest?.equals(before) : latest) throw new Error('Destination changed while saving. Try Save As.');
    if (before) {
      // Keep the original backup across subsequent Ctrl+S operations.
      try { await writeFile(projectPath + '.bak', before, { flag: 'wx' }); }
      catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e; }
    }
    await rename(temporary, projectPath);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
  return spineRevision(bytes);
}
