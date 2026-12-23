import { formatColor, sameColor, WHITE } from './color';
import type { Id } from './ids';
import { createSkin, imageNameOf, type Attachment, type SkeletonDoc, type Skin } from './model';

/** One PNG of the folder and the attachment it becomes: `image` is the name the PNG gets in the project. */
export interface SkinFolderMatch { file: string; slotId: Id; key: string; image: string }
export interface SkinFolderPlan { matches: SkinFolderMatch[]; unmatched: string[] }
export interface ImageSize { width: number; height: number }

/** Lower-case path segments of an image name or of a file below the folder, without the `.png` of a file. */
function segments(path: string): string[] {
  return path.replace(/\.png$/i, '').toLowerCase().split('/').filter(Boolean);
}

/** How many segments the two paths share at their end; 0 when the file names differ. */
function sharedEnd(a: readonly string[], b: readonly string[]): number {
  let count = 0;
  while (count < a.length && count < b.length && a[a.length - 1 - count] === b[b.length - 1 - count]) count++;
  return count;
}

/** The attachment a skin's new image is modelled on: its own, else the default skin's, else the first other skin's. */
function templateOf(doc: SkeletonDoc, target: Skin, slotId: Id, key: string): { skin: Skin; attachment: Attachment } | null {
  for (const skin of [target, ...doc.skins.filter(item => item.id !== target.id)]) {
    const attachment = skin.entries.find(entry => entry.slotId === slotId && entry.key === key)?.attachment;
    if (attachment && imageNameOf(key, attachment) !== null) return { skin, attachment };
  }
  return null;
}

