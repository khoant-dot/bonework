/**
 * Particle emitters. Spine 3.8 has no particles, so an emitter is baked into what Spine does have: one bone and one
 * slot with an image for each particle, and keys that move, turn, scale, tint and show them. The settings stay in the
 * project (`extras.particles`), so an emitter can be changed and baked again; an export holds the baked result only.
 */
import { withNewSlot } from './add-slot';
import { animationDuration, poseAt } from './animation';
import type { RGBA } from './color';
import { removeBoneSubtree } from './hierarchy-management';
import { newId, type Id } from './ids';
import { createBone, createRegion, createSlot, LINEAR, type Animation, type AttachmentKey, type BlendMode, type BoneTimelines,
  type ColorKey, type RotateKey, type SkeletonDoc, type Skin, type SlotTimelines, type Vec2Key } from './model';
import type { BoneWorld, Pose } from './pose';

export interface ParticleSettings {
  count: number;
  /** A loop plays `loopFrames` round and round; a burst is born once, from `start` over `emitFrames`. */
  loop: boolean; loopFrames: number; start: number; emitFrames: number;
  /** Seconds a particle lives. */
  lifeMin: number; lifeMax: number;
  /** Where particles are born, around the bone: a box, or the ellipse inside it. */
  areaWidth: number; areaHeight: number; round: boolean;
  /** Degrees, counted from the x axis of the bone; `spread` is the full width of the cone. */
  angle: number; spread: number;
  /** Pixels a second, and pixels a second squared. Gravity points the same way on screen wherever the bone points. */
  speedMin: number; speedMax: number; gravityX: number; gravityY: number;
  scaleStart: number; scaleEnd: number;
  /** 0 to 1: how much smaller than the others a particle may be. */
  sizeJitter: number;
  /** Degrees a second. `align` turns the image along its way instead. */
  spinMin: number; spinMax: number; randomRotation: boolean; align: boolean;
  colorStart: RGBA; colorEnd: RGBA;
  /** 0 to 1: the part of the life over which a particle appears and disappears. */
  fadeIn: number; fadeOut: number;
  blend: BlendMode;
  /** True: particles move with the bone. False: they stay where they were born, like a trail. */
  follow: boolean;
  seed: number;
}

export interface ParticleImage { name: string; width: number; height: number }
export interface ParticleEmitter {
  id: Id; name: string; animationId: Id; boneId: Id; image: string; width: number; height: number; settings: ParticleSettings;
  /** What the last bake made: the bone that holds the particles, then the bone and the slot of each particle. */
  holderId: Id | null; boneIds: Id[]; slotIds: Id[];
}

export type ParticleSprite = 'dot' | 'spark' | 'smoke' | 'streak';
export type ParticlePreset = 'sparkle' | 'fire' | 'smoke' | 'rain' | 'snow' | 'burst';

const WHITE: RGBA = { r: 1, g: 1, b: 1, a: 1 };
const COMMON: ParticleSettings = {
  count: 12, loop: true, loopFrames: 30, start: 0, emitFrames: 0, lifeMin: 0.5, lifeMax: 0.9, areaWidth: 0, areaHeight: 0, round: false,
  angle: 90, spread: 360, speedMin: 0, speedMax: 0, gravityX: 0, gravityY: 0, scaleStart: 1, scaleEnd: 1, sizeJitter: 0,
  spinMin: 0, spinMax: 0, randomRotation: false, align: false, colorStart: WHITE, colorEnd: WHITE, fadeIn: 0.2, fadeOut: 0.4,
  blend: 'normal', follow: true, seed: 1,
};
/**
 * Starting points. Loops take the length of their animation when they are added, and a particle cannot outlive its
 * loop, so every looping preset is made to look right in a loop of one second.
 */
