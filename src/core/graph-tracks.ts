import { moveBonePoseKey, moveSlotColorKey, boneGraphValue, setBoneGraphKeyValue, setBoneKeyCurve, setSlotColorKeyCurve, type BoneChannel, type GraphField } from './edit-animation';
import { formatColor, parseColor, WHITE } from './color';
import { constraintTimeline, finite, record, type Raw } from './constraint-values';
import { ikConstraints } from './ik';
import { getIndex } from './lookup';
import { deformAt, deformKeys } from './deform';
import { resolveDeformTarget } from './deform-attachment';
import { pathConstraints, type PathKeyChannel } from './path-constraint';
import { transformConstraints, type TransformMix } from './transform-constraint';
import { BLACK, twoColorKeys } from './two-color';
import { curveToJson, parseCurveJson } from '../io/spine-json/curves';
import { LINEAR, type Animation, type Bone, type Curve, type SkeletonDoc, type Skin, type Slot } from './model';
import type { Id } from './ids';

export type TwoColorField = 'r' | 'g' | 'b' | 'a' | 'darkR' | 'darkG' | 'darkB';

export type GraphTarget =
  | { kind: 'bone'; boneId: Id; channel: BoneChannel; field: GraphField }
  | { kind: 'slot'; slotId: Id; field: 'r' | 'g' | 'b' | 'a' }
  | { kind: 'twoColor'; slotId: Id; field: TwoColorField }
  | { kind: 'ik'; name: string; field: 'mix' | 'softness' }
  | { kind: 'transform'; name: string; field: TransformMix }
  | { kind: 'path'; name: string; channel: PathKeyChannel; field: 'position' | 'spacing' | 'rotateMix' | 'translateMix' }
  | { kind: 'deform'; skinName: string; slotId: Id; attachment: string; coordinate: number };

const TWO_COLOR_FIELDS: readonly { field: TwoColorField; label: string }[] = [
  { field: 'r', label: 'twoColor light r' },
  { field: 'g', label: 'twoColor light g' },
  { field: 'b', label: 'twoColor light b' },
  { field: 'a', label: 'twoColor light a' },
  { field: 'darkR', label: 'twoColor dark r' },
  { field: 'darkG', label: 'twoColor dark g' },
  { field: 'darkB', label: 'twoColor dark b' },
];

export interface GraphTrack { id: string; label: string; target: GraphTarget;
  keys: { time: number; value: number; curve: Curve }[]; min?: number; max?: number }

const boneFields: { field: GraphField; channel: BoneChannel }[] = [
  { field: 'x', channel: 'translate' }, { field: 'y', channel: 'translate' },
  { field: 'rotation', channel: 'rotate' }, { field: 'scaleX', channel: 'scale' },
  { field: 'scaleY', channel: 'scale' }, { field: 'shearX', channel: 'shear' },
  { field: 'shearY', channel: 'shear' },
];

function curve(key: Raw, context: string): Curve {
  try { return parseCurveJson(key, context); } catch { return LINEAR; }
}

function targetTrack(label: string, target: GraphTarget,
  keys: GraphTrack['keys'], bounds?: { min?: number; max?: number }): GraphTrack {
  return { id: JSON.stringify(target), label, target, keys, ...bounds };
}

function deformMesh(doc: SkeletonDoc, skin: Skin, slotId: Id | null, attachmentKey: string | null) {
  if (!slotId || !attachmentKey) return null;
  const target = resolveDeformTarget(doc, skin, slotId, attachmentKey);
  return target ? { attachment: target.mesh, deformSkin: target.skin.name, deformKey: target.key } : null;
}

export function graphDeformVertexCount(doc: SkeletonDoc, skin: Skin, slotId: Id | null,
  attachmentKey: string | null): number {
  const mesh = deformMesh(doc, skin, slotId, attachmentKey)?.attachment;
  return mesh?.type === 'mesh' ? mesh.vertices.weighted ? mesh.vertices.influences.length : mesh.vertices.xy.length / 2 : 0;
}

function appendBoneTracks(result: GraphTrack[], bone: Bone, animation: Animation): void {
  const timelines = animation.bones?.[bone.id];
  for (const { field, channel } of boneFields) {
    const source = timelines?.[channel] ?? [];
    result.push(targetTrack(`${bone.name} / ${field}`, { kind: 'bone', boneId: bone.id, channel, field }, source.map(key => {
      const raw = channel === 'rotate' ? (key as { angle: number }).angle
        : (key as { x: number; y: number })[field === 'x' || field.endsWith('X') ? 'x' : 'y'];
      return { time: key.time, value: boneGraphValue(bone, channel, field, raw), curve: key.curve };
    })));
  }
}

