import { toPosix } from '../io/path';

const OPENABLE = /\.(json|bonework)$/i;

/** The first command-line argument that names a Spine .json or a .bonework project (flags are skipped). */
export function fileFromArgv(argv: readonly string[]): string | null {
  for (const arg of argv.slice(1)) {
    if (!arg.startsWith('-') && OPENABLE.test(arg)) return toPosix(arg);
  }
  return null;
}
