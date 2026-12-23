import { withNewSlot } from './add-slot';
import { skinImageAttachment } from './skin-folder';
import { withoutTwoColorKeys } from './two-color';
import type { Id } from './ids';
import type { RGBA } from './color';
import { cosDeg, sinDeg, wrapDeg } from './math';
import { createRegion, createSkin, createSlot, type BlendMode, type MeshAttachment, type RegionAttachment, type SkeletonDoc } from './model';
import { createSetupPose, inverseTransformPoint, transformPoint, updateWorldTransforms, type BoneWorld, type Pose } from './pose';
import type { ScaleAxis } from './scale-bone';
import { meshWorldVertices } from './vertices';
import { roundNum } from '../io/numbers';

export function addSkin(doc: SkeletonDoc): { doc: SkeletonDoc; skinName: string } {
  const names = new Set(doc.skins.map(skin => skin.name));
  let name = 'skin', suffix = 2;
  while (names.has(name)) name = `skin${suffix++}`;
  return { doc: { ...doc, skins: [...doc.skins, createSkin(name)] }, skinName: name };
}

/** Replace one skin's image under an existing attachment key without changing the setup slot visibility. */
export function overrideSkinRegion(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  imageName: string, width: number, height: number): SkeletonDoc {
  const skinIndex = doc.skins.findIndex(skin => skin.id === skinId);
  if (skinIndex < 0) throw new Error('Skin no longer exists.');
  if (!doc.slots.some(slot => slot.id === slotId)) throw new Error('Slot no longer exists.');
  if (!key || !imageName || !Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error('Choose a valid image and attachment key.');
  }
  const skins = doc.skins.slice();
  const entries = skins[skinIndex].entries.slice();
  const at = entries.findIndex(entry => entry.slotId === slotId && entry.key === key);
  // Like the image it replaces: a region keeps its place, a mesh stays a mesh, the mesh of another skin is linked.
  const item = { slotId, key, attachment: skinImageAttachment(doc, skins[skinIndex], slotId, key, imageName, { width, height })
    ?? createRegion(imageName, { width, height }) };
  if (at >= 0) entries[at] = item;
  else entries.push(item);
  skins[skinIndex] = { ...skins[skinIndex], entries };
  return { ...doc, skins };
}

/** Add one imported PNG as a visible region on a new slot attached to a bone. */
export function addImageSlot(doc: SkeletonDoc, boneId: Id, name: string, width: number, height: number): SkeletonDoc {
  if (!doc.bones.some(b => b.id === boneId)) throw new Error('Select an existing bone first.');
  if (!name || doc.slots.some(s => s.name === name)) throw new Error(`Slot name '${name}' is already used.`);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) throw new Error('Image dimensions must be positive.');
  const slot = createSlot(name, boneId, { attachmentName: name });
  const skins = doc.skins.map((skin, i) => i === 0 ? {
    ...skin, entries: [...skin.entries, { slotId: slot.id, key: name, attachment: createRegion(name, { width, height }) }],
  } : skin);
  return withNewSlot({ ...doc, skins }, slot);
}

/** Add another named image to an existing slot in the chosen skin. */
export function addRegionToSlot(doc: SkeletonDoc, skinId: Id, slotId: Id, name: string, width: number, height: number): SkeletonDoc {
  if (!doc.slots.some(slot => slot.id === slotId)) throw new Error('Slot no longer exists.');
  const index = doc.skins.findIndex(skin => skin.id === skinId);
  if (index < 0) throw new Error('Skin no longer exists.');
  if (!name || doc.skins[index].entries.some(entry => entry.slotId === slotId && entry.key === name)) {
    throw new Error(`Attachment '${name}' is already used in this slot.`);
  }
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) throw new Error('Image dimensions must be positive.');
  const skins = doc.skins.slice();
  skins[index] = { ...skins[index], entries: [...skins[index].entries,
    { slotId, key: name, attachment: createRegion(name, { width, height }) }] };
  return { ...doc, skins };
}