function appendSlotTracks(
  result: GraphTrack[],
  doc: SkeletonDoc,
  slot: Slot,
  animation: Animation,
  skin: Skin | null,
  attachmentKey: string | null,
  deformVertex: number,
): void {
  const colorSource = animation.slots?.[slot.id]?.color ?? [];
  for (const field of ['r', 'g', 'b', 'a'] as const) {
    result.push(targetTrack(`${slot.name} / color ${field}`, { kind: 'slot', slotId: slot.id, field },
      colorSource.map(key => ({ time: key.time, value: key.color[field], curve: key.curve })), { min: 0, max: 1 }));
  }
  const twoKeys = twoColorKeys(animation, slot.id);
  const twoCurves = twoKeys.map(key => curve(key.raw, 'twoColor'));
  for (const { field, label } of TWO_COLOR_FIELDS) {
    result.push(targetTrack(`${slot.name} / ${label}`, { kind: 'twoColor', slotId: slot.id, field },
      twoKeys.map((key, idx) => {
        const value = field === 'darkR' ? key.dark.r : field === 'darkG' ? key.dark.g : field === 'darkB' ? key.dark.b
          : key.light[field];
        return { time: key.time, value, curve: twoCurves[idx] };
      }), { min: 0, max: 1 }));
  }
  const resolved = skin ? deformMesh(doc, skin, slot.id, attachmentKey ?? slot.attachmentName) : null;
  if (resolved?.attachment.type === 'mesh') {
    const mesh = resolved.attachment, vertexCount = graphDeformVertexCount(doc, skin!, slot.id, attachmentKey ?? slot.attachmentName);
    const vertex = Math.max(0, Math.min(vertexCount - 1, deformVertex));
    if (vertexCount > 0) {
      const start = mesh.vertices.weighted
        ? mesh.vertices.influences.slice(0, vertex).reduce((n, influence) => n + influence.boneIds.length * 2, 0)
        : vertex * 2;
      const influenceCount = mesh.vertices.weighted ? mesh.vertices.influences[vertex].boneIds.length : 1;
      const dKeys = deformKeys(animation, resolved.deformSkin, slot.name, resolved.deformKey);
      // Evaluate deformAt and parseCurveJson once per key instead of once per coordinate.
      const sampled = dKeys.map(key => ({
        time: key.time,
        offsets: deformAt(animation, resolved.deformSkin, slot.name, resolved.deformKey, mesh, key.time),
        curve: curve(key as Raw, 'deform'),
      }));
      for (let influence = 0; influence < influenceCount; influence++) for (const axis of ['x', 'y'] as const) {
        const coordinate = start + influence * 2 + (axis === 'y' ? 1 : 0);
        const target: GraphTarget = { kind: 'deform', skinName: resolved.deformSkin, slotId: slot.id,
          attachment: resolved.deformKey, coordinate };
        const label = `${slot.name} / deform vertex ${vertex + 1}${mesh.vertices.weighted ? ` influence ${influence + 1}` : ''} / ${axis}`;
        result.push(targetTrack(label, target, sampled.map(s => ({ time: s.time, value: s.offsets[coordinate], curve: s.curve }))));
      }
    }
  }
}

