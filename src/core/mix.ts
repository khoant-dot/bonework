import {
  animationDuration,
  applyAnimation,
  applyDrawOrder,
  poseAt,
  sampleAttachment,
  sampleColor,
  sampleRotate,
  sampleVec2,
} from './animation';
import { lerpColor, type RGBA } from './color';
import { hasConstraintKeyAt } from './constraint-values';
import { applyIkConstraint, ikConstraints, ikStateAt, type IkInfo, type IkPoseValues } from './ik';
import { getIndex } from './lookup';
import { wrapDeg } from './math';
import type { Animation, Bone, BoneTimelines, RotateKey, SkeletonDoc, Skin, Slot, SlotTimelines } from './model';
import { applyPathConstraint, pathConstraints, pathValuesAt, type PathConstraintInfo } from './path-constraint';
import { createSetupPose, updateWorldTransforms, type LocalTransform, type Pose, type SlotState } from './pose';
import { isSlotActive } from './skin-activation';
import { sampleTwoColor } from './two-color';
import {
  applyTransformConstraint,
  transformConstraints,
  transformMixAt,
  type TransformConstraintInfo,
  type TransformMix,
} from './transform-constraint';

export type TrackBlend = 'replace' | 'add';
export type MixMode = 'crossfade' | 'layer' | 'additive';

export interface MixTrackLayer {
  animation: Animation;
  time: number;
  /** 0..1 track influence. */
  alpha: number;
  blend: TrackBlend;
}

export interface AnimationMixRequest {
  mode: MixMode;
  from: Animation;
  fromTime: number;
  to: Animation;
  toTime: number;
  /** 0..1: crossfade progress from `from` to `to`, or Track 1 influence in `layer` / `additive` mode. */
  alpha: number;
  /** Optional extra stacked tracks (Track 2, Track 3, ...) applied after Track 1 in `layer` / `additive` mode. */
  extraLayers?: readonly MixTrackLayer[];
}