export const PARTICLE_PRESETS: Record<ParticlePreset, { label: string; sprite: ParticleSprite; settings: ParticleSettings }> = {
  sparkle: { label: 'Sparkle', sprite: 'spark', settings: { ...COMMON, count: 12, lifeMin: 0.4, lifeMax: 0.8, areaWidth: 80, areaHeight: 80, round: true,
    speedMin: 4, speedMax: 16, scaleStart: 0.3, scaleEnd: 1, sizeJitter: 0.5, spinMin: -90, spinMax: 90, randomRotation: true, fadeIn: 0.3, fadeOut: 0.5, blend: 'additive' } },
  fire: { label: 'Fire', sprite: 'dot', settings: { ...COMMON, count: 24, lifeMin: 0.5, lifeMax: 0.9, areaWidth: 30, areaHeight: 6, spread: 30, speedMin: 60, speedMax: 120,
    gravityY: 40, scaleStart: 1.4, scaleEnd: 0.3, sizeJitter: 0.3, colorStart: { r: 1, g: 0.82, b: 0.48, a: 1 }, colorEnd: { r: 1, g: 0.24, b: 0, a: 1 },
    fadeIn: 0.1, fadeOut: 0.6, blend: 'additive' } },
  smoke: { label: 'Smoke', sprite: 'smoke', settings: { ...COMMON, count: 16, lifeMin: 0.7, lifeMax: 0.95, areaWidth: 24, areaHeight: 6, spread: 36, speedMin: 55, speedMax: 95,
    gravityY: 30, scaleStart: 0.7, scaleEnd: 2.3, sizeJitter: 0.3, spinMin: -30, spinMax: 30, randomRotation: true,
    colorStart: { r: 0.78, g: 0.78, b: 0.78, a: 0.75 }, colorEnd: { r: 0.9, g: 0.9, b: 0.9, a: 0.35 }, fadeIn: 0.15, fadeOut: 0.6 } },
  rain: { label: 'Rain', sprite: 'streak', settings: { ...COMMON, count: 40, lifeMin: 0.5, lifeMax: 0.7, areaWidth: 400, areaHeight: 0, angle: 260, spread: 4,
    speedMin: 600, speedMax: 800, align: true, colorStart: { r: 0.8, g: 0.9, b: 1, a: 0.7 }, colorEnd: { r: 0.8, g: 0.9, b: 1, a: 0.7 }, fadeIn: 0.1, fadeOut: 0.1 } },
  snow: { label: 'Snow', sprite: 'dot', settings: { ...COMMON, count: 36, lifeMin: 0.75, lifeMax: 0.95, areaWidth: 400, areaHeight: 260, angle: 270, spread: 40,
    speedMin: 60, speedMax: 120, scaleStart: 0.4, scaleEnd: 0.4, sizeJitter: 0.6, fadeIn: 0.25, fadeOut: 0.35 } },
  burst: { label: 'Burst', sprite: 'spark', settings: { ...COMMON, count: 24, loop: false, lifeMin: 0.4, lifeMax: 0.8, speedMin: 150, speedMax: 300, gravityY: -500,
    scaleStart: 1, scaleEnd: 0.2, sizeJitter: 0.4, randomRotation: true, spinMin: -180, spinMax: 180,
    colorStart: { r: 1, g: 0.91, b: 0.63, a: 1 }, colorEnd: { r: 1, g: 0.48, b: 0, a: 1 }, fadeIn: 0, fadeOut: 0.5, blend: 'additive' } },
};

/** The key every particle image has in its slot. The name of the image is its own, so that the image can change. */
const ATTACHMENT_KEY = 'particle';
const MAX_COUNT = 300, MAX_FRAMES = 100000;
/** How far, in pixels, a straight piece between two keys may leave the curve of a falling particle. */
const CURVE_TOLERANCE = 0.25;
/** A game turns the shorter way between two keys, so two keys are never half a round apart. */
const MAX_TURN = 170, GOLDEN = 0.6180339887498949;
/** Steps that fill a square evenly, point after point (the plastic number, as the golden ratio does for a line). */
const EVEN_X = 0.7548776662466927, EVEN_Y = 0.5698402909980532;