function appendConstraintTracks(
  result: GraphTrack[],
  doc: SkeletonDoc,
  animation: Animation,
  filter?: { boneNames: ReadonlySet<string>; slotNames: ReadonlySet<string> },
): void {
  const matchesDef = (kind: 'ik' | 'transform' | 'path', name: string): boolean => {
    if (!filter) return true;
    const definition = doc.extras[kind]?.find(item => record(item) && item.name === name);
    if (!record(definition)) return false;
    return (Array.isArray(definition.bones) && definition.bones.some(b => filter.boneNames.has(String(b))))
      || filter.boneNames.has(String(definition.target))
      || filter.slotNames.has(String(definition.target));
  };
  for (const info of ikConstraints(doc)) {
    if (!matchesDef('ik', info.name)) continue;
    const tl = constraintTimeline(animation, 'ik', info.name);
    const curves = tl.map(key => curve(key, `ik.${info.name}`));
    for (const field of ['mix', 'softness'] as const) {
      result.push(targetTrack(`IK ${info.name} / ${field}`, { kind: 'ik', name: info.name, field },
        tl.map((key, idx) => ({ time: finite(key.time, 0),
          value: finite(key[field], field === 'mix' ? 1 : 0), curve: curves[idx] })),
        field === 'mix' ? { min: 0, max: 1 } : { min: 0 }));
    }
  }
  for (const info of transformConstraints(doc)) {
    if (!matchesDef('transform', info.name)) continue;
    const tl = constraintTimeline(animation, 'transform', info.name);
    const curves = tl.map(key => curve(key, `transform.${info.name}`));
    for (const field of ['rotateMix', 'translateMix', 'scaleMix', 'shearMix'] as const) {
      result.push(targetTrack(`Transform ${info.name} / ${field}`, { kind: 'transform', name: info.name, field },
        tl.map((key, idx) => ({ time: finite(key.time, 0),
          value: finite(key[field], info[field]), curve: curves[idx] })), { min: 0, max: 1 }));
    }
  }
  for (const info of pathConstraints(doc)) {
    if (!matchesDef('path', info.name)) continue;
    const byChannel = new Map<PathKeyChannel, { tl: Raw[]; curves: Curve[] }>();
    const channelData = (ch: PathKeyChannel) => {
      let cached = byChannel.get(ch);
      if (!cached) {
        const tl = constraintTimeline(animation, 'path', info.name, ch);
        cached = { tl, curves: tl.map(key => curve(key, `path.${info.name}.${ch}`)) };
        byChannel.set(ch, cached);
      }
      return cached;
    };
    for (const field of ['position', 'spacing', 'rotateMix', 'translateMix'] as const) {
      const channel: PathKeyChannel = field === 'position' || field === 'spacing' ? field : 'mix';
      const { tl, curves } = channelData(channel);
      result.push(targetTrack(`Path ${info.name} / ${field}`, { kind: 'path', name: info.name, channel, field },
        tl.map((key, idx) => ({ time: finite(key.time, 0),
          value: finite(key[field], info[field]), curve: curves[idx] })),
        field.endsWith('Mix') ? { min: 0, max: 1 } : undefined));
    }
  }
}

/** Numeric keyed properties. Continuous keys only; stepped attachment/event/draw-order keys stay in the Dopesheet. */
export function graphTracks(doc: SkeletonDoc, animation: Animation, boneId: Id | null, slotId: Id | null,
  skin: Skin | null = null, attachmentKey: string | null = null, deformVertex = 0): GraphTrack[] {
  const result: GraphTrack[] = [];
  const ix = getIndex(doc);
  const boneIndex = boneId ? ix.boneIndex.get(boneId) : undefined;
  if (boneIndex !== undefined) appendBoneTracks(result, doc.bones[boneIndex], animation);
  const slotIndex = slotId ? ix.slotIndex.get(slotId) : undefined;
  if (slotIndex !== undefined) appendSlotTracks(result, doc, doc.slots[slotIndex], animation, skin, attachmentKey, deformVertex);
  appendConstraintTracks(result, doc, animation);
  return result;
}