/** A skin name as the folder its images are stored in: no character a file name cannot have, no way out of the images folder. */
function imageFolderOf(skinName: string): string {
  return skinName.split('/').map(part => part.trim().replace(/[<>:"|?*\\]/g, '_'))
    .filter(part => part && part !== '.' && part !== '..').join('/') || 'skin';
}

/**
 * Decides which PNGs of a folder replace which images of a skin. `files` are paths below the folder, with '/'.
 * A PNG goes to every attachment whose image, or whose key, has the same file name; when several share a file name
 * the folders before it decide. The PNG is stored as `<skin name>/<path below the folder>`, never under a name that
 * an attachment outside this replacement draws.
 */
export function matchSkinFolder(doc: SkeletonDoc, skinId: Id, files: readonly string[]): SkinFolderPlan {
  const target = doc.skins.find(skin => skin.id === skinId);
  if (!target) throw new Error('Skin no longer exists.');
  const pngs = files.filter(file => /\.png$/i.test(file)).sort();
  const paths = pngs.map(segments);

  // Every attachment key of a slot that draws an image in some skin, in slot order.
  const slotOrder = new Map(doc.slots.map((slot, index) => [slot.id, index]));
  const seen = new Set<string>();
  const placeholders: { slotId: Id; key: string; names: string[][] }[] = [];
  for (const skin of doc.skins) for (const entry of skin.entries) {
    const id = `${entry.slotId}\0${entry.key}`;
    if (seen.has(id) || !slotOrder.has(entry.slotId)) continue;
    const template = templateOf(doc, target, entry.slotId, entry.key);
    if (!template) continue;
    seen.add(id);
    placeholders.push({ slotId: entry.slotId, key: entry.key,
      names: [segments(imageNameOf(entry.key, template.attachment)!), segments(entry.key)] });
  }
  placeholders.sort((a, b) => slotOrder.get(a.slotId)! - slotOrder.get(b.slotId)!);

  const score = (file: number, item: typeof placeholders[number]) => Math.max(...item.names.map(name => sharedEnd(paths[file], name)));
  // The best score each file reaches anywhere: an attachment only takes a file that fits no other attachment better.
  const bestOfFile = paths.map((_, file) => Math.max(0, ...placeholders.map(item => score(file, item))));
  const chosen: { file: number; slotId: Id; key: string }[] = [];
  for (const item of placeholders) {
    let best = -1, bestScore = 0;
    for (let file = 0; file < paths.length; file++) {
      const value = score(file, item);
      if (value === 0 || value < bestOfFile[file]) continue;
      // Between equal fits, the file nearest the top of the folder wins, then the first by name.
      if (value > bestScore || (value === bestScore && paths[file].length < paths[best].length)) { best = file; bestScore = value; }
    }
    if (best >= 0) chosen.push({ file: best, slotId: item.slotId, key: item.key });
  }

  // Names are compared without letter case: on Windows and macOS two such names are one image file.
  const replaced = new Set(chosen.map(item => `${item.slotId}\0${item.key}`));
  const taken = new Set<string>();
  for (const skin of doc.skins) for (const entry of skin.entries) {
    if (skin.id === target.id && replaced.has(`${entry.slotId}\0${entry.key}`)) continue;
    const name = imageNameOf(entry.key, entry.attachment);
    if (name !== null) taken.add(name.toLowerCase());
  }
  const folder = imageFolderOf(target.name), imageOfFile = new Map<number, string>();
  for (const { file } of chosen) {
    if (imageOfFile.has(file)) continue;
    const base = `${folder}/${pngs[file].replace(/\.png$/i, '')}`;
    let name = base, suffix = 2;
    while (taken.has(name.toLowerCase())) name = `${base}_${suffix++}`;
    taken.add(name.toLowerCase());
    imageOfFile.set(file, name);
  }
  return {
    matches: chosen.map(item => ({ file: pngs[item.file], slotId: item.slotId, key: item.key, image: imageOfFile.get(item.file)! })),
    unmatched: pngs.filter((_, file) => !imageOfFile.has(file)),
  };
}

/** The attachment of `target` that draws `image`, modelled on `template` (an attachment of `source`). */
function withImage(doc: SkeletonDoc, target: Skin, source: Skin, key: string, template: Attachment, image: string, size: ImageSize): Attachment {
  const copy: Attachment = JSON.parse(JSON.stringify(template));
  if (copy.type === 'region') {
    const { path: _path, ...rest } = copy;
    return { ...rest, name: image, width: size.width, height: size.height };
  }
  if (copy.type === 'mesh') {
    if (source.id === target.id) {
      const { path: _path, ...rest } = copy;
      return { ...rest, name: image, width: size.width, height: size.height };
    }
    // Another skin's mesh is linked, not copied: the new image then follows its vertices, weights and deform keys.
    const raw: Record<string, unknown> = { type: 'linkedmesh', parent: key, path: image, width: size.width, height: size.height };
    if (source.id !== doc.skins[0]?.id) raw.skin = source.name;
    if (!sameColor(copy.color, WHITE)) raw.color = formatColor(copy.color);
    return { type: 'preserved', spineType: 'linkedmesh', raw };
  }
  return { ...copy, raw: { ...copy.raw, path: image, width: size.width, height: size.height } };
}

/** The attachment that draws `image` for one key of a skin, shaped like the one it replaces; null when no skin has that key. */
export function skinImageAttachment(doc: SkeletonDoc, target: Skin, slotId: Id, key: string, image: string, size: ImageSize): Attachment | null {
  const template = templateOf(doc, target, slotId, key);
  return template ? withImage(doc, target, template.skin, key, template.attachment, image, size) : null;
}

/** Gives the skin its own attachment for every match; `sizes` holds the pixel size of each matched file. */
export function applySkinFolder(doc: SkeletonDoc, skinId: Id, matches: readonly SkinFolderMatch[],
  sizes: ReadonlyMap<string, ImageSize>): SkeletonDoc {
  const index = doc.skins.findIndex(skin => skin.id === skinId);
  if (index < 0) throw new Error('Skin no longer exists.');
  const target = doc.skins[index], entries = target.entries.slice();
  for (const match of matches) {
    const size = sizes.get(match.file);
    if (!size || !Number.isInteger(size.width) || !Number.isInteger(size.height) || size.width <= 0 || size.height <= 0) {
      throw new Error(`The size of ${match.file} is not known.`);
    }
    const template = templateOf(doc, target, match.slotId, match.key);
    if (!template) throw new Error(`Attachment "${match.key}" no longer exists.`);
    const item = { slotId: match.slotId, key: match.key,
      attachment: withImage(doc, target, template.skin, match.key, template.attachment, match.image, size) };
    const at = entries.findIndex(entry => entry.slotId === match.slotId && entry.key === match.key);
    if (at >= 0) entries[at] = item;
    else entries.push(item);
  }
  const skins = doc.skins.slice();
  skins[index] = { ...target, entries };
  return { ...doc, skins };
}

/** The image names some attachment of `before` draws and no attachment of `after` does, sorted. */
export function imagesNoLongerDrawn(before: SkeletonDoc, after: SkeletonDoc): string[] {
  const drawn = (doc: SkeletonDoc) => new Set(doc.skins.flatMap(skin => skin.entries.flatMap(entry => imageNameOf(entry.key, entry.attachment) ?? [])));
  const still = drawn(after);
  return [...drawn(before)].filter(name => !still.has(name)).sort();
}

/** Adds an empty skin called like the folder its images come from, numbered when a skin has that name. */
export function addSkinNamedAfter(doc: SkeletonDoc, folderName: string): { doc: SkeletonDoc; skin: Skin } {
  const names = new Set(doc.skins.map(skin => skin.name));
  const base = folderName.trim() || 'skin';
  let name = base, suffix = 2;
  while (names.has(name)) name = `${base}${suffix++}`;
  const skin = createSkin(name);
  return { doc: { ...doc, skins: [...doc.skins, skin] }, skin };
}
