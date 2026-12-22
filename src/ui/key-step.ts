/** Two times closer than this are the same key: a time read back from a frame number is a rounding error away. */
const SAME_TIME = 1e-6;

/** The time of the nearest key after (direction 1) or before (-1) `time`; null when no key is on that side. */
export function neighbourKeyTime(times: readonly number[], time: number, direction: 1 | -1): number | null {
  let found: number | null = null;
  for (const item of times) {
    if ((item - time) * direction <= SAME_TIME) continue;
    if (found === null || (item - found) * direction < 0) found = item;
  }
  return found;
}