/** Edit an existing graph key while preserving its other fields, outgoing curve and unknown JSON metadata. */
export function setGraphTrackKeyValue(doc: SkeletonDoc, animationId: Id, target: GraphTarget,
  time: number, value: number): SkeletonDoc {
  if (!Number.isFinite(value)) throw new Error('Graph value must be finite.');
  if ((target.kind === 'slot' || target.kind === 'twoColor' || ('field' in target && target.field.toLowerCase().includes('mix'))) && (value < 0 || value > 1))
    throw new Error('Graph mix and color values must be between 0 and 1.');
  if (target.kind === 'ik' && target.field === 'softness' && value < 0) throw new Error('IK softness cannot be negative.');
  if (target.kind === 'bone') return setBoneGraphKeyValue(doc, animationId, target.boneId,
    target.channel, time, target.field, value);
  const index = doc.animations.findIndex(a => a.id === animationId);
  if (index < 0) throw new Error('Animation no longer exists.');
  const anim = doc.animations[index];
  let changed: Animation;
  if (target.kind === 'slot') {
    const timeline = anim.slots?.[target.slotId]?.color;
    if (!timeline?.some(key => key.time === time)) throw new Error('Graph key no longer exists.');
    changed = { ...anim, slots: { ...anim.slots, [target.slotId]: { ...anim.slots[target.slotId],
      color: timeline.map(key => key.time === time ? { ...key, color: { ...key.color, [target.field]: value } } : key) } } };
  } else if (target.kind === 'twoColor') {
    const slotTl = anim.slots?.[target.slotId];
    const preserved = record(slotTl?.preserved) ? slotTl.preserved : {};
    const timeline = preserved.twoColor;
    if (!Array.isArray(timeline) || !timeline.some(key => record(key) && Math.abs(finite(key.time, 0) - time) < 1e-8))
      throw new Error('Graph key no longer exists.');
    const safeParse = (raw: unknown, fallback: typeof WHITE) => {
      if (typeof raw !== 'string') return { ...fallback };
      try { return parseColor(raw); } catch { return { ...fallback }; }
    };
    const nextKeys = timeline.map(key => {
      if (!record(key) || Math.abs(finite(key.time, 0) - time) >= 1e-8) return key;
      if (target.field === 'darkR' || target.field === 'darkG' || target.field === 'darkB') {
        const dark = safeParse(key.dark, BLACK);
        const channel = target.field === 'darkR' ? 'r' : target.field === 'darkG' ? 'g' : 'b';
        return { ...key, dark: formatColor({ ...dark, [channel]: value, a: 1 }, false) };
      }
      const light = safeParse(key.light, WHITE);
      return { ...key, light: formatColor({ ...light, [target.field]: value }, true) };
    });
    changed = {
      ...anim,
      slots: {
        ...anim.slots,
        [target.slotId]: { ...slotTl, preserved: { ...preserved, twoColor: nextKeys } },
      },
    };
  } else if (target.kind === 'deform') {
    const slot = doc.slots.find(s => s.id === target.slotId);
    const skin = doc.skins.find(s => s.name === target.skinName);
    const mesh = skin ? deformMesh(doc, skin, target.slotId, target.attachment)?.attachment : null;
    const root = record(anim.preserved.deform) ? anim.preserved.deform : {};
    const bySkin = record(root[target.skinName]) ? root[target.skinName] as Raw : {};
    const bySlot = slot && record(bySkin[slot.name]) ? bySkin[slot.name] as Raw : {};
    const timeline = bySlot[target.attachment];
    const length = mesh?.type === 'mesh' ? mesh.vertices.weighted
      ? mesh.vertices.influences.reduce((n, influence) => n + influence.boneIds.length * 2, 0)
      : mesh.vertices.xy.length : 0;
    if (!slot || !skin || !Array.isArray(timeline) || length <= target.coordinate || target.coordinate < 0
      || !timeline.some(key => record(key) && (key.time === undefined ? 0 : key.time) === time)) throw new Error('Graph deform key no longer exists.');
    const nextKeys = timeline.map(key => {
      if (!record(key) || (key.time === undefined ? 0 : key.time) !== time) return key;
      const vertices = Array<number>(length).fill(0);
      const offset = Number.isInteger(key.offset) ? Number(key.offset) : 0;
      if (Array.isArray(key.vertices)) key.vertices.forEach((entry, i) => {
        if (i + offset >= 0 && i + offset < length && typeof entry === 'number' && Number.isFinite(entry))
          vertices[i + offset] = entry;
      });
      vertices[target.coordinate] = value;
      return { ...key, offset: 0, vertices };
    });
    changed = { ...anim, preserved: { ...anim.preserved, deform: { ...root,
      [target.skinName]: { ...bySkin, [slot.name]: { ...bySlot, [target.attachment]: nextKeys } } } } };
  } else {
    const section = target.kind;
    const root = record(anim.preserved[section]) ? anim.preserved[section] : {};
    const byName = Object.hasOwn(root, target.name) ? root[target.name] : undefined;
    const channel = target.kind === 'path' ? target.channel : null;
    const timeline = channel ? (record(byName) && Object.hasOwn(byName, channel) ? byName[channel] : undefined) : byName;
    if (!Array.isArray(timeline) || !timeline.some(key => record(key) && finite(key.time, 0) === time))
      throw new Error('Graph key no longer exists.');
    const nextKeys = timeline.map(key => record(key) && finite(key.time, 0) === time ? { ...key, [target.field]: value } : key);
    const nextName = channel ? { ...(record(byName) ? byName : {}), [channel]: nextKeys } : nextKeys;
    changed = { ...anim, preserved: { ...anim.preserved, [section]: { ...root, [target.name]: nextName } } };
  }
  const animations = doc.animations.slice(); animations[index] = changed;
  return { ...doc, animations };
}

