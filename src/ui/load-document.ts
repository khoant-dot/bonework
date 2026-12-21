/**
 * Opens what the viewer shows: a Spine skeleton JSON (with its images or atlas) or a Bonework project.
 * Missing or unreadable images become warnings; format errors are thrown for the UI to show.
 */
import type { FileAccess } from '../io/file-access';
import { decodeImages } from '../io/export';
import type { RgbaImage } from '../io/image';
import { loadSpineSkeleton, loadSpineSkeletonFromJson } from '../io/load-spine';
import { basenamePath, dirnamePath, joinPath } from '../io/path';
import { openProject, type ProjectFile } from '../io/project';
import { imageNameOf, type SkeletonDoc } from '../core/model';

export interface LoadedDocument {
  path: string;
  name: string;
  doc: SkeletonDoc;
  images: Map<string, RgbaImage>;
  warnings: string[];
  project?: ProjectFile;
  native?: { skeletonName: string; revision: string };
}

/** The CLI has resolved skeleton.images against the original project, never the temporary export folder. */
export async function loadImportedSpine(fs: FileAccess, sourcePath: string, exported: { name: string; json: string }): Promise<LoadedDocument> {
  const contextPath = joinPath(dirnamePath(sourcePath), `${exported.name}.json`);
  const loaded = await loadSpineSkeletonFromJson(fs, contextPath, exported.json, { atlasPremultiplied: true });
  const { decoded, errors } = decodeImages(loaded.images);
  return { path: sourcePath, name: exported.name, doc: loaded.doc, images: decoded, warnings: [...loaded.warnings, ...errors] };
}

export async function loadDocument(fs: FileAccess, path: string): Promise<LoadedDocument> {
  const lower = path.toLowerCase();
  if (lower.endsWith('.json')) {
    const loaded = await loadSpineSkeleton(fs, path, { atlasPremultiplied: true });
    const { decoded, errors } = decodeImages(loaded.images);
    return { path, name: loaded.name, doc: loaded.doc, images: decoded, warnings: [...loaded.warnings, ...errors] };
  }
  if (lower.endsWith('.bonework')) {
    const opened = await openProject(fs, path);
    const doc = opened.project.doc;
    const available = new Set(opened.imageNames);
    const used = new Set<string>();
    for (const skin of doc.skins) {
      for (const e of skin.entries) {
        const name = imageNameOf(e.key, e.attachment);
        if (name !== null) used.add(name);
      }
    }
    const warnings: string[] = [];
    const bytes: [string, Uint8Array][] = [];
    for (const name of [...used].sort()) {
      if (!available.has(name)) { warnings.push(`Missing image '${name}'.`); continue; }
      bytes.push([name, await fs.readBytes(joinPath(opened.imagesDir, `${name}.png`))]);
    }
    const { decoded, errors } = decodeImages(bytes);
    return { path, name: basenamePath(path, path.slice(-'.bonework'.length)), doc, images: decoded, warnings: [...warnings, ...errors], project: opened.project };
  }
  throw new Error('Bonework opens Spine .json files and .bonework projects.');
}