/** The same numbers for the same seed. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const whole = (value: number, min: number, max: number): boolean => Number.isInteger(value) && value >= min && value <= max;

function checked(settings: ParticleSettings): ParticleSettings {
  if (!whole(settings.count, 1, MAX_COUNT)) throw new Error(`Count must be a whole number from 1 to ${MAX_COUNT}.`);
  if (settings.loop && !whole(settings.loopFrames, 2, MAX_FRAMES)) throw new Error('A loop needs at least 2 frames.');
  if (!settings.loop && (!whole(settings.start, 0, MAX_FRAMES) || !whole(settings.emitFrames, 0, MAX_FRAMES)))
    throw new Error('The start frame and the emit frames must be whole numbers, 0 or more.');
  if (!Number.isFinite(settings.lifeMin) || !(settings.lifeMin > 0)) throw new Error('Life must be more than 0 seconds.');
  if (!Number.isFinite(settings.lifeMax) || settings.lifeMax < settings.lifeMin) throw new Error('The longest life cannot be shorter than the shortest.');
  const ranges: [keyof ParticleSettings, string, number, number][] = [
    ['areaWidth', 'Area width', 0, 1e6], ['areaHeight', 'Area height', 0, 1e6], ['angle', 'Angle', -1e6, 1e6], ['spread', 'Spread', 0, 360],
    ['speedMin', 'Speed', -1e6, 1e6], ['speedMax', 'Speed', -1e6, 1e6], ['gravityX', 'Gravity', -1e6, 1e6], ['gravityY', 'Gravity', -1e6, 1e6],
    ['scaleStart', 'Scale', 0, 1e4], ['scaleEnd', 'Scale', 0, 1e4], ['sizeJitter', 'Size variation', 0, 1], ['spinMin', 'Spin', -1e6, 1e6],
    ['spinMax', 'Spin', -1e6, 1e6], ['fadeIn', 'Fade in', 0, 1], ['fadeOut', 'Fade out', 0, 1], ['seed', 'Seed', -2147483648, 4294967295]];
  for (const [field, label, min, max] of ranges) {
    const value = settings[field];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw new Error(`${label} must be a number from ${min} to ${max}.`);
  }
  for (const color of [settings.colorStart, settings.colorEnd])
    if (![color.r, color.g, color.b, color.a].every(v => Number.isFinite(v) && v >= 0 && v <= 1)) throw new Error('Color channels must be between 0 and 1.');
  if (!['normal', 'additive', 'multiply', 'screen'].includes(settings.blend)) throw new Error('Choose a blend mode.');
  return settings;
}

/** A direction or an acceleration of the world, seen from inside a bone. A bone without size leaves it as it is. */
function intoBone(world: BoneWorld, x: number, y: number): [number, number] {
  const det = world.a * world.d - world.b * world.c;
  return Math.abs(det) < 1e-10 ? [x, y] : [(world.d * x - world.b * y) / det, (-world.c * x + world.a * y) / det];
}

/** The emitters whose animation and bone still exist. */
export function particleEmitters(doc: SkeletonDoc): ParticleEmitter[] {
  return (doc.extras.particles ?? []).filter(emitter =>
    doc.animations.some(anim => anim.id === emitter.animationId) && doc.bones.some(bone => bone.id === emitter.boneId));
}

/** The bones of the particles themselves, without the bones that hold them. */
export function particleBoneIds(doc: SkeletonDoc): Set<Id> {
  return new Set(particleEmitters(doc).flatMap(emitter => emitter.boneIds));
}

/** The bones and the slots of all particles: what an emitter keys, and what a hand should leave alone. */
export function particlePartIds(doc: SkeletonDoc): Set<Id> {
  return new Set(particleEmitters(doc).flatMap(emitter => [...emitter.boneIds, ...emitter.slotIds]));
}

/** The emitters that share the animation of `emitter`, without `emitter` itself. */
function siblingsOf(emitters: readonly ParticleEmitter[], emitter: ParticleEmitter): ParticleEmitter[] {
  return emitters.filter(item => item.id !== emitter.id && item.animationId === emitter.animationId);
}

/** The frames an emitter fills, by its settings alone. */
function spanOf(emitter: ParticleEmitter, fps: number): number {
  const s = emitter.settings;
  return s.loop ? s.loopFrames : s.start + s.emitFrames + Math.max(1, Math.round(s.lifeMax * fps));
}

/**
 * How many frames the animation of an emitter is long without that emitter: its keys that are no particles, and what
 * the other emitters in it fill. Their settings count and not their keys, so that the order of baking does not matter.
 */
function framesBeside(doc: SkeletonDoc, emitter: ParticleEmitter, siblings: readonly ParticleEmitter[]): number {
  const animation = doc.animations.find(anim => anim.id === emitter.animationId);
  if (!animation) return 0;
  const own = new Set([emitter, ...siblings].flatMap(item => [...item.boneIds, ...item.slotIds]));
  const rest: Animation = { ...animation, bones: Object.fromEntries(Object.entries(animation.bones).filter(([id]) => !own.has(id))),
    slots: Object.fromEntries(Object.entries(animation.slots).filter(([id]) => !own.has(id))) };
  return Math.max(Math.round(animationDuration(rest) * doc.fps), ...siblings.map(item => spanOf(item, doc.fps)));
}
export function framesBesideParticles(doc: SkeletonDoc, emitter: ParticleEmitter): number {
  return framesBeside(doc, emitter, siblingsOf(particleEmitters(doc), emitter));
}

/**
 * A particle of a loop cannot outlive the loop: its bone would have to be in two places. The frames the longest life
 * is cut to, or null when no life is cut.
 */
