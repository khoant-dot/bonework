/**
 * Prints the Spine skeleton JSON files below the given roots, one path per line.
 * Usage: tsx scripts/list-skeletons.ts <root> [<root> ...]
 * Uses the same detection rules as the real-data tests (tests/helpers/find-skeletons.ts).
 */
import { findSpineJsonFiles } from '../tests/helpers/find-skeletons';

const roots = process.argv.slice(2);
if (roots.length === 0) {
  console.error('Usage: tsx scripts/list-skeletons.ts <root> [<root> ...]');
  process.exit(2);
}
for (const file of findSpineJsonFiles(roots)) console.log(file);
