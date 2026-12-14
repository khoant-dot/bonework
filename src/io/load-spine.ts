/**
 * Loads a skeleton exported by Spine (3.6-3.8) together with its images, the way the studio's old exports are laid out:
 * the JSON next to an `images/` folder, or only next to `<name>.atlas` and its page PNG. `skeleton.images` often names a
 * folder on another person's machine, so it is just the first place to look.
 */
import { imageNameOf, type SkeletonDoc } from '../core/model';
import { parseAtlas, type AtlasPage } from './atlas';
import { cutAtlas } from './atlas-cut';
import type { FileAccess } from './file-access';
import type { RgbaImage } from './image';
import { basenamePath, dirnamePath, joinPath, resolvePath } from './path';
import { decodePng, encodePng } from './png';
import { readSpineJson } from './spine-json/read';

export interface LoadOptions { atlasPremultiplied: boolean }

/** `images` holds a PNG for every image the skeleton draws that was found; the others are in `missing`, sorted. */
export interface LoadedSkeleton { doc: SkeletonDoc; name: string; images: Map<string, Uint8Array>; missing: string[]; warnings: string[] }

/** The files of one folder, listed once: `exact` for a match on the whole name, `folded` for a match ignoring letter case. */
interface FolderIndex { folder: string; exact: Set<string>; folded: Map<string, string> }

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** The name of every image the skeleton draws, sorted. */
function neededImages(doc: SkeletonDoc): string[] {
  const names = new Set<string>();
  for (const skin of doc.skins) {
    for (const { key, attachment } of skin.entries) {
      const name = imageNameOf(key, attachment);
      if (name !== null) names.add(name);
    }
  }
  return [...names].sort();
}

/** Lists a folder once per load, sorted here so that the outcome does not depend on how an adapter sorts. */
function lister(list: (folder: string) => Promise<string[]>): (folder: string) => Promise<string[]> {
  const cache = new Map<string, string[]>();
  return async folder => {
    let files = cache.get(folder);
    if (files === undefined) {
      files = [...await list(folder)].sort();
      cache.set(folder, files);
    }
    return files;
  };
}

/** The folders that may hold the images, in order and without repeats, those that exist only. */
async function imageFolders(fs: FileAccess, jsonDir: string, imagesPath: string | null): Promise<string[]> {
  const candidates = new Set<string>();
  if (imagesPath !== null) candidates.add(resolvePath(jsonDir, imagesPath));
  candidates.add(joinPath(jsonDir, 'images'));
  const found: string[] = [];
  for (const folder of candidates) if (await fs.isDirectory(folder)) found.push(folder);
  return found;
}

async function indexFolder(list: (folder: string) => Promise<string[]>, folder: string): Promise<FolderIndex> {
  const exact = new Set<string>();
  const folded = new Map<string, string>();
  for (const file of await list(folder)) {
    exact.add(file);
    const key = file.toLowerCase();
    if (!folded.has(key)) folded.set(key, file);
  }
  return { folder, exact, folded };
}

/** Atlas files next to the JSON (`files` is the folder's own listing, not the tree below it): `<name>.atlas.txt`, `<name>.atlas`, then the other `.atlas.txt` and `.atlas` files. */
function atlasCandidates(files: string[], name: string): string[] {
  const atlases = files.filter(f => /\.atlas(?:\.txt)?$/i.test(f));
  const own = [`${name}.atlas.txt`, `${name}.atlas`].filter(f => atlases.includes(f));
  const folded = [`${name}.atlas.txt`, `${name}.atlas`].flatMap(wanted => atlases.filter(f => f.toLowerCase() === wanted.toLowerCase() && !own.includes(f)));
  return [...own, ...folded, ...atlases.filter(f => !own.includes(f) && !folded.includes(f))];
}

/** Takes each image from the first folder that has it: by exact file name, else by a name that differs in letter case only. */
async function findInFolders(fs: FileAccess, folders: FolderIndex[], needed: string[], found: Map<string, Uint8Array>, warnings: string[]): Promise<void> {
  for (const image of needed) {
    const file = `${image}.png`;
    for (const { folder, exact, folded } of folders) {
      const actual = exact.has(file) ? file : folded.get(file.toLowerCase());
      if (actual === undefined) continue;
      if (actual !== file) warnings.push(`Image '${image}' matched file '${actual}' only when ignoring letter case.`);
      found.set(image, await fs.readBytes(joinPath(folder, actual)));
      break;
    }
  }
}