/** Curves follow the current bone/slot selection, including constraints affecting those bones (O(N) single pass). */
export function graphTracksForSelection(doc: SkeletonDoc, animation: Animation, boneIds: readonly Id[],
  slotId: Id | null, skin: Skin | null, attachmentKey: string | null, vertex = 0): GraphTrack[] {
  const ix = getIndex(doc);
  const selected = new Set(boneIds);
  const boneNames = new Set<string>();
  const slots: Slot[] = [];
  const slotNames = new Set<string>();
  for (const s of doc.slots) {
    if (s.id === slotId || selected.has(s.boneId)) {
      slots.push(s);
      slotNames.add(s.name);
    }
  }
  if (!selected.size && !slots.length) return [];
  const result: GraphTrack[] = [];
  for (const id of selected) {
    const boneIndex = ix.boneIndex.get(id);
    if (boneIndex === undefined) continue;
    const bone = doc.bones[boneIndex];
    boneNames.add(bone.name);
    appendBoneTracks(result, bone, animation);
  }
  for (const slot of slots) {
    appendSlotTracks(result, doc, slot, animation, skin,
      slot.id === slotId ? attachmentKey ?? slot.attachmentName : slot.attachmentName, vertex);
  }
  appendConstraintTracks(result, doc, animation, { boneNames, slotNames });
  return result;
}

/** Spine 3.8 stores one outgoing easing curve per timeline key (paired axes share it). */
export function setGraphTrackKeyCurve(doc: SkeletonDoc, animationId: Id, target: GraphTarget,
  time: number, nextCurve: Curve): SkeletonDoc {
  if (nextCurve.type === 'bezier' && (![nextCurve.cx1, nextCurve.cy1, nextCurve.cx2, nextCurve.cy2].every(Number.isFinite)
    || nextCurve.cx1 < 0 || nextCurve.cx2 > 1 || nextCurve.cx1 > nextCurve.cx2))
    throw new Error('Bézier X handles must be ordered between 0 and 1; all values must be finite.');
  if (target.kind === 'bone') return setBoneKeyCurve(doc, animationId, target.boneId, target.channel, time, nextCurve);
  if (target.kind === 'slot') return setSlotColorKeyCurve(doc, animationId, target.slotId, time, nextCurve);
  const index = doc.animations.findIndex(a => a.id === animationId);
  if (index < 0) throw new Error('Animation no longer exists.');
  const animation = doc.animations[index];
  const replace = (timeline: unknown): Raw[] => {
    if (!Array.isArray(timeline) || !timeline.some(key => record(key) && finite(key.time, 0) === time))
      throw new Error('Graph key no longer exists.');
    return timeline.map(key => {
      if (!record(key) || finite(key.time, 0) !== time) return key;
      const clean = { ...key }; for (const field of ['curve', 'c2', 'c3', 'c4']) delete clean[field];
      return { ...clean, ...curveToJson(nextCurve) };
    });
  };
  if (target.kind === 'twoColor') {
    const slotTl = animation.slots?.[target.slotId];
    const preservedSlot = record(slotTl?.preserved) ? slotTl.preserved : {};
    const nextKeys = replace(preservedSlot.twoColor);
    const animations = doc.animations.slice();
    animations[index] = {
      ...animation,
      slots: {
        ...animation.slots,
        [target.slotId]: { ...slotTl, preserved: { ...preservedSlot, twoColor: nextKeys } },
      },
    };
    return { ...doc, animations };
  }
  let preserved: Raw;
  if (target.kind === 'deform') {
    const slot = doc.slots.find(s => s.id === target.slotId);
    if (!slot) throw new Error('Slot no longer exists.');
    const root = record(animation.preserved.deform) ? animation.preserved.deform : {};
    const bySkin = record(root[target.skinName]) ? root[target.skinName] as Raw : {};
    const bySlot = record(bySkin[slot.name]) ? bySkin[slot.name] as Raw : {};
    preserved = { ...animation.preserved, deform: { ...root, [target.skinName]: { ...bySkin,
      [slot.name]: { ...bySlot, [target.attachment]: replace(bySlot[target.attachment]) } } } };
  } else {
    const root = record(animation.preserved[target.kind]) ? animation.preserved[target.kind] as Raw : {};
    const byName = root[target.name];
    const channel = target.kind === 'path' ? target.channel : null;
    const value = channel ? { ...(record(byName) ? byName : {}),
      [channel]: replace(record(byName) ? byName[channel] : undefined) } : replace(byName);
    preserved = { ...animation.preserved, [target.kind]: { ...root, [target.name]: value } };
  }
  const animations = doc.animations.slice(); animations[index] = { ...animation, preserved };
  return { ...doc, animations };
}