export function lifeLimitFrames(settings: ParticleSettings, fps: number): number | null {
  return settings.loop && Math.round(settings.lifeMax * fps) > settings.loopFrames - 1 ? Math.max(1, settings.loopFrames - 1) : null;
}

/** The loop a new emitter gets in an animation of `frames` frames: all of it, or a part that fits a whole number of times. */
export function defaultLoopFrames(frames: number): number {
  if (!(frames >= 2)) return 30;
  if (frames <= 60) return frames;
  for (let part = 60; part >= 20; part--) if (frames % part === 0) return part;
  return frames;
}

function freeName(taken: ReadonlySet<string>, base: string): string {
  let name = base, suffix = 2;
  while (taken.has(name)) name = `${base}_${suffix++}`;
  return name;
}

function withEmitters(doc: SkeletonDoc, emitters: ParticleEmitter[]): SkeletonDoc {
  const { particles: _particles, ...extras } = doc.extras;
  return { ...doc, extras: emitters.length ? { ...extras, particles: emitters } : extras };
}

/** The keys of one particle, by frame. */
interface Tracks { translate: Map<number, [number, number]>; rotate: Map<number, number>; scale: Map<number, number>;
  color: Map<number, RGBA>; attachment: Map<number, string | null> }

function bake(doc: SkeletonDoc, emitter: ParticleEmitter, siblings: readonly ParticleEmitter[], skin: Skin | null | undefined): { doc: SkeletonDoc; emitter: ParticleEmitter } {
  const s = checked(emitter.settings), fps = doc.fps;
  const animation = doc.animations.find(anim => anim.id === emitter.animationId);
  if (!animation) throw new Error('Choose an animation first: particles are keys of an animation.');
  const sourceIndex = doc.bones.findIndex(bone => bone.id === emitter.boneId);
  if (sourceIndex < 0) throw new Error('Choose a bone for the particles.');
  if (emitter.boneId === emitter.holderId || emitter.boneIds.includes(emitter.boneId)) throw new Error('Choose a bone that is not one of the particles.');
  if (!Number.isFinite(fps) || fps <= 0) throw new Error('Frame rate must be positive and finite.');
  if (!emitter.image || !(emitter.width > 0) || !(emitter.height > 0)) throw new Error('Choose an image for the particles.');

  // The bone that holds the particles: under the emitting bone, or under the root when the particles stay behind.
  const parentId = s.follow ? emitter.boneId : doc.bones[0].id;
  let next = doc, holderId = emitter.holderId, oldBones = emitter.boneIds, oldSlots = emitter.slotIds;
  const holder = next.bones.find(bone => bone.id === holderId);
  if (holder && holder.parentId !== parentId) next = removeBoneSubtree(next, holder.id);
  if (!holder || holder.parentId !== parentId) {
    const made = createBone(freeName(new Set(next.bones.map(bone => bone.name)), emitter.name), parentId);
    next = { ...next, bones: [...next.bones, made] };
    holderId = made.id; oldBones = []; oldSlots = [];
  }
  const boneIds: Id[] = [], slotIds: Id[] = [];
  for (let i = 0; i < s.count; i++) {
    const name = `${emitter.name}_${String(i + 1).padStart(2, '0')}`;
    let boneId = oldBones[i], slotId = oldSlots[i];
    if (!boneId || !next.bones.some(bone => bone.id === boneId && bone.parentId === holderId)) {
      const made = createBone(freeName(new Set(next.bones.map(bone => bone.name)), name), holderId!);
      next = { ...next, bones: [...next.bones, made] };
      boneId = made.id; slotId = '';
    }
    if (!slotId || !next.slots.some(slot => slot.id === slotId && slot.boneId === boneId)) {
      const made = createSlot(freeName(new Set(next.slots.map(slot => slot.name)), name), boneId);
      const entry = { slotId: made.id, key: ATTACHMENT_KEY, attachment: createRegion(emitter.image, { width: emitter.width, height: emitter.height }) };
      next = withNewSlot({ ...next, skins: next.skins.map((item, index) => index === 0 ? { ...item, entries: [...item.entries, entry] } : item) }, made);
      slotId = made.id;
    }
    boneIds.push(boneId); slotIds.push(slotId);
  }
  for (const boneId of oldBones.slice(s.count)) if (next.bones.some(bone => bone.id === boneId)) next = removeBoneSubtree(next, boneId);

  // Where the emitting bone and the root are when a particle is born.
  const poses = new Map<number, Pose>();
  const poseAtFrame = (frame: number): Pose => {
    let pose = poses.get(frame);
    if (!pose) { pose = poseAt(doc, animation, frame / fps, skin ?? null); poses.set(frame, pose); }
    return pose;
  };
  // A loop is repeated as often as it fits into what else the animation holds.
  const rounds = s.loop ? Math.max(1, Math.floor(framesBeside(doc, emitter, siblings) / s.loopFrames)) : 1;
  const shared = random(s.seed), firstBirth = shared(), shiftX = shared(), shiftY = shared();
  const fadeTotal = s.fadeIn + s.fadeOut, fadeIn = fadeTotal > 1 ? s.fadeIn / fadeTotal : s.fadeIn, fadeOut = fadeTotal > 1 ? s.fadeOut / fadeTotal : s.fadeOut;
  const sameColor = s.colorStart.r === s.colorEnd.r && s.colorStart.g === s.colorEnd.g && s.colorStart.b === s.colorEnd.b && s.colorStart.a === s.colorEnd.a;
  const colorKeys = !sameColor || fadeIn > 0 || fadeOut > 0, scaleKeys = s.scaleStart !== s.scaleEnd;

  const boneSetup = new Map<Id, { rotation: number; scale: number }>();
  const boneKeys: Record<Id, BoneTimelines> = {}, slotKeys: Record<Id, SlotTimelines> = {};
  for (let i = 0; i < s.count; i++) {
    // Every particle draws all of its numbers in a fixed order, so that one setting never reshuffles the others.
    const next01 = random((Math.imul(s.seed | 0, 0x9E3779B1) ^ Math.imul(i + 1, 0x85EBCA6B)) >>> 0);
    const uBirth = next01(), uLife = next01(), uDirection = next01(), uSpeed = next01(), uSpin = next01(), uTurn = next01(), uSize = next01();
    // Places follow an even pattern: a few particles fill the area as well as many, and a particle keeps its place when more are added.
    const uX = (shiftX + (i + 1) * EVEN_X) % 1, uY = (shiftY + (i + 1) * EVEN_Y) % 1;
    const lifeWanted = Math.max(1, Math.round(lerp(s.lifeMin, s.lifeMax, uLife) * fps));
    const life = s.loop ? Math.min(lifeWanted, s.loopFrames - 1) : lifeWanted;
    // Births follow the golden ratio: evenly spread over the loop for any count, and the same for a particle whatever the count.
    const birth = s.loop ? Math.floor(((firstBirth + i * GOLDEN) % 1) * s.loopFrames) : s.start + Math.round(uBirth * s.emitFrames);
    const wrap = s.loop ? s.loopFrames - birth : Infinity, wraps = life > wrap;

    const pose = poseAtFrame(birth), source = pose.world[sourceIndex], root = pose.world[0];
    let ox: number, oy: number;
    if (s.round) { const turn = 2 * Math.PI * uX, reach = Math.sqrt(uY); ox = s.areaWidth / 2 * reach * Math.cos(turn); oy = s.areaHeight / 2 * reach * Math.sin(turn); }
    else { ox = (uX - 0.5) * s.areaWidth; oy = (uY - 0.5) * s.areaHeight; }
    const direction = (s.angle + (uDirection - 0.5) * s.spread) * Math.PI / 180, speed = lerp(s.speedMin, s.speedMax, uSpeed);
    let vx = speed * Math.cos(direction), vy = speed * Math.sin(direction), gx: number, gy: number;
    if (s.follow) [gx, gy] = intoBone(source, s.gravityX, s.gravityY);
    else {
      // Born in the world: its place, its way and gravity are worked out there, then seen from the root.
      const wx = source.a * ox + source.b * oy + source.worldX - root.worldX, wy = source.c * ox + source.d * oy + source.worldY - root.worldY;
      const dx = source.a * Math.cos(direction) + source.b * Math.sin(direction), dy = source.c * Math.cos(direction) + source.d * Math.sin(direction);
      const length = Math.hypot(dx, dy) || 1;
      [ox, oy] = intoBone(root, wx, wy);
      [vx, vy] = intoBone(root, speed * dx / length, speed * dy / length);
      [gx, gy] = intoBone(root, s.gravityX, s.gravityY);
    }
    const size = 1 - s.sizeJitter * uSize;
    const spin = Math.max(-150 * fps, Math.min(150 * fps, lerp(s.spinMin, s.spinMax, uSpin)));
    boneSetup.set(boneIds[i], { rotation: s.align ? 0 : s.randomRotation ? uTurn * 360 : 0, scale: scaleKeys ? 1 : size * s.scaleStart });

    // The moments of its life that get a key, counted in frames from its birth.
    const moments = (step: number, extra: number[] = []): number[] => {
      const list = new Set<number>([0, life, ...extra.filter(at => at > 0 && at < life)]);
      for (let at = step; at < life; at += step) list.add(at);
      if (wraps) list.add(wrap);
      return [...list].sort((a, b) => a - b);
    };
    // Where a moment lies in the animation. The end of a loop is also its start.
    const framesOf = (moment: number): number[] => {
      const frame = birth + moment;
      const inRound = !s.loop ? [frame] : frame === 0 || frame === s.loopFrames ? [0, s.loopFrames] : [frame > s.loopFrames ? frame - s.loopFrames : frame];
      return Array.from({ length: rounds }, (_, round) => inRound.map(frame => frame + round * (s.loop ? s.loopFrames : 0))).flat();
    };
    const tracks: Tracks = { translate: new Map(), rotate: new Map(), scale: new Map(), color: new Map(), attachment: new Map() };
    const pull = Math.hypot(gx, gy);
    const moveStep = pull < 1e-9 ? life : Math.max(1, Math.floor(Math.sqrt(8 * CURVE_TOLERANCE / pull) * fps));
    for (const moment of moments(moveStep)) {
      const t = moment / fps, place: [number, number] = [ox + vx * t + gx * t * t / 2, oy + vy * t + gy * t * t / 2];
      for (const frame of framesOf(moment)) tracks.translate.set(frame, place);
    }
    if (s.align) {
      // Along its way. The angle goes on from key to key, never jumping by a whole round.
      let before = 0, started = false;
      for (const moment of moments(moveStep)) {
        const t = moment / fps, wayX = vx + gx * t, wayY = vy + gy * t;
        let angle = Math.hypot(wayX, wayY) < 1e-9 ? before : Math.atan2(wayY, wayX) * 180 / Math.PI;
        if (started) angle = before + (((angle - before) % 360) + 540) % 360 - 180;
        before = angle; started = true;
        for (const frame of framesOf(moment)) tracks.rotate.set(frame, angle);
      }
    } else if (spin !== 0) {
      const turnStep = Math.max(1, Math.floor(MAX_TURN / (Math.abs(spin) / fps)));
      for (const moment of moments(turnStep)) for (const frame of framesOf(moment)) tracks.rotate.set(frame, spin * moment / fps);
    }
    if (scaleKeys) for (const moment of moments(life))
      for (const frame of framesOf(moment)) tracks.scale.set(frame, size * lerp(s.scaleStart, s.scaleEnd, moment / life));
    if (colorKeys) {
      const shownFrom = Math.round(fadeIn * life), shownUntil = Math.max(shownFrom, Math.round((1 - fadeOut) * life));
      for (const moment of moments(life, [shownFrom, shownUntil])) {
        const part = moment / life;
        const fade = moment < shownFrom ? moment / shownFrom : moment > shownUntil ? (life - moment) / (life - shownUntil) : 1;
        const color = { r: lerp(s.colorStart.r, s.colorEnd.r, part), g: lerp(s.colorStart.g, s.colorEnd.g, part),
          b: lerp(s.colorStart.b, s.colorEnd.b, part), a: lerp(s.colorStart.a, s.colorEnd.a, part) * fade };
        for (const frame of framesOf(moment)) tracks.color.set(frame, color);
      }
    }
    for (let round = 0; round < rounds; round++) {
      const from = round * (s.loop ? s.loopFrames : 0);
      if (wraps) { tracks.attachment.set(from, ATTACHMENT_KEY); tracks.attachment.set(from + life - wrap, null); tracks.attachment.set(from + birth, ATTACHMENT_KEY); }
      else {
        tracks.attachment.set(from + birth, ATTACHMENT_KEY); tracks.attachment.set(from + birth + life, null);
        // Born on the first frame of the loop: the last frame is that same instant.
        if (s.loop && birth === 0) tracks.attachment.set(from + s.loopFrames, ATTACHMENT_KEY);
      }
    }

    const sorted = <V>(map: Map<number, V>): [number, V][] => [...map].sort((a, b) => a[0] - b[0]);
    const timelines: BoneTimelines = {
      translate: sorted(tracks.translate).map(([frame, [x, y]]): Vec2Key => ({ time: frame / fps, x, y, curve: LINEAR })) };
    if (tracks.rotate.size) timelines.rotate = sorted(tracks.rotate).map(([frame, angle]): RotateKey => ({ time: frame / fps, angle, curve: LINEAR }));
    if (tracks.scale.size) timelines.scale = sorted(tracks.scale).map(([frame, scale]): Vec2Key => ({ time: frame / fps, x: scale, y: scale, curve: LINEAR }));
    boneKeys[boneIds[i]] = timelines;
    const shown: SlotTimelines = { attachment: sorted(tracks.attachment).map(([frame, name]): AttachmentKey => ({ time: frame / fps, name })) };
    if (tracks.color.size) shown.color = sorted(tracks.color).map(([frame, color]): ColorKey => ({ time: frame / fps, color, curve: LINEAR }));
    slotKeys[slotIds[i]] = shown;
  }

  const particleSlots = new Set(slotIds);
  next = {
    ...next,
    bones: next.bones.map(bone => {
      const setup = boneSetup.get(bone.id);
      return setup ? { ...bone, x: 0, y: 0, rotation: setup.rotation, scaleX: setup.scale, scaleY: setup.scale, shearX: 0, shearY: 0 } : bone;
    }),
    slots: next.slots.map(slot => particleSlots.has(slot.id) ? { ...slot, attachmentName: null, blend: s.blend, color: { ...s.colorStart } } : slot),
    skins: next.skins.map((item, index) => index !== 0 ? item : { ...item, entries: item.entries.map(entry =>
      particleSlots.has(entry.slotId) && entry.key === ATTACHMENT_KEY && entry.attachment.type === 'region'
        ? { ...entry, attachment: { ...entry.attachment, name: emitter.image, width: emitter.width, height: emitter.height } } : entry) }),
    animations: next.animations.map(anim => anim.id !== emitter.animationId ? anim
      : { ...anim, bones: { ...anim.bones, ...boneKeys }, slots: { ...anim.slots, ...slotKeys } }),
  };
  return { doc: next, emitter: { ...emitter, holderId, boneIds, slotIds } };
}

