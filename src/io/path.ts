/**
 * Path helpers for `io`. Every path inside `io` uses '/', also for Windows drives (`E:/new enemy/x.json`), so the
 * same code runs on Windows, macOS and Linux and in the Electron renderer, which has no `node:path`.
 * A path is absolute when it starts with '/' or with a drive (`E:/`); anything else is relative.
 */

/** A drive root: a letter and ':' followed by '/' or the end. `E:x` is not one, it is drive-relative on Windows. */
const DRIVE = /^([A-Za-z]:)(?:\/|$)/;

/** Backslashes become '/'. Nothing else changes. */
export function toPosix(p: string): string {
  return p.replace(/\\/g, '/');
}

export function isAbsolutePath(p: string): boolean {
  const s = toPosix(p);
  return s.startsWith('/') || DRIVE.test(s);
}

/** The root of an already-posix path (`/`, `E:/` or `''`) and what follows it. */
function splitRoot(s: string): { root: string; rest: string } {
  const drive = DRIVE.exec(s);
  if (drive !== null) return { root: `${drive[1]}/`, rest: s.slice(drive[0].length) };
  if (s.startsWith('/')) return { root: '/', rest: s.replace(/^\/+/, '') };
  return { root: '', rest: s };
}

/** Drops '' and '.', resolves '..' (it stops at the root, and stays in front of a relative path), joins with '/'. */
function normalize(p: string): string {
  const { root, rest } = splitRoot(toPosix(p));
  const out: string[] = [];
  for (const segment of rest.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment !== '..') out.push(segment);
    else if (out.length > 0 && out[out.length - 1] !== '..') out.pop();
    else if (root === '') out.push('..');
  }
  const body = out.join('/');
  return root === '' && body === '' ? '.' : root + body;
}

/** Joins the parts with '/' and normalizes the result. The first part decides the root; later parts never reset it. */
export function joinPath(...parts: string[]): string {
  return normalize(parts.filter(part => part !== '').join('/'));
}

/** The folder of `p`: `.` for a bare name, the root for a name directly under it. */
export function dirnamePath(p: string): string {
  const s = normalize(p);
  const slash = s.lastIndexOf('/');
  if (slash < 0) return '.';
  const { root } = splitRoot(s);
  return slash < root.length ? root : s.slice(0, slash);
}

/** The last segment of `p`, without `ext` when it ends with it (and is not just `ext`). A root has no name. */
export function basenamePath(p: string, ext?: string): string {
  const s = toPosix(p).replace(/\/+$/, '');
  const name = s.slice(s.lastIndexOf('/') + 1);
  if (DRIVE.test(name) && !s.includes('/')) return '';
  return ext !== undefined && name.length > ext.length && name.endsWith(ext) ? name.slice(0, -ext.length) : name;
}

/** `p` when it is absolute, otherwise `p` inside `base`; always normalized. */
export function resolvePath(base: string, p: string): string {
  return isAbsolutePath(p) ? normalize(p) : joinPath(base, p);
}
