import { readdirSync, readFileSync, statSync } from 'node:fs';

/** Folders never searched: dependencies, Spine's own install, and the Windows system folders of a drive root. */
const SKIPPED = [/^node_modules$/i, /Spine Pro/i, /^\$RECYCLE\.BIN$/i, /^System Volume Information$/i];

/** Skeleton files are rarely this large; anything bigger is some other data set and is not read. */
const MAX_BYTES = 64 * 1024 * 1024;

/** True when `file` holds a Spine skeleton: a JSON object with a `bones` array (and, when present, a `skeleton` object). */
function isSpineSkeleton(file: string): boolean {
  try {
    if (statSync(file).size > MAX_BYTES) return false;
    const text = readFileSync(file, 'utf8');
    if (!text.includes('"bones"')) return false;
    const json: unknown = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
    if (typeof json !== 'object' || json === null || Array.isArray(json)) return false;
    const o = json as Record<string, unknown>;
    const skeletonOk = o.skeleton === undefined || (typeof o.skeleton === 'object' && o.skeleton !== null && !Array.isArray(o.skeleton));
    return Array.isArray(o.bones) && skeletonOk;
  } catch {
    return false;
  }
}

function walk(dir: string, depth: number, maxDepth: number, out: string[]): void {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;   // a folder we may not read
  }
  for (const entry of entries) {
    const path = `${dir.replace(/[\\/]+$/, '')}/${entry.name}`;
    if (entry.isDirectory()) {
      if (depth < maxDepth && !SKIPPED.some(re => re.test(entry.name))) walk(path, depth + 1, maxDepth, out);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.json') && isSpineSkeleton(path)) {
      out.push(path);
    }
  }
}

/**
 * Every Spine skeleton JSON below `roots`, at most `maxDepth` folders down, as paths with '/', sorted.
 * Skips node_modules, anything named like 'Spine Pro', $RECYCLE.BIN and System Volume Information.
 */
export function findSpineJsonFiles(roots: string[], maxDepth = 6): string[] {
  const out: string[] = [];
  for (const root of roots) walk(root.replace(/\\/g, '/'), 0, maxDepth, out);
  return [...new Set(out)].sort();
}