/** A new emitter on a bone, baked into an animation. `image` is an image of the project and its size in pixels. */
export function addParticleEmitter(doc: SkeletonDoc, animationId: Id, boneId: Id, image: ParticleImage, settings: ParticleSettings,
  skin?: Skin | null): { doc: SkeletonDoc; emitter: ParticleEmitter } {
  if (!doc.animations.some(anim => anim.id === animationId)) throw new Error('Choose an animation first: particles are keys of an animation.');
  if (!doc.bones.some(bone => bone.id === boneId)) throw new Error('Choose a bone for the particles.');
  const made: ParticleEmitter = { id: newId('p'), name: freeEmitterName(doc), animationId, boneId, image: image.name, width: image.width, height: image.height,
    settings: { ...settings }, holderId: null, boneIds: [], slotIds: [] };
  const next = bakeWithSiblings(doc, [...(doc.extras.particles ?? []), made], made.id, skin);
  return { doc: next, emitter: next.extras.particles!.find(item => item.id === made.id)! };
}

/** A name no emitter, bone or slot has, and that no bone or slot starts with. */
function freeEmitterName(doc: SkeletonDoc): string {
  const taken = (name: string) => (doc.extras.particles ?? []).some(item => item.name === name)
    || [...doc.bones, ...doc.slots].some(item => item.name === name || item.name.startsWith(`${name}_`));
  let name = 'particles', suffix = 2;
  while (taken(name)) name = `particles${suffix++}`;
  return name;
}