/** The pages of `pages` as images; a page whose PNG is absent has `image: null`, one that cannot be decoded is left out with a warning. */
async function readPages(fs: FileAccess, dir: string, pages: AtlasPage[], warnings: string[]): Promise<Array<{ page: AtlasPage; image: RgbaImage | null }>> {
  const loaded: Array<{ page: AtlasPage; image: RgbaImage | null }> = [];
  for (const page of pages) {
    const pagePath = joinPath(dir, page.name);
    if (!await fs.exists(pagePath)) {
      loaded.push({ page, image: null });
      continue;
    }
    try {
      loaded.push({ page, image: decodePng(await fs.readBytes(pagePath)) });
    } catch (e) {
      warnings.push(`Atlas page '${pagePath}' could not be read: ${messageOf(e)}`);
    }
  }
  return loaded;
}

/**
 * Cuts the images in `missing` out of the atlases in `dir`, in the order of atlasCandidates, until none is missing.
 * An atlas that cannot be parsed is a warning and the next one is tried. Only the regions still wanted are read, so
 * another skeleton's atlas, or a page that holds nothing missing, is left alone.
 */
async function cutFromAtlases(
  fs: FileAccess, list: (folder: string) => Promise<string[]>, dir: string, name: string,
  missing: Set<string>, found: Map<string, Uint8Array>, warnings: string[], premultiplied: boolean,
): Promise<void> {
  for (const file of atlasCandidates(await list(dir), name)) {
    const atlasPath = joinPath(dir, file);
    let pages: AtlasPage[];
    try {
      pages = parseAtlas(await fs.readText(atlasPath));
    } catch (e) {
      warnings.push(`Atlas '${atlasPath}' could not be read: ${messageOf(e)}`);
      continue;
    }
    const wanted = pages
      .map(page => ({ ...page, regions: page.regions.filter(r => missing.has(r.name)) }))
      .filter(page => page.regions.length > 0);
    const cut = cutAtlas(await readPages(fs, dir, wanted, warnings), premultiplied);
    warnings.push(...cut.warnings);
    for (const [image, pixels] of cut.images) {
      found.set(image, encodePng(pixels));
      missing.delete(image);
    }
    if (missing.size === 0) return;
  }
}

/**
 * Loads `jsonPath` and the PNG of every image it draws. An image comes from the first of these folders that has it:
 * the one in `skeleton.images` (relative to the JSON), then `images/` next to the JSON. In a folder, `<name>.png` is
 * taken by exact name, else by a name that differs in letter case only (with a warning). What is still missing is cut
 * from the atlases next to the JSON. Whatever cannot be found is reported in `missing` and `warnings`, not thrown;
 * only a JSON that cannot be read throws.
 */
export async function loadSpineSkeleton(fs: FileAccess, jsonPath: string, opts: LoadOptions): Promise<LoadedSkeleton> {
  return loadSpineSkeletonFromJson(fs, jsonPath, await fs.readText(jsonPath), opts);
}

/** Loads exported text without writing a JSON beside the source project. jsonPath supplies asset context only. */
export async function loadSpineSkeletonFromJson(fs: FileAccess, jsonPath: string, json: string, opts: LoadOptions): Promise<LoadedSkeleton> {
  const name = basenamePath(jsonPath).replace(/\.json$/i, '');
  const jsonDir = dirnamePath(jsonPath);
  const read = readSpineJson(json);
  const warnings = [...read.warnings];
  const needed = neededImages(read.doc);
  const found = new Map<string, Uint8Array>();
  const list = lister(folder => fs.listFiles(folder));   // images may sit in subfolders of an image folder
  const listAtlasFolder = lister(folder => fs.listDir(folder));   // atlases are only looked for next to the JSON, and never in a tree that may hold unreadable folders

  const folders = await Promise.all((await imageFolders(fs, jsonDir, read.imagesPath)).map(folder => indexFolder(list, folder)));
  await findInFolders(fs, folders, needed, found, warnings);
  const missing = new Set(needed.filter(image => !found.has(image)));
  if (missing.size > 0) await cutFromAtlases(fs, listAtlasFolder, jsonDir, name, missing, found, warnings, read.atlasPremultiplied ?? opts.atlasPremultiplied);

  const images = new Map<string, Uint8Array>();
  const notFound: string[] = [];
  for (const image of needed) {
    const png = found.get(image);
    if (png === undefined) {
      notFound.push(image);
      warnings.push(`Missing image '${image}'.`);
    } else {
      images.set(image, png);
    }
  }
  return { doc: read.doc, name, images, missing: notFound, warnings };
}
