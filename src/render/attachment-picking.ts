import type { SkeletonDoc, Skin } from '../core/model';
import type { Pose } from '../core/pose';
import type { RgbaImage } from '../io/image';
import { buildDrawList, FLOATS_PER_VERTEX as STRIDE } from './draw-list';

/** Pick the frontmost visible pixel using the same posed, clipped triangles as rendering. */
export function attachmentAt(doc: SkeletonDoc, pose: Pose, skin: Skin,
  images: ReadonlyMap<string, RgbaImage>, x: number, y: number): string | null {
  for (const index of [...pose.drawOrder].reverse()) {
    const slot = doc.slots[index];
    if (!slot) continue;
    for (const command of buildDrawList(doc, pose, skin, name => images.has(name), slot.id)) {
      const v = command.vertices, image = command.texture ? images.get(command.texture) : null;
      for (let i = 0; i < command.indices.length; i += 3) {
        const [a, b, c] = [0, 1, 2].map(j => command.indices[i + j] * STRIDE);
        const determinant = (v[b + 1] - v[c + 1]) * (v[a] - v[c]) + (v[c] - v[b]) * (v[a + 1] - v[c + 1]);
        if (Math.abs(determinant) < 1e-10) continue;
        const wa = ((v[b + 1] - v[c + 1]) * (x - v[c]) + (v[c] - v[b]) * (y - v[c + 1])) / determinant;
        const wb = ((v[c + 1] - v[a + 1]) * (x - v[c]) + (v[a] - v[c]) * (y - v[c + 1])) / determinant;
        const wc = 1 - wa - wb;
        if (Math.min(wa, wb, wc) < -1e-6 || v[a + 7] <= 0) continue;
        if (!image) return slot.id;
        const u = wa * v[a + 2] + wb * v[b + 2] + wc * v[c + 2];
        const t = wa * v[a + 3] + wb * v[b + 3] + wc * v[c + 3];
        const px = Math.max(0, Math.min(image.width - 1, Math.floor(u * image.width)));
        const py = Math.max(0, Math.min(image.height - 1, Math.floor(t * image.height)));
        if (image.data[(py * image.width + px) * 4 + 3] * v[a + 7] > 2) return slot.id;
      }
    }
  }
  return null;
}
