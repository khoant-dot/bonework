/** The path of the first dropped Spine JSON or Bonework project, or null. Files with no path on disk are skipped. */
export function droppedDocumentPath<F extends { name: string }>(files: Iterable<F>, pathOf: (f: F) => string): string | null {
  for (const f of files) {
    if (!/\.(json|spine|bonework)$/i.test(f.name)) continue;
    const path = pathOf(f);
    if (path) return path;
  }
  return null;
}
