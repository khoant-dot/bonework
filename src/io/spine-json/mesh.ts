import type { Id } from '../../core/ids';
import type { MeshVertices, WeightedVertex } from '../../core/model';
import { SpineFormatError } from './errors';

/**
 * Spine `vertices` -> MeshVertices.
 * `uvCount` is `uvs.length`: when `raw` has exactly that many numbers the mesh is not weighted (x, y pairs).
 * Otherwise each vertex is `n, (boneIndex, x, y, weight) x n` and `boneIds[boneIndex]` names the bone.
 */
export function decodeMeshVertices(raw: number[], uvCount: number, boneIds: readonly Id[]): MeshVertices {
  if (raw.length === uvCount) return { weighted: false, xy: raw.slice() };
  const influences: WeightedVertex[] = [];
  let i = 0;
  while (i < raw.length) {
    const n = raw[i++];
    if (!Number.isInteger(n) || n < 0 || i + n * 4 > raw.length) {
      throw new SpineFormatError('Mesh vertex data is malformed');
    }
    const vertex: WeightedVertex = { boneIds: [], xs: [], ys: [], weights: [] };
    for (let k = 0; k < n; k++) {
      const boneIndex = raw[i];
      if (!Number.isInteger(boneIndex) || boneIndex < 0 || boneIndex >= boneIds.length) {
        throw new SpineFormatError(`Mesh vertex references bone index ${boneIndex}, but the skeleton has ${boneIds.length} bones`);
      }
      vertex.boneIds.push(boneIds[boneIndex]);
      vertex.xs.push(raw[i + 1]);
      vertex.ys.push(raw[i + 2]);
      vertex.weights.push(raw[i + 3]);
      i += 4;
    }
    influences.push(vertex);
  }
  if (influences.length * 2 !== uvCount) {
    throw new SpineFormatError(`Mesh has ${influences.length} weighted vertices, but ${uvCount / 2} UV pairs`);
  }
  return { weighted: true, influences };
}

/** MeshVertices -> Spine `vertices`; `boneIndex` maps a bone id to its index in the skeleton's bone list. */
export function encodeMeshVertices(v: MeshVertices, boneIndex: ReadonlyMap<Id, number>): number[] {
  if (!v.weighted) return v.xy.slice();
  const out: number[] = [];
  for (const influence of v.influences) {
    out.push(influence.boneIds.length);
    for (let k = 0; k < influence.boneIds.length; k++) {
      const index = boneIndex.get(influence.boneIds[k]);
      if (index === undefined) throw new Error(`Mesh vertex references unknown bone ${influence.boneIds[k]}`);
      out.push(index, influence.xs[k], influence.ys[k], influence.weights[k]);
    }
  }
  return out;
}