/**
 * After an animation was copied (the copy is the last animation): the emitters of the original are copied too, with
 * bones of their own. The copy would otherwise share the particles of the original, and lose them when the emitter
 * of the original changes or goes.
 */
export function copyParticleEmitters(doc: SkeletonDoc, fromAnimationId: Id, skin?: Skin | null): SkeletonDoc {
  const sources = particleEmitters(doc).filter(item => item.animationId === fromAnimationId), copy = doc.animations.at(-1);
  if (!sources.length || !copy || copy.id === fromAnimationId) return doc;
  const shared = new Set(sources.flatMap(item => [...item.boneIds, ...item.slotIds]));
  const without = (map: Record<Id, unknown>) => Object.fromEntries(Object.entries(map).filter(([id]) => !shared.has(id)));
  let next: SkeletonDoc = { ...doc, animations: doc.animations.map(anim => anim.id !== copy.id ? anim
    : { ...anim, bones: without(anim.bones) as Animation['bones'], slots: without(anim.slots) as Animation['slots'] }) };
  for (const source of sources) {
    const made: ParticleEmitter = { ...source, id: newId('p'), name: freeEmitterName(next), animationId: copy.id, settings: { ...source.settings },
      holderId: null, boneIds: [], slotIds: [] };
    next = bakeWithSiblings(next, [...(next.extras.particles ?? []), made], made.id, skin);
  }
  return next;
}

