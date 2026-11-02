import { toPosix } from '../io/path';

const OPENABLE = /\.(json|spine|bonework)$/i;

/** The first command-line argument that names a Spine JSON, native Spine, or Bonework project. */
export function fileFromArgv(argv: readonly string[]): string | null {
  for (const arg of argv.slice(1)) {
    if (!arg.startsWith('-') && OPENABLE.test(arg)) return toPosix(arg);
  }
  return null;
}