export interface MixPreviewSample {
  fromTime: number;
  toTime: number;
  alpha: number;
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
const signum = (v: number): number => (v < 0 ? -1 : v > 0 ? 1 : 0);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Keeps times inside [0, duration], preserving exact `duration` without wrapping to 0 until strictly past it. */
export function playbackTimeInDuration(rawTime: number, duration: number): number {
  if (!Number.isFinite(rawTime) || rawTime <= 0 || !Number.isFinite(duration) || duration <= 0) return 0;
  if (rawTime <= duration) return rawTime;
  const wrapped = rawTime % duration;
  return wrapped === 0 ? 0 : wrapped;
}

/**
 * Computes source time, destination time and blend alpha at `previewTime` seconds into the mix preview.
 * - Crossfade: `from` continues from `fromStartTime + previewTime`, `to` plays from `previewTime`,
 *   and `alpha` ramps linearly over `mixDuration` (instant `1` when `mixDuration <= 0`).
 * - Layer: `from` is Track 0 base, `to` is Track 1 overlay applied with constant `layerInfluence`.
 */
export function mixPreviewSample(
  mode: MixMode,
  from: Animation,
  fromStartTime: number,
  to: Animation,
  previewTime: number,
  mixDuration: number,
  layerInfluence: number,
): MixPreviewSample {
  const t = Number.isFinite(previewTime) && previewTime > 0 ? previewTime : 0;
  const start = Number.isFinite(fromStartTime) && fromStartTime > 0 ? fromStartTime : 0;
  const fromTime = playbackTimeInDuration(start + t, animationDuration(from));
  const toTime = playbackTimeInDuration(t, animationDuration(to));
  const alpha = mode === 'crossfade'
    ? (mixDuration <= 0 ? 1 : clamp01(t / mixDuration))
    : clamp01(layerInfluence);
  return { fromTime, toTime, alpha };
}

function mixScaleIn(base: number, target: number, alpha: number): number {
  if (alpha >= 1) return target;
  const bx = Math.abs(base) * signum(target);
  return bx + (target - bx) * alpha;
}

function mixScaleOut(setup: number, fromValue: number, alphaOut: number): number {
  return setup + (Math.abs(fromValue) * signum(setup) - setup) * alphaOut;
}

function mixScaleAdd(setup: number, current: number, target: number, alpha: number): number {
  if (alpha >= 1) return current + target - setup;
  const sx = signum(target);
  return Math.abs(current) * sx + (target - Math.abs(setup) * sx) * alpha;
}

function sampleRotateForAdd(keys: readonly RotateKey[], time: number): number | null {
  const angle = sampleRotate(keys, time);
  if (angle === null) return null;
  // Matches Spine 3.8 RotateTimeline.apply(MixBlend.add): raw last-key angle on/after final key,
  // wrapped (-180, 180] delta between keys.
  const lastTime = keys[keys.length - 1].time;
  return time >= lastTime ? angle : wrapDeg(angle);
}

function crossfadeBone(
  setup: Bone,
  local: LocalTransform,
  fromTl: BoneTimelines | undefined,
  fromTime: number,
  toTl: BoneTimelines | undefined,
  toTime: number,
  alpha: number,
): void {
  const fromRot = fromTl?.rotate ? sampleRotate(fromTl.rotate, fromTime) : null;
  const toRot = toTl?.rotate ? sampleRotate(toTl.rotate, toTime) : null;
  if (fromRot !== null || toRot !== null) {
    const a = setup.rotation + (fromRot ?? 0);
    const b = setup.rotation + (toRot ?? 0);
    local.rotation = a + wrapDeg(b - a) * alpha;
  }

  const fromTr = fromTl?.translate ? sampleVec2(fromTl.translate, fromTime) : null;
  const toTr = toTl?.translate ? sampleVec2(toTl.translate, toTime) : null;
  if (fromTr !== null || toTr !== null) {
    const ax = setup.x + (fromTr?.x ?? 0), ay = setup.y + (fromTr?.y ?? 0);
    const bx = setup.x + (toTr?.x ?? 0), by = setup.y + (toTr?.y ?? 0);
    local.x = lerp(ax, bx, alpha);
    local.y = lerp(ay, by, alpha);
  }

  const fromSc = fromTl?.scale ? sampleVec2(fromTl.scale, fromTime) : null;
  const toSc = toTl?.scale ? sampleVec2(toTl.scale, toTime) : null;
  if (fromSc !== null && toSc !== null) {
    local.scaleX = mixScaleIn(setup.scaleX * fromSc.x, setup.scaleX * toSc.x, alpha);
    local.scaleY = mixScaleIn(setup.scaleY * fromSc.y, setup.scaleY * toSc.y, alpha);
  } else if (fromSc !== null) {
    local.scaleX = mixScaleOut(setup.scaleX, setup.scaleX * fromSc.x, 1 - alpha);
    local.scaleY = mixScaleOut(setup.scaleY, setup.scaleY * fromSc.y, 1 - alpha);
  } else if (toSc !== null) {
    local.scaleX = mixScaleIn(setup.scaleX, setup.scaleX * toSc.x, alpha);
    local.scaleY = mixScaleIn(setup.scaleY, setup.scaleY * toSc.y, alpha);
  }

  const fromSh = fromTl?.shear ? sampleVec2(fromTl.shear, fromTime) : null;
  const toSh = toTl?.shear ? sampleVec2(toTl.shear, toTime) : null;
  if (fromSh !== null || toSh !== null) {
    const ax = setup.shearX + (fromSh?.x ?? 0), ay = setup.shearY + (fromSh?.y ?? 0);
    const bx = setup.shearX + (toSh?.x ?? 0), by = setup.shearY + (toSh?.y ?? 0);
    local.shearX = lerp(ax, bx, alpha);
    local.shearY = lerp(ay, by, alpha);
  }
}

function crossfadeSlot(
  setup: Slot,
  state: SlotState,
  fromTl: SlotTimelines | undefined,
  fromTime: number,
  toTl: SlotTimelines | undefined,
  toTime: number,
  alpha: number,
): void {
  const fromTwo = sampleTwoColor(fromTl, fromTime);
  const toTwo = sampleTwoColor(toTl, toTime);
  const fromColor: RGBA | null = fromTwo?.light ?? (fromTl?.color ? sampleColor(fromTl.color, fromTime) : null);
  const toColor: RGBA | null = toTwo?.light ?? (toTl?.color ? sampleColor(toTl.color, toTime) : null);
  if (fromColor !== null || toColor !== null) {
    state.color = lerpColor(fromColor ?? setup.color, toColor ?? setup.color, alpha);
  }
  if (setup.darkColor !== null && (fromTwo !== null || toTwo !== null)) {
    const dark = lerpColor(fromTwo?.dark ?? setup.darkColor, toTwo?.dark ?? setup.darkColor, alpha);
    state.darkColor = { r: dark.r, g: dark.g, b: dark.b, a: 1 };
  }
  // Matches Spine 3.8 AnimationState default attachmentThreshold = 0 during crossfade (alpha > 0):
  // destination attachment timeline takes ownership; unkeyed slots return to setup.
  if (toTl?.attachment) {
    const key = sampleAttachment(toTl.attachment, toTime);
    state.attachmentKey = key === undefined ? setup.attachmentName : key;
  } else {
    state.attachmentKey = setup.attachmentName;
  }
}

function layerBone(setup: Bone, local: LocalTransform, toTl: BoneTimelines, toTime: number, alpha: number): void {
  if (toTl.rotate) {
    const angle = sampleRotate(toTl.rotate, toTime);
    if (angle !== null) {
      const target = setup.rotation + angle;
      local.rotation += wrapDeg(target - local.rotation) * alpha;
    }
  }
  if (toTl.translate) {
    const v = sampleVec2(toTl.translate, toTime);
    if (v !== null) {
      local.x = lerp(local.x, setup.x + v.x, alpha);
      local.y = lerp(local.y, setup.y + v.y, alpha);
    }
  }
  if (toTl.scale) {
    const v = sampleVec2(toTl.scale, toTime);
    if (v !== null) {
      local.scaleX = mixScaleIn(local.scaleX, setup.scaleX * v.x, alpha);
      local.scaleY = mixScaleIn(local.scaleY, setup.scaleY * v.y, alpha);
    }
  }
  if (toTl.shear) {
    const v = sampleVec2(toTl.shear, toTime);
    if (v !== null) {
      local.shearX = lerp(local.shearX, setup.shearX + v.x, alpha);
      local.shearY = lerp(local.shearY, setup.shearY + v.y, alpha);
    }
  }
}

function addBone(setup: Bone, local: LocalTransform, toTl: BoneTimelines, toTime: number, alpha: number): void {
  if (toTl.rotate) {
    const angle = sampleRotateForAdd(toTl.rotate, toTime);
    if (angle !== null) local.rotation += angle * alpha;
  }
  if (toTl.translate) {
    const v = sampleVec2(toTl.translate, toTime);
    if (v !== null) {
      local.x += v.x * alpha;
      local.y += v.y * alpha;
    }
  }
  if (toTl.scale) {
    const v = sampleVec2(toTl.scale, toTime);
    if (v !== null) {
      local.scaleX = mixScaleAdd(setup.scaleX, local.scaleX, setup.scaleX * v.x, alpha);
      local.scaleY = mixScaleAdd(setup.scaleY, local.scaleY, setup.scaleY * v.y, alpha);
    }
  }
  if (toTl.shear) {
    const v = sampleVec2(toTl.shear, toTime);
    if (v !== null) {
      local.shearX += v.x * alpha;
      local.shearY += v.y * alpha;
    }
  }
}

function layerSlot(state: SlotState, toTl: SlotTimelines, toTime: number, alpha: number): void {
  if (toTl.color) {
    const color = sampleColor(toTl.color, toTime);
    if (color !== null) state.color = lerpColor(state.color, color, alpha);
  }
  const two = sampleTwoColor(toTl, toTime);
  if (two !== null) {
    state.color = lerpColor(state.color, two.light, alpha);
    if (state.darkColor !== null) {
      const dark = lerpColor(state.darkColor, two.dark, alpha);
      state.darkColor = { r: dark.r, g: dark.g, b: dark.b, a: 1 };
    }
  }
  if (toTl.attachment) {
    const key = sampleAttachment(toTl.attachment, toTime);
    if (key !== undefined) state.attachmentKey = key;
  }
}

function mixedIkState(ik: IkInfo, req: AnimationMixRequest, alpha: number): IkPoseValues {
  const fromState = ikStateAt(ik, req.from, req.fromTime);
  const toHasKey = hasConstraintKeyAt(req.to, 'ik', ik.name, req.toTime);
  const toState = ikStateAt(ik, req.to, req.toTime);
  if (req.mode === 'crossfade') {
    return {
      mix: lerp(fromState.mix, toState.mix, alpha),
      softness: Math.max(0, lerp(fromState.softness, toState.softness, alpha)),
      bendPositive: toHasKey ? toState.bendPositive : ik.bendPositive,
      compress: toHasKey ? toState.compress : ik.compress,
      stretch: toHasKey ? toState.stretch : ik.stretch,
    };
  }
  if (!toHasKey) return fromState;
  return {
    mix: lerp(fromState.mix, toState.mix, alpha),
    softness: Math.max(0, lerp(fromState.softness, toState.softness, alpha)),
    bendPositive: toState.bendPositive,
    compress: toState.compress,
    stretch: toState.stretch,
  };
}

function mixedTransformState(
  info: TransformConstraintInfo,
  req: AnimationMixRequest,
  alpha: number,
): Record<TransformMix, number> {
  const fromMix = transformMixAt(info, req.from, req.fromTime);
  const toHasKey = hasConstraintKeyAt(req.to, 'transform', info.name, req.toTime);
  if (req.mode === 'layer' && !toHasKey) return fromMix;
  const toMix = transformMixAt(info, req.to, req.toTime);
  return {
    rotateMix: lerp(fromMix.rotateMix, toMix.rotateMix, alpha),
    translateMix: lerp(fromMix.translateMix, toMix.translateMix, alpha),
    scaleMix: lerp(fromMix.scaleMix, toMix.scaleMix, alpha),
    shearMix: lerp(fromMix.shearMix, toMix.shearMix, alpha),
  };
}

function mixedPathState(
  info: PathConstraintInfo,
  req: AnimationMixRequest,
  alpha: number,
): ReturnType<typeof pathValuesAt> {
  const fromVal = pathValuesAt(info, req.from, req.fromTime);
  const toVal = pathValuesAt(info, req.to, req.toTime);
  if (req.mode === 'crossfade') {
    return {
      position: lerp(fromVal.position, toVal.position, alpha),
      spacing: lerp(fromVal.spacing, toVal.spacing, alpha),
      rotateMix: lerp(fromVal.rotateMix, toVal.rotateMix, alpha),
      translateMix: lerp(fromVal.translateMix, toVal.translateMix, alpha),
    };
  }
  const hasPos = hasConstraintKeyAt(req.to, 'path', info.name, req.toTime, 'position');
  const hasSpace = hasConstraintKeyAt(req.to, 'path', info.name, req.toTime, 'spacing');
  const hasMix = hasConstraintKeyAt(req.to, 'path', info.name, req.toTime, 'mix');
  return {
    position: hasPos ? lerp(fromVal.position, toVal.position, alpha) : fromVal.position,
    spacing: hasSpace ? lerp(fromVal.spacing, toVal.spacing, alpha) : fromVal.spacing,
    rotateMix: hasMix ? lerp(fromVal.rotateMix, toVal.rotateMix, alpha) : fromVal.rotateMix,
    translateMix: hasMix ? lerp(fromVal.translateMix, toVal.translateMix, alpha) : fromVal.translateMix,
  };
}

function stackedIkState(
  ik: IkInfo,
  base: { animation: Animation; time: number },
  layers: readonly MixTrackLayer[],
): IkPoseValues {
  let state = ikStateAt(ik, base.animation, base.time);
  for (const layer of layers) {
    const alpha = clamp01(layer.alpha);
    if (alpha <= 0 || !hasConstraintKeyAt(layer.animation, 'ik', ik.name, layer.time)) continue;
    const next = ikStateAt(ik, layer.animation, layer.time);
    state = {
      mix: lerp(state.mix, next.mix, alpha),
      softness: Math.max(0, lerp(state.softness, next.softness, alpha)),
      bendPositive: next.bendPositive,
      compress: next.compress,
      stretch: next.stretch,
    };
  }
  return state;
}

function stackedTransformState(
  info: TransformConstraintInfo,
  base: { animation: Animation; time: number },
  layers: readonly MixTrackLayer[],
): Record<TransformMix, number> {
  let state = transformMixAt(info, base.animation, base.time);
  for (const layer of layers) {
    const alpha = clamp01(layer.alpha);
    if (alpha <= 0 || !hasConstraintKeyAt(layer.animation, 'transform', info.name, layer.time)) continue;
    const next = transformMixAt(info, layer.animation, layer.time);
    state = {
      rotateMix: lerp(state.rotateMix, next.rotateMix, alpha),
      translateMix: lerp(state.translateMix, next.translateMix, alpha),
      scaleMix: lerp(state.scaleMix, next.scaleMix, alpha),
      shearMix: lerp(state.shearMix, next.shearMix, alpha),
    };
  }
  return state;
}

function stackedPathState(
  info: PathConstraintInfo,
  base: { animation: Animation; time: number },
  layers: readonly MixTrackLayer[],
): ReturnType<typeof pathValuesAt> {
  let state = pathValuesAt(info, base.animation, base.time);
  for (const layer of layers) {
    const alpha = clamp01(layer.alpha);
    if (alpha <= 0) continue;
    const hasPos = hasConstraintKeyAt(layer.animation, 'path', info.name, layer.time, 'position');
    const hasSpace = hasConstraintKeyAt(layer.animation, 'path', info.name, layer.time, 'spacing');
    const hasMix = hasConstraintKeyAt(layer.animation, 'path', info.name, layer.time, 'mix');
    if (!hasPos && !hasSpace && !hasMix) continue;
    const next = pathValuesAt(info, layer.animation, layer.time);
    state = {
      position: hasPos ? lerp(state.position, next.position, alpha) : state.position,
      spacing: hasSpace ? lerp(state.spacing, next.spacing, alpha) : state.spacing,
      rotateMix: hasMix ? lerp(state.rotateMix, next.rotateMix, alpha) : state.rotateMix,
      translateMix: hasMix ? lerp(state.translateMix, next.translateMix, alpha) : state.translateMix,
    };
  }
  return state;
}

/**
 * Evaluates a Spine 3.8-aligned multi-track pose: Track 0 `base` followed by `layers` in track order,
 * each blended with `replace` (`MixBlend.replace`) or `add` (`MixBlend.add`) without mutating the doc.
 */
export function layeredPoseAt(
  doc: SkeletonDoc,
  base: { animation: Animation; time: number },
  layers: readonly MixTrackLayer[],
  skin: Skin | null = null,
): Pose {
  const activeLayers = layers
    .map(layer => ({ ...layer, alpha: clamp01(layer.alpha) }))
    .filter(layer => layer.alpha > 0);
  if (activeLayers.length === 0) return poseAt(doc, base.animation, base.time, skin);

  const activeSkin = skin ?? doc.skins[0] ?? null;
  const pose = createSetupPose(doc, activeSkin);
  const ix = getIndex(doc);

  applyAnimation(doc, pose, base.animation, base.time);
  for (const layer of activeLayers) {
    for (const [boneId, tl] of Object.entries(layer.animation.bones)) {
      const i = ix.boneIndex.get(boneId);
      if (i === undefined || !pose.activeBones[i]) continue;
      if (layer.blend === 'add') addBone(doc.bones[i], pose.locals[i], tl, layer.time, layer.alpha);
      else layerBone(doc.bones[i], pose.locals[i], tl, layer.time, layer.alpha);
    }
    for (const [slotId, tl] of Object.entries(layer.animation.slots)) {
      const i = ix.slotIndex.get(slotId);
      if (i !== undefined && isSlotActive(doc, pose, i)) layerSlot(pose.slots[i], tl, layer.time, layer.alpha);
    }
    if (layer.animation.drawOrder) applyDrawOrder(ix, pose, layer.animation.drawOrder, layer.time);
  }

  pose.deformContext = { mode: 'stack', base, layers: activeLayers };

  updateWorldTransforms(doc, pose);
  const lastLayer = activeLayers[activeLayers.length - 1];
  const constraints = [
    ...ikConstraints(doc).map(info => ({
      order: info.order,
      apply: () => applyIkConstraint(doc, pose, lastLayer.animation, lastLayer.time, info, activeSkin, stackedIkState(info, base, activeLayers)),
    })),
    ...transformConstraints(doc).map(info => ({
      order: info.order,
      apply: () => applyTransformConstraint(doc, pose, lastLayer.animation, lastLayer.time, info, activeSkin, stackedTransformState(info, base, activeLayers)),
    })),
    ...pathConstraints(doc).map(info => ({
      order: info.order,
      apply: () => {
        if (activeSkin) applyPathConstraint(doc, pose, lastLayer.animation, lastLayer.time, info, activeSkin, stackedPathState(info, base, activeLayers));
      },
    })),
  ];
  constraints.sort((a, b) => a.order - b.order).forEach(c => c.apply());
  return pose;
}

/**
 * Evaluates a Spine 3.8-aligned mixed pose without mutating the document.
 * Supports Crossfade, Replace Layer, Additive Layer (`MixBlend.add`), and multi-track stacks across
 * bone transforms, slot color/two-color/attachment, draw order, mesh/polygon/path deform, and
 * IK/Transform/Path constraints in exported constraint order.
 */
export function mixedPoseAt(doc: SkeletonDoc, req: AnimationMixRequest, skin: Skin | null = null): Pose {
  const alpha = clamp01(req.alpha);
  if (req.mode !== 'crossfade') {
    const layers: MixTrackLayer[] = [
      { animation: req.to, time: req.toTime, alpha, blend: req.mode === 'additive' ? 'add' : 'replace' },
      ...(req.extraLayers ?? []),
    ];
    return layeredPoseAt(doc, { animation: req.from, time: req.fromTime }, layers, skin);
  }
  if (alpha <= 0) return poseAt(doc, req.from, req.fromTime, skin);
  if (alpha >= 1) return poseAt(doc, req.to, req.toTime, skin);

  const activeSkin = skin ?? doc.skins[0] ?? null;
  const pose = createSetupPose(doc, activeSkin);
  const ix = getIndex(doc);

  for (let i = 0; i < doc.bones.length; i++) {
    if (!pose.activeBones[i]) continue;
    const bone = doc.bones[i];
    const fromTl = req.from.bones[bone.id];
    const toTl = req.to.bones[bone.id];
    if (fromTl || toTl) crossfadeBone(bone, pose.locals[i], fromTl, req.fromTime, toTl, req.toTime, alpha);
  }
  for (let i = 0; i < doc.slots.length; i++) {
    if (!isSlotActive(doc, pose, i)) continue;
    const slot = doc.slots[i];
    const fromTl = req.from.slots[slot.id];
    const toTl = req.to.slots[slot.id];
    if (fromTl || toTl) crossfadeSlot(slot, pose.slots[i], fromTl, req.fromTime, toTl, req.toTime, alpha);
  }
  if (req.to.drawOrder) applyDrawOrder(ix, pose, req.to.drawOrder, req.toTime);

  pose.deformContext = {
    mode: 'crossfade',
    from: req.from,
    fromTime: req.fromTime,
    to: req.to,
    toTime: req.toTime,
    alpha,
  };

  updateWorldTransforms(doc, pose);
  const constraints = [
    ...ikConstraints(doc).map(info => ({
      order: info.order,
      apply: () => applyIkConstraint(doc, pose, req.to, req.toTime, info, activeSkin, mixedIkState(info, req, alpha)),
    })),
    ...transformConstraints(doc).map(info => ({
      order: info.order,
      apply: () => applyTransformConstraint(doc, pose, req.to, req.toTime, info, activeSkin, mixedTransformState(info, req, alpha)),
    })),
    ...pathConstraints(doc).map(info => ({
      order: info.order,
      apply: () => {
        if (activeSkin) applyPathConstraint(doc, pose, req.to, req.toTime, info, activeSkin, mixedPathState(info, req, alpha));
      },
    })),
  ];
  constraints.sort((a, b) => a.order - b.order).forEach(c => c.apply());
  return pose;
}