/** After an animation was deleted: the emitters that were in it go, with the bones and slots they made. */
export function dropParticlesWithoutAnimation(doc: SkeletonDoc): SkeletonDoc {
  const emitters = doc.extras.particles ?? [], gone = emitters.filter(item => !doc.animations.some(anim => anim.id === item.animationId));
  if (!gone.length) return doc;
  let next = doc;
  for (const item of gone) for (const boneId of [item.holderId, ...item.boneIds])
    if (boneId && next.bones.some(bone => bone.id === boneId && bone.parentId)) next = removeBoneSubtree(next, boneId);
  return withEmitters(next, emitters.filter(item => !gone.includes(item)));
}

/**
 * Bake the emitter `id` of `emitters`, then the others in its animation: how often they repeat can depend on it.
 * Without `id`, bake the emitters of `animationId`.
 */
function bakeWithSiblings(doc: SkeletonDoc, emitters: readonly ParticleEmitter[], id: Id | null, skin: Skin | null | undefined, animationId?: Id): SkeletonDoc {
  let list = [...emitters], next = doc;
  const target = list.find(item => item.id === id), inAnimation = target?.animationId ?? animationId;
  const alive = (item: ParticleEmitter) => next.animations.some(anim => anim.id === item.animationId) && next.bones.some(bone => bone.id === item.boneId);
  const order = [...(target ? [target] : []), ...list.filter(item => item.id !== id && item.animationId === inAnimation && alive(item))];
  for (const item of order) {
    const current = list.find(other => other.id === item.id)!;
    const baked = bake(next, current, siblingsOf(list.filter(alive), current), skin);
    next = baked.doc; list = list.map(other => other.id === item.id ? baked.emitter : other);
  }
  return withEmitters(next, list);
}