/** Edit a region in setup mode; its transform is local to the slot's bone. */
export function changeRegion(doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  patch: Partial<Pick<RegionAttachment, 'x' | 'y' | 'rotation' | 'scaleX' | 'scaleY' | 'width' | 'height'>>): SkeletonDoc {
  const skinIndex = doc.skins.findIndex(skin => skin.id === skinId);
  if (skinIndex < 0) throw new Error('Skin no longer exists.');
  const skin = doc.skins[skinIndex];
  const entryIndex = skin.entries.findIndex(entry => entry.slotId === slotId && entry.key === key);
  if (entryIndex < 0 || skin.entries[entryIndex].attachment.type !== 'region') throw new Error('Region attachment no longer exists.');
  for (const [field, value] of Object.entries(patch)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${field} must be a finite number.`);
    if ((field === 'width' || field === 'height') && value <= 0) throw new Error(`${field} must be positive.`);
  }
  const entries = skin.entries.slice();
  entries[entryIndex] = { ...entries[entryIndex], attachment: { ...entries[entryIndex].attachment, ...patch } };
  const skins = doc.skins.slice();
  skins[skinIndex] = { ...skin, entries };
  return { ...doc, skins };
}

export function changeSlotSetup(doc: SkeletonDoc, slotId: Id, patch: { attachmentName?: string | null; blend?: BlendMode; color?: RGBA; darkColor?: RGBA | null }): SkeletonDoc {
  const index = doc.slots.findIndex(slot => slot.id === slotId);
  if (index < 0) throw new Error('Slot no longer exists.');
  if (patch.attachmentName !== undefined && patch.attachmentName !== null
    && !doc.skins.some(skin => skin.entries.some(entry => entry.slotId === slotId && entry.key === patch.attachmentName))) {
    throw new Error(`Attachment '${patch.attachmentName}' does not exist in this slot.`);
  }
  if (patch.color && Object.values(patch.color).some(v => !Number.isFinite(v) || v < 0 || v > 1)) {
    throw new Error('Slot color channels must be between 0 and 1.');
  }
  if (patch.darkColor && [patch.darkColor.r, patch.darkColor.g, patch.darkColor.b].some(v => !Number.isFinite(v) || v < 0 || v > 1)) {
    throw new Error('Slot dark color channels must be between 0 and 1.');
  }
  const slots = doc.slots.slice();
  const darkPatch = patch.darkColor === undefined ? {} : { darkColor: patch.darkColor ? { r: patch.darkColor.r, g: patch.darkColor.g, b: patch.darkColor.b, a: 1 } : null };
  // Without a dark color a runtime cannot apply two-color keys: they go on as plain color keys.
  const animations = patch.darkColor === null && slots[index].darkColor !== null
    ? doc.animations.map(animation => withoutTwoColorKeys(animation, slotId)) : doc.animations;
  slots[index] = { ...slots[index], ...patch, ...(patch.color ? { color: { ...patch.color } } : {}), ...darkPatch };
  return { ...doc, slots, animations };
}

/** Setup order is back to front, matching the renderer and Spine JSON slot order. */
export function moveSlotInSetupOrder(doc: SkeletonDoc, slotId: Id, direction: -1 | 1): SkeletonDoc {
  const index = doc.slots.findIndex(slot => slot.id === slotId);
  if (index < 0) throw new Error('Slot no longer exists.');
  const target = index + direction;
  if (target < 0 || target >= doc.slots.length) return doc;
  const slots = doc.slots.slice();
  [slots[index], slots[target]] = [slots[target], slots[index]];
  return { ...doc, slots };
}

/** `order` with `item` moved so that it ends at `index` (clamped to the order). The same array when nothing moves. */
export function moveInOrder<T>(order: readonly T[], item: T, index: number): readonly T[] {
  const from = order.indexOf(item);
  if (from < 0) return order;
  const to = Math.max(0, Math.min(order.length - 1, Math.round(index)));
  if (to === from) return order;
  const next = order.slice();
  next.splice(to, 0, next.splice(from, 1)[0]);
  return next;
}

/** The index `dragged` has after it is dropped just before or just after `target`; its own index when nothing moves. */
export function dropIndex<T>(order: readonly T[], dragged: T, target: T, after: boolean): number {
  const from = order.indexOf(dragged), at = order.indexOf(target);
  if (from < 0 || at < 0) return from;
  const gap = at + (after ? 1 : 0);
  return gap > from ? gap - 1 : gap;
}

/** Move a slot to `index` of the setup draw order (0 is drawn first, at the back). */
export function moveSlotToSetupIndex(doc: SkeletonDoc, slotId: Id, index: number): SkeletonDoc {
  const slot = doc.slots.find(item => item.id === slotId);
  if (!slot) throw new Error('Slot no longer exists.');
  const slots = moveInOrder(doc.slots, slot, index);
  return slots === doc.slots ? doc : { ...doc, slots: slots.slice() };
}

/** World transform matrix of a RegionAttachment in its slot bone's world space. */
export function regionWorldTransform(bone: BoneWorld, att: RegionAttachment): BoneWorld {
  const cos = cosDeg(att.rotation), sin = sinDeg(att.rotation);
  const [worldX, worldY] = transformPoint(bone, att.x, att.y);
  return {
    a: (bone.a * cos + bone.b * sin) * att.scaleX,
    b: (-bone.a * sin + bone.b * cos) * att.scaleY,
    c: (bone.c * cos + bone.d * sin) * att.scaleX,
    d: (-bone.c * sin + bone.d * cos) * att.scaleY,
    worldX,
    worldY,
  };
}

/** World pivot (and orientation) for displaying a Setup-mode transform gizmo on a Region or Mesh attachment. */
export function attachmentGizmoWorld(doc: SkeletonDoc, pose: Pose, slotId: Id,
  att: RegionAttachment | MeshAttachment): { world: BoneWorld; parent: BoneWorld } | null {
  const slot = doc.slots.find(s => s.id === slotId);
  if (!slot) return null;
  const boneIndex = doc.bones.findIndex(b => b.id === slot.boneId);
  if (boneIndex < 0 || !pose.activeBones[boneIndex]) return null;
  const bone = pose.world[boneIndex];
  if (att.type === 'region') {
    return { world: regionWorldTransform(bone, att), parent: bone };
  }
  const verts = meshWorldVertices(doc, pose, att, bone);
  if (verts.length < 2) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i + 1 < verts.length; i += 2) {
    if (verts[i] < minX) minX = verts[i];
    if (verts[i] > maxX) maxX = verts[i];
    if (verts[i + 1] < minY) minY = verts[i + 1];
    if (verts[i + 1] > maxY) maxY = verts[i + 1];
  }
  if (!Number.isFinite(minX)) return null;
  return {
    world: { a: bone.a, b: bone.b, c: bone.c, d: bone.d, worldX: (minX + maxX) / 2, worldY: (minY + maxY) / 2 },
    parent: bone,
  };
}

/** Express a RegionAttachment in `newBone`'s local space while preserving its world corners. */
export function reparentRegionTransform(oldBone: BoneWorld, newBone: BoneWorld, att: RegionAttachment): RegionAttachment {
  const [wx, wy] = transformPoint(oldBone, att.x, att.y);
  const [nx, ny] = inverseTransformPoint(newBone, wx, wy);
  const cos = cosDeg(att.rotation), sin = sinDeg(att.rotation);
  const sx = att.scaleX === 0 ? 1e-6 : att.scaleX;
  const sy = att.scaleY === 0 ? 1e-6 : att.scaleY;
  const [x1w, y1w] = transformPoint(oldBone, att.x + cos * sx, att.y + sin * sx);
  const [x2w, y2w] = transformPoint(oldBone, att.x - sin * sy, att.y + cos * sy);
  const [x1n, y1n] = inverseTransformPoint(newBone, x1w, y1w);
  const [x2n, y2n] = inverseTransformPoint(newBone, x2w, y2w);
  const vx = x1n - nx, vy = y1n - ny;
  const ux = x2n - nx, uy = y2n - ny;
  const lenX = Math.hypot(vx, vy);
  const lenY = Math.hypot(ux, uy);
  const det = vx * uy - vy * ux;
  const scaleX = att.scaleX === 0 ? 0 : (att.scaleX < 0 ? -lenX : lenX);
  const scaleY = att.scaleY === 0 ? 0 : ((det * (scaleX < 0 ? -1 : 1)) < 0 ? -lenY : lenY);
  const ax = scaleX < 0 ? -vx : vx, ay = scaleX < 0 ? -vy : vy;
  const rotation = lenX > 1e-10 ? wrapDeg(Math.atan2(ay, ax) * 180 / Math.PI) : att.rotation;
  return {
    ...att,
    x: roundNum(nx),
    y: roundNum(ny),
    rotation: roundNum(rotation),
    scaleX: roundNum(scaleX),
    scaleY: roundNum(scaleY),
  };
}

/** Express an unweighted MeshAttachment's setup vertices in `newBone`'s local space while preserving world positions. */
export function reparentUnweightedMesh(oldBone: BoneWorld, newBone: BoneWorld, att: MeshAttachment): MeshAttachment {
  if (att.vertices.weighted) return att;
  const xy = att.vertices.xy.slice();
  for (let i = 0; i + 1 < xy.length; i += 2) {
    const [wx, wy] = transformPoint(oldBone, xy[i], xy[i + 1]);
    const [nx, ny] = inverseTransformPoint(newBone, wx, wy);
    xy[i] = roundNum(nx);
    xy[i + 1] = roundNum(ny);
  }
  return { ...att, vertices: { weighted: false, xy } };
}

function editAttachmentEntry(
  doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  edit: (att: RegionAttachment | MeshAttachment, pose: Pose, slotBone: BoneWorld) => RegionAttachment | MeshAttachment,
): SkeletonDoc {
  const skinIndex = doc.skins.findIndex(s => s.id === skinId);
  if (skinIndex < 0) throw new Error('Skin no longer exists.');
  const slot = doc.slots.find(s => s.id === slotId);
  if (!slot) throw new Error('Slot no longer exists.');
  const boneIndex = doc.bones.findIndex(b => b.id === slot.boneId);
  if (boneIndex < 0) throw new Error('Slot bone no longer exists.');
  const skin = doc.skins[skinIndex];
  const entryIndex = skin.entries.findIndex(e => e.slotId === slotId && e.key === key);
  if (entryIndex < 0) throw new Error('Attachment no longer exists.');
  const current = skin.entries[entryIndex].attachment;
  if (current.type !== 'region' && current.type !== 'mesh') throw new Error('Only region and mesh attachments can be moved in Setup mode.');
  const pose = createSetupPose(doc, skin);
  updateWorldTransforms(doc, pose);
  const nextAtt = edit(current, pose, pose.world[boneIndex]);
  if (nextAtt === current) return doc;
  const entries = skin.entries.slice();
  entries[entryIndex] = { ...entries[entryIndex], attachment: nextAtt };
  const skins = doc.skins.slice();
  skins[skinIndex] = { ...skin, entries };
  return { ...doc, skins };
}

/** Move a Region or Mesh attachment in Setup mode to a world position (or by world delta from `fromWorld`). */
export function translateAttachmentSetup(
  doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  targetWorldX: number, targetWorldY: number, fromWorld?: readonly [number, number],
): SkeletonDoc {
  return editAttachmentEntry(doc, skinId, slotId, key, (att, pose, slotBone) => {
    if (att.type === 'region') {
      const [wx, wy] = fromWorld
        ? (() => {
            const [ox, oy] = transformPoint(slotBone, att.x, att.y);
            return [ox + (targetWorldX - fromWorld[0]), oy + (targetWorldY - fromWorld[1])] as const;
          })()
        : [targetWorldX, targetWorldY] as const;
      const [lx, ly] = inverseTransformPoint(slotBone, wx, wy);
      return { ...att, x: roundNum(lx), y: roundNum(ly) };
    }
    const gizmo = attachmentGizmoWorld(doc, pose, slotId, att);
    const base = fromWorld ?? (gizmo ? [gizmo.world.worldX, gizmo.world.worldY] as const : null);
    if (!base) return att;
    const dwx = targetWorldX - base[0], dwy = targetWorldY - base[1];
    if (Math.hypot(dwx, dwy) < 1e-10) return att;
    if (!att.vertices.weighted) {
      const [dlx, dly] = inverseTransformPoint(slotBone, slotBone.worldX + dwx, slotBone.worldY + dwy);
      const xy = att.vertices.xy.slice();
      for (let i = 0; i + 1 < xy.length; i += 2) {
        xy[i] = roundNum(xy[i] + dlx);
        xy[i + 1] = roundNum(xy[i + 1] + dly);
      }
      return { ...att, vertices: { weighted: false, xy } };
    }
    const boneIndexById = new Map(doc.bones.map((b, i) => [b.id, i]));
    const deltaByBone = new Map<Id, readonly [number, number]>();
    const influences = att.vertices.influences.map(vertex => {
      const xs = vertex.xs.slice(), ys = vertex.ys.slice();
      for (let k = 0; k < vertex.boneIds.length; k++) {
        const boneId = vertex.boneIds[k];
        let delta = deltaByBone.get(boneId);
        if (!delta) {
          const bi = boneIndexById.get(boneId);
          delta = bi !== undefined
            ? inverseTransformPoint(pose.world[bi], pose.world[bi].worldX + dwx, pose.world[bi].worldY + dwy)
            : [0, 0] as const;
          deltaByBone.set(boneId, delta);
        }
        xs[k] = roundNum(xs[k] + delta[0]);
        ys[k] = roundNum(ys[k] + delta[1]);
      }
      return { ...vertex, xs, ys };
    });
    return { ...att, vertices: { weighted: true, influences } };
  });
}

/** Rotate a Region (or unweighted Mesh around its setup center) from a Setup-mode viewport drag. */
export function rotateAttachmentSetup(
  doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  startWorld: readonly [number, number], endWorld: readonly [number, number],
): SkeletonDoc {
  return editAttachmentEntry(doc, skinId, slotId, key, (att, _pose, slotBone) => {
    const [sx, sy] = inverseTransformPoint(slotBone, startWorld[0], startWorld[1]);
    const [ex, ey] = inverseTransformPoint(slotBone, endWorld[0], endWorld[1]);
    if (att.type === 'region') {
      const a0 = Math.atan2(sy - att.y, sx - att.x);
      const a1 = Math.atan2(ey - att.y, ex - att.x);
      const delta = wrapDeg((a1 - a0) * 180 / Math.PI);
      return { ...att, rotation: roundNum(wrapDeg(att.rotation + delta)) };
    }
    if (att.vertices.weighted) throw new Error('Weighted meshes cannot be rotated directly; rotate their bones or edit vertices.');
    const xy = att.vertices.xy;
    if (xy.length < 2) return att;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i + 1 < xy.length; i += 2) {
      if (xy[i] < minX) minX = xy[i]; if (xy[i] > maxX) maxX = xy[i];
      if (xy[i + 1] < minY) minY = xy[i + 1]; if (xy[i + 1] > maxY) maxY = xy[i + 1];
    }
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const rad = Math.atan2(ey - cy, ex - cx) - Math.atan2(sy - cy, sx - cx);
    const cos = Math.cos(rad), sin = Math.sin(rad);
    const next = xy.slice();
    for (let i = 0; i + 1 < next.length; i += 2) {
      const dx = xy[i] - cx, dy = xy[i + 1] - cy;
      next[i] = roundNum(cx + dx * cos - dy * sin);
      next[i + 1] = roundNum(cy + dx * sin + dy * cos);
    }
    return { ...att, vertices: { weighted: false, xy: next } };
  });
}

/** Scale a Region (or unweighted Mesh around its setup center) from a Setup-mode viewport drag. */
export function scaleAttachmentSetup(
  doc: SkeletonDoc, skinId: Id, slotId: Id, key: string,
  startWorld: readonly [number, number], endWorld: readonly [number, number], axis: ScaleAxis,
): SkeletonDoc {
  return editAttachmentEntry(doc, skinId, slotId, key, (att, _pose, slotBone) => {
    const [sx, sy] = inverseTransformPoint(slotBone, startWorld[0], startWorld[1]);
    const [ex, ey] = inverseTransformPoint(slotBone, endWorld[0], endWorld[1]);
    if (att.type === 'region') {
      const cos = cosDeg(-att.rotation), sin = sinDeg(-att.rotation);
      const dsx = sx - att.x, dsy = sy - att.y, dex = ex - att.x, dey = ey - att.y;
      const lx0 = dsx * cos - dsy * sin, ly0 = dsx * sin + dsy * cos;
      const lx1 = dex * cos - dey * sin, ly1 = dex * sin + dey * cos;
      if (axis === 'x') {
        if (Math.abs(lx0) < 1e-4) return att;
        return { ...att, scaleX: roundNum(att.scaleX * (lx1 / lx0)) };
      }
      if (axis === 'y') {
        if (Math.abs(ly0) < 1e-4) return att;
        return { ...att, scaleY: roundNum(att.scaleY * (ly1 / ly0)) };
      }
      const d0 = Math.hypot(lx0, ly0);
      if (d0 < 1e-4) return att;
      const factor = Math.hypot(lx1, ly1) / d0;
      return { ...att, scaleX: roundNum(att.scaleX * factor), scaleY: roundNum(att.scaleY * factor) };
    }
    if (att.vertices.weighted) throw new Error('Weighted meshes cannot be scaled directly; scale their bones or edit vertices.');
    const xy = att.vertices.xy;
    if (xy.length < 2) return att;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i + 1 < xy.length; i += 2) {
      if (xy[i] < minX) minX = xy[i]; if (xy[i] > maxX) maxX = xy[i];
      if (xy[i + 1] < minY) minY = xy[i + 1]; if (xy[i + 1] > maxY) maxY = xy[i + 1];
    }
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const lx0 = sx - cx, ly0 = sy - cy, lx1 = ex - cx, ly1 = ey - cy;
    let fx = 1, fy = 1;
    if (axis === 'x') { if (Math.abs(lx0) < 1e-4) return att; fx = lx1 / lx0; }
    else if (axis === 'y') { if (Math.abs(ly0) < 1e-4) return att; fy = ly1 / ly0; }
    else { const d0 = Math.hypot(lx0, ly0); if (d0 < 1e-4) return att; fx = fy = Math.hypot(lx1, ly1) / d0; }
    const next = xy.slice();
    for (let i = 0; i + 1 < next.length; i += 2) {
      next[i] = roundNum(cx + (xy[i] - cx) * fx);
      next[i + 1] = roundNum(cy + (xy[i + 1] - cy) * fy);
    }
    return { ...att, vertices: { weighted: false, xy: next } };
  });
}