/** Move the whole timeline key: paired axes, color components and deform coordinates stay together. */
export function moveGraphTrackKey(doc: SkeletonDoc, animationId: Id, target: GraphTarget,
  fromTime: number, toTime: number): SkeletonDoc {
  if (![fromTime, toTime].every(time => Number.isFinite(time) && time >= 0))
    throw new Error('Key time must be finite and nonnegative.');
  if (target.kind === 'bone') return moveBonePoseKey(doc, animationId, target.boneId, target.channel, fromTime, toTime);
  if (target.kind === 'slot') return moveSlotColorKey(doc, animationId, target.slotId, fromTime, toTime);
  const index = doc.animations.findIndex(a => a.id === animationId);
  if (index < 0) throw new Error('Animation no longer exists.');
  const animation = doc.animations[index];
  const timeOf = (key: Raw) => key.time === undefined ? 0 : key.time as number;
  const move = (timeline: unknown): Raw[] => {
    if (!Array.isArray(timeline)) throw new Error('Graph key no longer exists.');
    if (!timeline.every(key => record(key) && (key.time === undefined || (typeof key.time === 'number' && Number.isFinite(key.time) && key.time >= 0))))
      throw new Error('Graph timeline contains an invalid key time.');
    const keys = timeline as Raw[], at = keys.findIndex(key => Math.abs(timeOf(key) - fromTime) < 1e-8);
    if (at < 0) throw new Error('Graph key no longer exists.');
    if (Math.abs(fromTime - toTime) < 1e-8) return keys;
    if (keys.some((key, i) => i !== at && Math.abs(timeOf(key) - toTime) < 1e-8))
      throw new Error('A key already exists at that frame.');
    return keys.map((key, i) => i === at ? { ...key, time: toTime } : key).sort((a, b) => timeOf(a) - timeOf(b));
  };
  if (target.kind === 'twoColor') {
    const slotTl = animation.slots?.[target.slotId];
    const preservedSlot = record(slotTl?.preserved) ? slotTl.preserved : {};
    const nextKeys = move(preservedSlot.twoColor);
    if (Math.abs(fromTime - toTime) < 1e-8) return doc;
    const animations = doc.animations.slice();
    animations[index] = {
      ...animation,
      slots: {
        ...animation.slots,
        [target.slotId]: { ...slotTl, preserved: { ...preservedSlot, twoColor: nextKeys } },
      },
    };
    return { ...doc, animations };
  }
  let preserved: Raw;
  if (target.kind === 'deform') {
    const slot = doc.slots.find(s => s.id === target.slotId);
    if (!slot) throw new Error('Slot no longer exists.');
    const root = record(animation.preserved.deform) ? animation.preserved.deform : {};
    const bySkin = record(root[target.skinName]) ? root[target.skinName] as Raw : {};
    const bySlot = record(bySkin[slot.name]) ? bySkin[slot.name] as Raw : {};
    preserved = { ...animation.preserved, deform: { ...root, [target.skinName]: { ...bySkin,
      [slot.name]: { ...bySlot, [target.attachment]: move(bySlot[target.attachment]) } } } };
  } else {
    const root = record(animation.preserved[target.kind]) ? animation.preserved[target.kind] as Raw : {};
    const byName = root[target.name];
    const channel = target.kind === 'path' ? target.channel : null;
    const value = channel ? { ...(record(byName) ? byName : {}),
      [channel]: move(record(byName) ? byName[channel] : undefined) } : move(byName);
    preserved = { ...animation.preserved, [target.kind]: { ...root, [target.name]: value } };
  }
  if (Math.abs(fromTime - toTime) < 1e-8) return doc;
  const animations = doc.animations.slice(); animations[index] = { ...animation, preserved };
  return { ...doc, animations };
}
/** One atomic group edit. Fields sharing a Spine key retain a single shared time. */
export function moveGraphKeys(doc: SkeletonDoc, animationId: Id,
  changes: readonly { target: GraphTarget; fromTime: number; toTime: number; value: number }[]): SkeletonDoc {
  if (!changes.length) return doc;
  const animationIndex = doc.animations.findIndex(a => a.id === animationId);
  if (animationIndex < 0) throw new Error('Animation no longer exists.');
  const animation = doc.animations[animationIndex];
  const pathFor = (target: GraphTarget): string[] => {
    if (target.kind === 'bone') return ['bones', target.boneId, target.channel];
    if (target.kind === 'slot') return ['slots', target.slotId, 'color'];
    if (target.kind === 'twoColor') return ['slots', target.slotId, 'preserved', 'twoColor'];
    if (target.kind === 'deform') {
      const slot = doc.slots.find(s => s.id === target.slotId);
      if (!slot) throw new Error('Slot no longer exists.');
      return ['preserved', 'deform', target.skinName, slot.name, target.attachment];
    }
    return target.kind === 'path' ? ['preserved', 'path', target.name, target.channel]
      : ['preserved', target.kind, target.name];
  };
  const atPath = (value: unknown, path: readonly string[]): unknown => {
    let current = value;
    for (const part of path) current = record(current) && Object.hasOwn(current, part) ? current[part] : undefined;
    return current;
  };
  const timeOf = (key: Raw) => key.time === undefined ? 0 : key.time as number;
  const plans = new Map<string, { path: string[]; keys: Raw[]; moves: Map<number, number> }>();
  const canonicalChanges: typeof changes[number][] = [];
  for (const change of changes) {
    if (![change.fromTime, change.toTime].every(time => Number.isFinite(time) && time >= 0))
      throw new Error('Key time must be finite and nonnegative.');
    const path = pathFor(change.target), identity = JSON.stringify(path);
    let plan = plans.get(identity);
    if (!plan) {
      const timeline = atPath(animation, path);
      if (!Array.isArray(timeline)) throw new Error('Graph key no longer exists.');
      if (!timeline.every(key => record(key) && (key.time === undefined || (typeof key.time === 'number' && Number.isFinite(key.time) && key.time >= 0))))
        throw new Error('Graph timeline contains an invalid key time.');
      plan = { path, keys: timeline as Raw[], moves: new Map() }; plans.set(identity, plan);
    }
    const index = plan.keys.findIndex(key => Math.abs(timeOf(key) - change.fromTime) < 1e-8);
    if (index < 0) throw new Error('Graph key no longer exists.');
    const previous = plan.moves.get(index);
    if (previous !== undefined && Math.abs(previous - change.toTime) >= 1e-8)
      throw new Error('Fields sharing a key must move to the same frame.');
    plan.moves.set(index, change.toTime);
    canonicalChanges.push({ ...change, fromTime: timeOf(plan.keys[index]) });
  }
  // Validate final positions together, rather than rejecting a neighbor that is also moving away.
  for (const plan of plans.values()) {
    const times = plan.keys.map((key, index) => plan.moves.get(index) ?? timeOf(key)).sort((a, b) => a - b);
    if (times.some((time, index) => index > 0 && Math.abs(time - times[index - 1]) < 1e-8))
      throw new Error('A key already exists at that frame.');
  }
  let changed = doc;
  for (const change of canonicalChanges)
    changed = setGraphTrackKeyValue(changed, animationId, change.target, change.fromTime, change.value);
  const replacePath = (value: unknown, path: readonly string[], replacement: unknown): unknown => {
    if (!path.length) return replacement;
    if (!record(value)) throw new Error('Graph timeline no longer exists.');
    const [head, ...tail] = path;
    return { ...value, [head]: replacePath(value[head], tail, replacement) };
  };
  let result: unknown = changed.animations[animationIndex];
  for (const plan of plans.values()) {
    const keys = atPath(result, plan.path) as Raw[];
    const moved = keys.map((key, index) => {
      const nextTime = plan.moves.get(index);
      return nextTime === undefined || Math.abs(nextTime - timeOf(key)) < 1e-8 ? key : { ...key, time: nextTime };
    }).sort((a, b) => timeOf(a) - timeOf(b));
    result = replacePath(result, plan.path, moved);
  }
  const animations = changed.animations.slice(); animations[animationIndex] = result as Animation;
  return { ...changed, animations };
}