/** Change an emitter and bake it again. Particles that stay keep their bones and slots, so other animations keep their keys. */
export function changeParticleEmitter(doc: SkeletonDoc, id: Id, patch: { settings?: Partial<ParticleSettings>; boneId?: Id; image?: ParticleImage },
  skin?: Skin | null): SkeletonDoc {
  const emitters = doc.extras.particles ?? [], old = emitters.find(item => item.id === id);
  if (!old) throw new Error('Particle emitter no longer exists.');
  const changed: ParticleEmitter = { ...old, ...(patch.boneId ? { boneId: patch.boneId } : {}),
    ...(patch.image ? { image: patch.image.name, width: patch.image.width, height: patch.image.height } : {}),
    settings: { ...old.settings, ...patch.settings } };
  return bakeWithSiblings(doc, emitters.map(item => item.id === id ? changed : item), id, skin);
}

/**
 * True when baking an emitter again would change its particles: the animation got longer or shorter, or the bone of
 * particles that stay behind moves another way than when they were baked.
 */
export function particlesNeedBake(doc: SkeletonDoc, id: Id, skin?: Skin | null): boolean {
  const old = particleEmitters(doc).find(item => item.id === id);
  if (!old) return false;
  const made = (from: SkeletonDoc, emitter: ParticleEmitter): string => {
    const animation = from.animations.find(anim => anim.id === emitter.animationId);
    return JSON.stringify([emitter.boneIds.map(boneId => animation?.bones[boneId]), emitter.slotIds.map(slotId => animation?.slots[slotId]),
      from.bones.filter(bone => bone.id === emitter.holderId || emitter.boneIds.includes(bone.id))]);
  };
  try {
    const baked = bake(doc, old, siblingsOf(particleEmitters(doc), old), skin);
    return made(baked.doc, baked.emitter) !== made(doc, old);
  } catch { return false; }
}

/** Take an emitter away, with the bones, slots, images and keys it made. */
export function removeParticleEmitter(doc: SkeletonDoc, id: Id, skin?: Skin | null): SkeletonDoc {
  const emitters = doc.extras.particles ?? [], old = emitters.find(item => item.id === id);
  if (!old) throw new Error('Particle emitter no longer exists.');
  let next = doc;
  for (const boneId of [old.holderId, ...old.boneIds]) if (boneId && next.bones.some(bone => bone.id === boneId)) next = removeBoneSubtree(next, boneId);
  return bakeWithSiblings(next, emitters.filter(item => item.id !== id), null, skin, old.animationId);
}
