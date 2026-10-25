import { SpineFormatError } from './errors';

/** One entry of a Spine `drawOrder` key: slot `slotIndex` moves `offset` places from its setup position. */
export interface DrawOrderOffset { slotIndex: number; offset: number }

/**
 * Spine offsets -> a draw order: `result[position] = slotIndex`, always a full permutation of 0..slotCount-1.
 * Offsets are applied in ascending `slotIndex` order (a sorted copy is used, `offsets` is not changed).
 * Offsets that cannot describe a permutation (bad slot index, repeated slot, target outside the skeleton
 * or already taken) throw SpineFormatError instead of producing a partial order.
 */
export function decodeDrawOrder(slotCount: number, offsets: DrawOrderOffset[]): number[] {
  const sorted = [...offsets].sort((a, b) => a.slotIndex - b.slotIndex);
  const order: number[] = new Array<number>(slotCount).fill(-1);
  const unchanged: number[] = [];
  let orig = 0;
  let previous = -1;
  for (const { slotIndex, offset } of sorted) {
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= slotCount) {
      throw new SpineFormatError(`Draw order references slot index ${slotIndex}, but the skeleton has ${slotCount} slots`);
    }
    if (slotIndex === previous) {
      throw new SpineFormatError(`Draw order has more than one offset for slot index ${slotIndex}`);
    }
    previous = slotIndex;
    while (orig !== slotIndex) unchanged.push(orig++);
    const target = orig + offset;
    if (!Number.isInteger(target) || target < 0 || target >= slotCount || order[target] !== -1) {
      throw new SpineFormatError(`Draw order moves slot index ${slotIndex} to invalid position ${target}`);
    }
    order[target] = orig++;
  }
  while (orig < slotCount) unchanged.push(orig++);
  for (let i = slotCount - 1; i >= 0; i--) {
    if (order[i] === -1) order[i] = unchanged.pop()!;
  }
  return order;
}

/** The values of one longest strictly increasing subsequence of `a` (O(n log n)). */
function longestIncreasingSubsequence(a: number[]): Set<number> {
  const tails: number[] = [];   // tails[k] = index in `a` of the smallest tail of an increasing run of length k + 1
  const prev: number[] = new Array<number>(a.length).fill(-1);
  for (let i = 0; i < a.length; i++) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (a[tails[mid]] < a[i]) lo = mid + 1; else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  }
  const values = new Set<number>();
  for (let i = tails.length > 0 ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) values.add(a[i]);
  return values;
}

/**
 * A draw order (`order[position] = slotIndex`) -> Spine offsets, sorted by slotIndex.
 * The slots of a longest increasing subsequence stay unchanged; every other slot gets an offset.
 * Throws Error('Draw order is not a permutation') when `order` is not a permutation of 0..n-1.
 */
export function encodeDrawOrder(order: number[]): DrawOrderOffset[] {
  const n = order.length;
  const position: number[] = new Array<number>(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const slot = order[i];
    if (!Number.isInteger(slot) || slot < 0 || slot >= n || position[slot] !== -1) {
      throw new Error('Draw order is not a permutation');
    }
    position[slot] = i;
  }
  const unchanged = longestIncreasingSubsequence(order);
  const offsets: DrawOrderOffset[] = [];
  for (let slot = 0; slot < n; slot++) {
    if (!unchanged.has(slot)) offsets.push({ slotIndex: slot, offset: position[slot] - slot });
  }
  const decoded = decodeDrawOrder(n, offsets);
  if (decoded.some((slot, i) => slot !== order[i])) throw new Error('Draw order could not be encoded');
  return offsets;
}
