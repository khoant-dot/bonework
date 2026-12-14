import { poseAt } from './animation';
import { deformAt, setDeformKey } from './deform';
import { deformTimelineMesh } from './deform-attachment';
import type { Id } from './ids';
import type { SkeletonDoc, Skin } from './model';
import { inverseTransformPoint } from './pose';
import { meshWorldVertices } from './vertices';

/** Move one weighted vertex in world space without changing the influences or their weights. */
export function setWeightedDeformWorldVertexKey(doc: SkeletonDoc, animId: Id, skinId: Id, slotId: Id,
  key: string, time: number, vertex: number, wx: number, wy: number, activeSkin: Id | Skin = skinId): SkeletonDoc {
  const skin = doc.skins.find(s => s.id === skinId), slot = doc.slots.find(s => s.id === slotId);
  const anim = doc.animations.find(a => a.id === animId);
  const mesh = deformTimelineMesh(doc, skin, slotId, key);
  if (!skin || !slot || !anim || !mesh?.vertices.weighted) throw new Error('Choose a weighted deform attachment.');
  if (!Number.isInteger(vertex) || vertex < 0 || vertex >= mesh.vertices.influences.length
    || !Number.isFinite(wx) || !Number.isFinite(wy) || !Number.isFinite(time) || time < 0)
    throw new Error('Invalid weighted deform point.');
  const influence = mesh.vertices.influences[vertex];
  if (influence.weights.some(w => !Number.isFinite(w) || w < 0)) throw new Error('Vertex weights must be finite and nonnegative.');
  const total = influence.weights.reduce((sum, w) => sum + w, 0);
  if (total < 1e-8) throw new Error('This point has no positive bone weight.');
  const preview = typeof activeSkin === 'string' ? doc.skins.find(s => s.id === activeSkin) ?? skin : activeSkin;
  const pose = poseAt(doc, anim, time, preview);
  const slotBone = doc.bones.findIndex(b => b.id === slot.boneId);
  if (slotBone < 0) throw new Error('Slot bone no longer exists.');
  const offsets = deformAt(anim, skin.name, slot.name, key, mesh, time);
  const world = meshWorldVertices(doc, pose, mesh, pose.world[slotBone], offsets);
  const dx = (wx - world[vertex * 2]) / total, dy = (wy - world[vertex * 2 + 1]) / total;
  let offset = mesh.vertices.influences.slice(0, vertex).reduce((n, v) => n + 2 * v.boneIds.length, 0);
  for (let i = 0; i < influence.boneIds.length; i++, offset += 2) {
    if (influence.weights[i] === 0) continue;
    const index = doc.bones.findIndex(b => b.id === influence.boneIds[i]);
    const bone = pose.world[index];
    if (!bone) throw new Error('An influence bone no longer exists.');
    // A common world-space displacement, converted into each influence's local basis.
    const [x0, y0] = inverseTransformPoint(bone, bone.worldX, bone.worldY);
    const [x1, y1] = inverseTransformPoint(bone, bone.worldX + dx, bone.worldY + dy);
    offsets[offset] += x1 - x0; offsets[offset + 1] += y1 - y0;
  }
  return setDeformKey(doc, animId, skinId, slotId, key, time, offsets);
}
