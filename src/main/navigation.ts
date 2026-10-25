/**
 * True when `url` is a page of the app itself, i.e. it lies under `base` (the renderer folder's URL, ending in
 * a slash). File URLs compare by decoded, case-folded path so percent-encoding and drive-letter case do not matter.
 */
export function isAppUrl(url: string, base: string): boolean {
  let u: URL, b: URL;
  try { u = new URL(url); b = new URL(base); } catch { return false; }
  if (u.protocol !== b.protocol) return false;
  if (u.protocol === 'file:') {
    const path = (x: URL) => decodeURIComponent(x.pathname).toLowerCase();
    return path(u).startsWith(path(b));
  }
  return u.origin === b.origin && u.pathname.startsWith(b.pathname);
}
