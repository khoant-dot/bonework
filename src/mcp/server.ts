import { readFile } from 'node:fs/promises';
import { basename, extname, resolve } from 'node:path';
import { createNodeFs } from '../cli/node-fs';
import { animationDuration } from '../core/animation';
import { renameAnimation } from '../core/animation-management';
import { parseColor } from '../core/color';
import { addAnimation, setBoneKeyCurve, setBonePoseKey, type BoneChannel } from '../core/edit-animation';
import { addImageSlot, changeRegion } from '../core/edit-attachments';
import { convertRegionToMesh } from '../core/edit-mesh';
import { generateMeshVertices, populateMeshGrid, replaceMeshUvHull } from '../core/mesh-authoring';
import { DEFAULT_TRACE_OPTIONS, traceAlpha } from '../core/mesh-trace';
import { autoWeightChainMesh, autoWeightMesh, pruneMeshWeights, smoothMeshWeights } from '../core/mesh-weights';
import {
  LINEAR, STEPPED, createBone, createDoc, imageNameOf,
  type Bone, type Curve, type SkeletonDoc,
} from '../core/model';
import { createSetupPose, inverseTransformPoint, updateWorldTransforms } from '../core/pose';
import { DEFAULT_EXPORT_SETTINGS, exportSkeleton } from '../io/export';
import { loadSpineSkeletonFromJson } from '../io/load-spine';
import { dirnamePath, joinPath, toPosix } from '../io/path';
import { decodePng } from '../io/png';
import { createProject, openProject, saveProject, type ProjectFile } from '../io/project';
import { readSpineJson } from '../io/spine-json/read';
import { validateForExport } from '../io/validate';
import { importNativeSpine38Project } from '../main/spine-native-38';
import pkg from '../../package.json';

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const fs = createNodeFs();

function reqStr(args: Record<string, unknown>, key: string): string {
  const v = args[key];
  if (typeof v !== 'string' || !v.trim()) throw new Error(`Missing required string argument '${key}'.`);
  return v;
}

function optNum(args: Record<string, unknown>, key: string, fallback: number): number {
  const v = args[key];
  if (v === undefined || v === null) return fallback;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`Argument '${key}' must be a finite number.`);
  return v;
}

function findBoneByName(doc: SkeletonDoc, name: string): Bone {
  const bone = doc.bones.find(b => b.name === name);
  if (!bone) throw new Error(`Bone '${name}' not found. Available: ${doc.bones.map(b => b.name).join(', ')}`);
  return bone;
}

function findSlotByName(doc: SkeletonDoc, name: string) {
  const slot = doc.slots.find(s => s.name === name);
  if (!slot) throw new Error(`Slot '${name}' not found. Available: ${doc.slots.map(s => s.name).join(', ')}`);
  return slot;
}

function findSkin(doc: SkeletonDoc, name?: string) {
  const skin = name ? doc.skins.find(s => s.name === name) : doc.skins[0];
  if (!skin) throw new Error(`Skin '${name ?? 'default'}' not found.`);
  return skin;
}

function parseCurve(raw: unknown): Curve {
  if (raw === undefined || raw === null || raw === 'linear') return LINEAR;
  if (raw === 'stepped') return STEPPED;
  if (Array.isArray(raw) && raw.length === 4 && raw.every(n => typeof n === 'number' && Number.isFinite(n))) {
    return { type: 'bezier', cx1: raw[0], cy1: raw[1], cx2: raw[2], cy2: raw[3] };
  }
  throw new Error(`Invalid curve '${JSON.stringify(raw)}'. Use 'linear', 'stepped', or [cx1, cy1, cx2, cy2].`);
}

async function openBoneworkProject(projectPath: string): Promise<{ abs: string; project: ProjectFile; images: Map<string, Uint8Array> }> {
  const abs = toPosix(resolve(projectPath));
  const { project, imagesDir, imageNames } = await openProject(fs, abs);
  const images = new Map<string, Uint8Array>();
  for (const name of imageNames) {
    try {
      images.set(name, await fs.readBytes(joinPath(imagesDir, `${name}.png`)));
    } catch {
      // Skip unreadable optional image files.
    }
  }
  return { abs, project, images };
}

async function persistProject(abs: string, project: ProjectFile, images: Map<string, Uint8Array>): Promise<void> {
  await saveProject(fs, abs, project, images);
}

const TOOLS: ToolDef[] = [
  {
    name: 'bonework_create_project',
    description: 'Create a new empty .bonework project file on disk with a root bone and default skin.',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Absolute path to the .bonework file to create.' },
        fps: { type: 'number', description: 'Frames per second (default 30).' },
      },
      required: ['projectPath'],
    },
  },
  {
    name: 'bonework_inspect_project',
    description: 'Inspect a .bonework, Spine 3.8 .spine, or Spine 3.8 .json file: bones (with world transforms), slots, attachments/meshes, animations, and export validation.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute path to a .bonework, Spine 3.8 .spine, or Spine 3.8 .json file.' },
      },
      required: ['path'],
    },
  },
  {
    name: 'bonework_import_spine',
    description: 'Natively import a Spine 3.8 .spine project without needing Spine CLI installed, and save it as a .bonework project along with its PNG images.',
    inputSchema: {
      type: 'object',
      properties: {
        spinePath: { type: 'string', description: 'Absolute path to the source Spine 3.8 .spine file.' },
        outputPath: { type: 'string', description: 'Absolute path to the destination .bonework file to write.' },
        skeleton: { type: 'string', description: 'Optional skeleton name to pick when the .spine file contains multiple skeletons (defaults to first skeleton).' },
      },
      required: ['spinePath', 'outputPath'],
    },
  },
  {
    name: 'bonework_add_bone',
    description: 'Add a bone to a .bonework project using either local coordinates (x, y, rotation, length) or world endpoints (worldStart, worldEnd).',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Absolute path to the .bonework file.' },
        name: { type: 'string', description: 'Unique bone name.' },
        parent: { type: 'string', description: 'Parent bone name (default "root").' },
        x: { type: 'number', description: 'Local X relative to parent (ignored if worldStart is provided).' },
        y: { type: 'number', description: 'Local Y relative to parent (ignored if worldStart is provided).' },
        rotation: { type: 'number', description: 'Local rotation in degrees (ignored if worldStart/worldEnd are provided).' },
        length: { type: 'number', description: 'Bone length in setup units (ignored if worldStart/worldEnd are provided).' },
        worldStart: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: 'Optional [x, y] world start position.' },
        worldEnd: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: 'Optional [x, y] world tip position.' },
        color: { type: 'string', description: 'Optional RGBA hex bone color (e.g. "9fcceaff").' },
      },
      required: ['projectPath', 'name'],
    },
  },
  {
    name: 'bonework_import_image',
    description: 'Import a PNG image into a .bonework project, copy it into the project images folder, and attach it as a visible region slot on a bone.',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Absolute path to the .bonework file.' },
        imagePath: { type: 'string', description: 'Absolute path to the source PNG image.' },
        bone: { type: 'string', description: 'Bone name to attach the slot to (default "root").' },
        slotName: { type: 'string', description: 'Slot & attachment name (defaults to image basename without extension).' },
        x: { type: 'number', description: 'Local X offset of the region attachment (default 0).' },
        y: { type: 'number', description: 'Local Y offset of the region attachment (default 0).' },
        rotation: { type: 'number', description: 'Local rotation in degrees (default 0).' },
        scaleX: { type: 'number', description: 'Local scale X (default 1).' },
        scaleY: { type: 'number', description: 'Local scale Y (default 1).' },
      },
      required: ['projectPath', 'imagePath'],
    },
  },
  {
    name: 'bonework_trace_and_mesh',
    description: 'Convert a region attachment into an alpha-traced mesh and optionally subdivide triangles to add interior vertices for smooth bending.',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Absolute path to the .bonework file.' },
        slot: { type: 'string', description: 'Slot name.' },
        attachment: { type: 'string', description: 'Attachment key name (defaults to slot active attachment).' },
        skin: { type: 'string', description: 'Skin name (default "default").' },
        threshold: { type: 'number', description: 'Alpha cutoff 1..255 (default 8).' },
        tolerance: { type: 'number', description: 'Outline simplification tolerance 0..32 (default 3).' },
        padding: { type: 'number', description: 'Outline pixel padding 0..32 (default 2).' },
        maxVertices: { type: 'number', description: 'Maximum hull vertices 4..512 (default 64).' },
        gridSpacing: { type: 'number', description: 'Regular Delaunay interior grid spacing in pixels (recommended, e.g. 48..72; overrides subdivide).' },
        subdivide: { type: 'number', description: 'Legacy triangle-centroid subdivision passes 0..3 (default 0 when gridSpacing is used).' },
      },
      required: ['projectPath', 'slot'],
    },
  },
  {
    name: 'bonework_auto_weight',
    description: 'Bind and auto-weight a mesh attachment across a list of bones, with optional Laplacian weight smoothing and pruning.',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Absolute path to the .bonework file.' },
        slot: { type: 'string', description: 'Slot name.' },
        attachment: { type: 'string', description: 'Attachment key name (defaults to slot active attachment).' },
        skin: { type: 'string', description: 'Skin name (default "default").' },
        bones: { type: 'array', items: { type: 'string' }, description: 'Ordered bone names to bind and auto-weight.' },
        mode: { type: 'string', enum: ['auto', 'chain', 'distance'], description: 'Weighting mode: "chain" uses smooth arc-length Gaussian weights along bone chains (hair/tail/cape), "distance" uses inverse-cube distance, "auto" detects chains automatically.' },
        falloffScale: { type: 'number', description: 'Gaussian falloff scale for chain mode (default 0.85; higher = softer transitions).' },
        smoothPasses: { type: 'number', description: 'Number of smoothing passes 0..10 (default 2).' },
        smoothAmount: { type: 'number', description: 'Smoothing blend strength (0, 1] per pass (default 0.5).' },
        pruneThreshold: { type: 'number', description: 'Drop weights under this threshold [0, 1) (default 0.02).' },
      },
      required: ['projectPath', 'slot', 'bones'],
    },
  },
  {
    name: 'bonework_add_animation',
    description: 'Create a named animation in a .bonework project (returns existing animation if it already exists).',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Absolute path to the .bonework file.' },
        name: { type: 'string', description: 'Animation name (e.g. "idle", "wind_sway", "run").' },
      },
      required: ['projectPath', 'name'],
    },
  },
  {
    name: 'bonework_key_bone',
    description: 'Set one or more setup-relative keyframes (rotate, translate, scale, shear) with optional Spine Bézier curves on a bone in an animation.',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Absolute path to the .bonework file.' },
        animation: { type: 'string', description: 'Animation name.' },
        bone: { type: 'string', description: 'Bone name.' },
        channel: { type: 'string', enum: ['rotate', 'translate', 'scale', 'shear'], description: 'Channel to key.' },
        keys: {
          type: 'array',
          description: 'List of keyframes to set (values are setup-relative deltas for rotate/translate/shear, or multipliers for scale).',
          items: {
            type: 'object',
            properties: {
              time: { type: 'number', description: 'Key time in seconds (or use frame).' },
              frame: { type: 'number', description: 'Key frame number (converted via doc.fps when time is omitted).' },
              angle: { type: 'number', description: 'Setup-relative angle delta in degrees (for rotate).' },
              x: { type: 'number', description: 'Setup-relative x delta (translate/shear) or x multiplier (scale).' },
              y: { type: 'number', description: 'Setup-relative y delta (translate/shear) or y multiplier (scale).' },
              curve: { description: 'Outgoing curve: "linear", "stepped", or [cx1, cy1, cx2, cy2].' },
            },
          },
        },
      },
      required: ['projectPath', 'animation', 'bone', 'channel', 'keys'],
    },
  },
  {
    name: 'bonework_export_spine38',
    description: 'Export a .bonework project to a Unity / Spine 3.8 runtime bundle (.json, .atlas.txt/.atlas, and PNG pages).',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Absolute path to the .bonework file.' },
        outputDir: { type: 'string', description: 'Directory to write the exported Spine 3.8 files into.' },
        name: { type: 'string', description: 'Export base name (defaults to project filename).' },
        pma: { type: 'boolean', description: 'Premultiply alpha for Unity PMA (default true).' },
        scale: { type: 'number', description: 'Export scale (default 1).' },
      },
      required: ['projectPath', 'outputDir'],
    },
  },
  {
    name: 'bonework_validate',
    description: 'Validate a .bonework project for Spine 3.8 / Unity export readiness.',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Absolute path to the .bonework file.' },
      },
      required: ['projectPath'],
    },
  },
];

async function handleTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case 'bonework_create_project': {
      const abs = toPosix(resolve(reqStr(args, 'projectPath')));
      const doc = createDoc();
      doc.fps = optNum(args, 'fps', 30);
      const project = createProject(doc);
      await persistProject(abs, project, new Map());
      return { ok: true, projectPath: abs, fps: doc.fps, bones: doc.bones.map(b => b.name) };
    }

    case 'bonework_inspect_project': {
      const rawTarget = resolve(reqStr(args, 'path'));
      const target = toPosix(rawTarget);
      let doc: SkeletonDoc;
      let warnings: string[] = [];
      let imageNames: string[] = [];
      if (target.toLowerCase().endsWith('.json')) {
        const res = readSpineJson(await readFile(rawTarget, 'utf8'));
        doc = res.doc;
        warnings = res.warnings;
      } else if (target.toLowerCase().endsWith('.spine')) {
        const imported = await importNativeSpine38Project(rawTarget);
        const entry = imported.skeletons[0];
        const contextPath = joinPath(dirnamePath(target), `${entry.name}.json`);
        const loaded = await loadSpineSkeletonFromJson(fs, contextPath, entry.json, { atlasPremultiplied: true });
        doc = loaded.doc;
        warnings = loaded.warnings;
        imageNames = [...loaded.images.keys()];
      } else {
        const loaded = await openBoneworkProject(target);
        doc = loaded.project.doc;
        imageNames = [...loaded.images.keys()];
      }
      const pose = createSetupPose(doc);
      updateWorldTransforms(doc, pose);
      const boneById = new Map(doc.bones.map(b => [b.id, b]));
      const bones = doc.bones.map((b, i) => {
        const w = pose.world[i];
        return {
          name: b.name,
          parent: b.parentId ? boneById.get(b.parentId)?.name ?? null : null,
          local: { x: +b.x.toFixed(2), y: +b.y.toFixed(2), rotation: +b.rotation.toFixed(2), length: +b.length.toFixed(2) },
          world: {
            x: +w.worldX.toFixed(2),
            y: +w.worldY.toFixed(2),
            tipX: +(w.worldX + w.a * b.length).toFixed(2),
            tipY: +(w.worldY + w.c * b.length).toFixed(2),
          },
        };
      });
      const slots = doc.slots.map(s => ({
        name: s.name,
        bone: boneById.get(s.boneId)?.name ?? s.boneId,
        attachment: s.attachmentName,
      }));
      const attachments = doc.skins.flatMap(sk => sk.entries.map(e => {
        const slotName = doc.slots.find(s => s.id === e.slotId)?.name ?? e.slotId;
        const att = e.attachment;
        if (att.type === 'mesh') {
          const boundBoneIds = att.vertices.weighted
            ? [...new Set(att.vertices.influences.flatMap(inf => inf.boneIds))]
            : [];
          return {
            skin: sk.name, slot: slotName, key: e.key, type: 'mesh',
            vertexCount: att.uvs.length / 2, triangleCount: att.triangles.length / 3, hull: att.hull,
            weighted: att.vertices.weighted,
            boundBones: boundBoneIds.map(id => boneById.get(id)?.name ?? id),
          };
        }
        return { skin: sk.name, slot: slotName, key: e.key, type: att.type };
      }));
      const animations = doc.animations.map(a => ({
        name: a.name,
        durationSec: +animationDuration(a).toFixed(4),
        frames: Math.round(animationDuration(a) * doc.fps),
        keyedBones: Object.keys(a.bones).map(id => boneById.get(id)?.name ?? id),
      }));
      const imageSet = new Set(imageNames);
      const validation = validateForExport(doc, { has: n => imageSet.has(n), names: imageNames });
      return { path: target, fps: doc.fps, bones, slots, attachments, animations, warnings, validation };
    }

    case 'bonework_add_bone': {
      const { abs, project, images } = await openBoneworkProject(reqStr(args, 'projectPath'));
      const boneName = reqStr(args, 'name').trim();
      if (project.doc.bones.some(b => b.name === boneName)) throw new Error(`Bone '${boneName}' already exists.`);
      const parentName = typeof args.parent === 'string' && args.parent.trim() ? args.parent.trim() : 'root';
      const parent = findBoneByName(project.doc, parentName);

      let x = optNum(args, 'x', 0);
      let y = optNum(args, 'y', 0);
      let rotation = optNum(args, 'rotation', 0);
      let length = optNum(args, 'length', 0);

      if (Array.isArray(args.worldStart) && args.worldStart.length === 2) {
        const pose = createSetupPose(project.doc);
        updateWorldTransforms(project.doc, pose);
        const parentWorld = pose.world[project.doc.bones.indexOf(parent)];
        const [sx, sy] = inverseTransformPoint(parentWorld, Number(args.worldStart[0]), Number(args.worldStart[1]));
        x = sx;
        y = sy;
        if (Array.isArray(args.worldEnd) && args.worldEnd.length === 2) {
          const [ex, ey] = inverseTransformPoint(parentWorld, Number(args.worldEnd[0]), Number(args.worldEnd[1]));
          length = Math.hypot(ex - sx, ey - sy);
          rotation = Math.atan2(ey - sy, ex - sx) * 180 / Math.PI;
        }
      }

      const color = typeof args.color === 'string' && args.color.trim() ? parseColor(args.color.trim()) : undefined;
      const bone = createBone(boneName, parent.id, { x, y, rotation, length, ...(color ? { color } : {}) });
      project.doc = { ...project.doc, bones: [...project.doc.bones, bone] };
      await persistProject(abs, project, images);
      return { ok: true, bone: { name: bone.name, parent: parent.name, x: +x.toFixed(2), y: +y.toFixed(2), rotation: +rotation.toFixed(2), length: +length.toFixed(2) } };
    }

    case 'bonework_import_image': {
      const { abs, project, images } = await openBoneworkProject(reqStr(args, 'projectPath'));
      const imagePath = resolve(reqStr(args, 'imagePath'));
      const bytes = new Uint8Array(await readFile(imagePath));
      const decoded = decodePng(bytes);
      const boneName = typeof args.bone === 'string' && args.bone.trim() ? args.bone.trim() : 'root';
      const bone = findBoneByName(project.doc, boneName);
      const slotName = (typeof args.slotName === 'string' && args.slotName.trim())
        ? args.slotName.trim()
        : basename(imagePath, extname(imagePath));

      let doc = addImageSlot(project.doc, bone.id, slotName, decoded.width, decoded.height);
      const slot = findSlotByName(doc, slotName);
      const skin = doc.skins[0];
      doc = changeRegion(doc, skin.id, slot.id, slotName, {
        x: optNum(args, 'x', 0),
        y: optNum(args, 'y', 0),
        rotation: optNum(args, 'rotation', 0),
        scaleX: optNum(args, 'scaleX', 1),
        scaleY: optNum(args, 'scaleY', 1),
      });
      images.set(slotName, bytes);
      project.doc = doc;
      await persistProject(abs, project, images);
      return { ok: true, slot: slotName, bone: bone.name, width: decoded.width, height: decoded.height };
    }

    case 'bonework_trace_and_mesh': {
      const { abs, project, images } = await openBoneworkProject(reqStr(args, 'projectPath'));
      const slot = findSlotByName(project.doc, reqStr(args, 'slot'));
      const skin = findSkin(project.doc, typeof args.skin === 'string' ? args.skin : undefined);
      const key = typeof args.attachment === 'string' && args.attachment.trim()
        ? args.attachment.trim()
        : (slot.attachmentName ?? '');
      if (!key) throw new Error(`Slot '${slot.name}' has no active attachment; pass 'attachment'.`);

      let doc = project.doc;
      const existing = skin.entries.find(e => e.slotId === slot.id && e.key === key)?.attachment;
      if (!existing) throw new Error(`Attachment '${key}' not found on slot '${slot.name}'.`);
      if (existing.type === 'region') {
        doc = convertRegionToMesh(doc, skin.id, slot.id, key);
      } else if (existing.type !== 'mesh') {
        throw new Error(`Attachment '${key}' has type '${existing.type}', expected region or mesh.`);
      }
      const imgName = imageNameOf(key, existing);
      const pngBytes = imgName ? images.get(imgName) : undefined;
      if (!pngBytes) throw new Error(`Image '${imgName ?? key}' bytes not found in project images folder.`);
      const rgba = decodePng(pngBytes);
      const trace = traceAlpha(rgba, {
        threshold: Math.round(optNum(args, 'threshold', DEFAULT_TRACE_OPTIONS.threshold)),
        tolerance: optNum(args, 'tolerance', 3),
        padding: Math.round(optNum(args, 'padding', DEFAULT_TRACE_OPTIONS.padding)),
        maxVertices: Math.round(optNum(args, 'maxVertices', 64)),
      });
      doc = replaceMeshUvHull(doc, skin.id, slot.id, key, trace.uvs);
      const gridSpacing = typeof args.gridSpacing === 'number' && Number.isFinite(args.gridSpacing) ? args.gridSpacing : 0;
      if (gridSpacing > 2) {
        doc = populateMeshGrid(doc, skin.id, slot.id, key, gridSpacing);
      } else {
        const subdivide = Math.max(0, Math.min(3, Math.round(optNum(args, 'subdivide', 1))));
        for (let pass = 0; pass < subdivide; pass++) {
          doc = generateMeshVertices(doc, skin.id, slot.id, key);
        }
      }
      project.doc = doc;
      await persistProject(abs, project, images);
      const mesh = doc.skins.find(s => s.id === skin.id)!.entries.find(e => e.slotId === slot.id && e.key === key)!.attachment;
      return {
        ok: true,
        slot: slot.name,
        attachment: key,
        hullVertices: trace.uvs.length / 2,
        totalVertices: mesh.type === 'mesh' ? mesh.uvs.length / 2 : 0,
        triangles: mesh.type === 'mesh' ? mesh.triangles.length / 3 : 0,
        islands: trace.islands,
        enclosing: trace.enclosing,
      };
    }

    case 'bonework_auto_weight': {
      const { abs, project, images } = await openBoneworkProject(reqStr(args, 'projectPath'));
      const slot = findSlotByName(project.doc, reqStr(args, 'slot'));
      const skin = findSkin(project.doc, typeof args.skin === 'string' ? args.skin : undefined);
      const key = typeof args.attachment === 'string' && args.attachment.trim()
        ? args.attachment.trim()
        : (slot.attachmentName ?? '');
      if (!key) throw new Error(`Slot '${slot.name}' has no active attachment.`);
      if (!Array.isArray(args.bones) || args.bones.length === 0) throw new Error(`'bones' must be a non-empty array of bone names.`);
      const boneIds = args.bones.map(name => findBoneByName(project.doc, String(name)).id);
      const isChain = boneIds.length > 1 && boneIds.slice(1).every((id, idx) => {
        const b = project.doc.bones.find(item => item.id === id);
        return b?.parentId === boneIds[idx];
      });
      const modeArg = typeof args.mode === 'string' ? args.mode : 'auto';
      const useChain = modeArg === 'chain' || (modeArg === 'auto' && isChain);
      const falloffScale = optNum(args, 'falloffScale', 0.85);

      let doc = useChain
        ? autoWeightChainMesh(project.doc, skin.id, slot.id, key, boneIds, falloffScale)
        : autoWeightMesh(project.doc, skin.id, slot.id, key, boneIds);
      const smoothPasses = Math.max(0, Math.min(10, Math.round(optNum(args, 'smoothPasses', 2))));
      const smoothAmount = optNum(args, 'smoothAmount', 0.5);
      for (let i = 0; i < smoothPasses; i++) {
        doc = smoothMeshWeights(doc, skin.id, slot.id, key, smoothAmount);
      }
      const pruneThreshold = optNum(args, 'pruneThreshold', 0.02);
      if (pruneThreshold > 0) {
        doc = pruneMeshWeights(doc, skin.id, slot.id, key, pruneThreshold);
      }
      project.doc = doc;
      await persistProject(abs, project, images);
      return { ok: true, slot: slot.name, attachment: key, boundBones: args.bones, mode: useChain ? 'chain' : 'distance', smoothPasses, pruneThreshold };
    }

    case 'bonework_add_animation': {
      const { abs, project, images } = await openBoneworkProject(reqStr(args, 'projectPath'));
      const animName = reqStr(args, 'name').trim();
      const existing = project.doc.animations.find(a => a.name === animName);
      if (existing) return { ok: true, animation: animName, created: false };
      const added = addAnimation(project.doc);
      project.doc = renameAnimation(added.doc, added.animation.id, animName);
      await persistProject(abs, project, images);
      return { ok: true, animation: animName, created: true };
    }

    case 'bonework_key_bone': {
      const { abs, project, images } = await openBoneworkProject(reqStr(args, 'projectPath'));
      const animName = reqStr(args, 'animation').trim();
      let doc = project.doc;
      let anim = doc.animations.find(a => a.name === animName);
      if (!anim) {
        const added = addAnimation(doc);
        doc = renameAnimation(added.doc, added.animation.id, animName);
        anim = doc.animations.find(a => a.name === animName)!;
      }
      const bone = findBoneByName(doc, reqStr(args, 'bone'));
      const channel = reqStr(args, 'channel') as BoneChannel;
      if (!['rotate', 'translate', 'scale', 'shear'].includes(channel)) throw new Error(`Invalid channel '${channel}'.`);
      if (!Array.isArray(args.keys) || args.keys.length === 0) throw new Error(`'keys' must be a non-empty array.`);

      for (const rawKey of args.keys) {
        if (typeof rawKey !== 'object' || rawKey === null) throw new Error('Each key must be an object.');
        const k = rawKey as Record<string, unknown>;
        const time = typeof k.time === 'number'
          ? k.time
          : typeof k.frame === 'number'
            ? k.frame / doc.fps
            : 0;
        const local = {
          x: bone.x + (channel === 'translate' ? optNum(k, 'x', 0) : 0),
          y: bone.y + (channel === 'translate' ? optNum(k, 'y', 0) : 0),
          rotation: bone.rotation + (channel === 'rotate' ? optNum(k, 'angle', 0) : 0),
          scaleX: bone.scaleX * (channel === 'scale' ? optNum(k, 'x', 1) : 1),
          scaleY: bone.scaleY * (channel === 'scale' ? optNum(k, 'y', 1) : 1),
          shearX: bone.shearX + (channel === 'shear' ? optNum(k, 'x', 0) : 0),
          shearY: bone.shearY + (channel === 'shear' ? optNum(k, 'y', 0) : 0),
        };
        doc = setBonePoseKey(doc, anim.id, bone.id, channel, time, local);
        if (k.curve !== undefined) {
          doc = setBoneKeyCurve(doc, anim.id, bone.id, channel, time, parseCurve(k.curve));
        }
      }
      project.doc = doc;
      await persistProject(abs, project, images);
      const updatedAnim = doc.animations.find(a => a.id === anim.id)!;
      return {
        ok: true,
        animation: animName,
        bone: bone.name,
        channel,
        keysApplied: args.keys.length,
        durationSec: +animationDuration(updatedAnim).toFixed(4),
      };
    }

    case 'bonework_export_spine38': {
      const { abs, project, images } = await openBoneworkProject(reqStr(args, 'projectPath'));
      const outDir = toPosix(resolve(reqStr(args, 'outputDir')));
      const exportName = typeof args.name === 'string' && args.name.trim()
        ? args.name.trim()
        : basename(abs, extname(abs));
      const settings = {
        ...DEFAULT_EXPORT_SETTINGS,
        ...project.exportSettings,
        name: exportName,
        ...(typeof args.pma === 'boolean' ? { pma: args.pma } : {}),
        ...(typeof args.scale === 'number' ? { scale: args.scale } : {}),
      };
      const result = await exportSkeleton(project.doc, async imgName => images.get(imgName) ?? null, settings);
      await fs.mkdirp(outDir);
      const written: string[] = [];
      for (const file of result.files) {
        const dest = joinPath(outDir, file.path);
        await fs.mkdirp(dirnamePath(dest));
        if (typeof file.data === 'string') await fs.writeText(dest, file.data);
        else await fs.writeBytes(dest, file.data);
        written.push(dest);
      }
      return { ok: true, files: written, warnings: result.warnings };
    }

    case 'bonework_import_spine': {
      const spineAbs = resolve(reqStr(args, 'spinePath'));
      let outAbs = toPosix(resolve(reqStr(args, 'outputPath')));
      if (!outAbs.toLowerCase().endsWith('.bonework')) outAbs += '.bonework';
      const imported = await importNativeSpine38Project(spineAbs);
      const wanted = typeof args.skeleton === 'string' && args.skeleton.trim() ? args.skeleton.trim() : undefined;
      const chosen = wanted
        ? imported.skeletons.find(s => s.name === wanted)
        : imported.skeletons[0];
      if (!chosen) {
        throw new Error(`Skeleton '${wanted}' not found in .spine file. Available: ${imported.skeletons.map(s => s.name).join(', ')}`);
      }
      const contextPath = joinPath(dirnamePath(toPosix(spineAbs)), `${chosen.name}.json`);
      const loaded = await loadSpineSkeletonFromJson(fs, contextPath, chosen.json, { atlasPremultiplied: true });
      const project = createProject(loaded.doc);
      await saveProject(fs, outAbs, project, loaded.images);
      return {
        ok: true,
        sourcePath: toPosix(spineAbs),
        projectPath: outAbs,
        skeleton: chosen.name,
        availableSkeletons: imported.skeletons.map(s => s.name),
        boneCount: loaded.doc.bones.length,
        slotCount: loaded.doc.slots.length,
        skinCount: loaded.doc.skins.length,
        animationCount: loaded.doc.animations.length,
        imageCount: loaded.images.size,
        missingImages: loaded.missing,
        warnings: loaded.warnings,
      };
    }

    case 'bonework_validate': {
      const { abs, project, images } = await openBoneworkProject(reqStr(args, 'projectPath'));
      const validation = validateForExport(project.doc, { has: n => images.has(n), names: [...images.keys()] });
      return { ok: validation.errors.length === 0, projectPath: abs, errors: validation.errors, warnings: validation.warnings };
    }

    default:
      throw new Error(`Unknown tool '${name}'.`);
  }
}

function send(msg: Record<string, unknown>): void {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function handleMessage(req: JsonRpcRequest): Promise<void> {
  const { id, method, params } = req;
  if (!method) return;
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return;

  try {
    if (method === 'initialize') {
      const requestedVersion = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '2024-11-05';
      send({
        jsonrpc: '2.0',
        id: id ?? null,
        result: {
          protocolVersion: requestedVersion,
          capabilities: { tools: {} },
          serverInfo: { name: 'bonework', version: pkg.version },
        },
      });
      return;
    }
    if (method === 'ping') {
      send({ jsonrpc: '2.0', id: id ?? null, result: {} });
      return;
    }
    if (method === 'tools/list') {
      send({ jsonrpc: '2.0', id: id ?? null, result: { tools: TOOLS } });
      return;
    }
    if (method === 'tools/call') {
      const toolName = typeof params?.name === 'string' ? params.name : '';
      const toolArgs = (params?.arguments && typeof params.arguments === 'object')
        ? params.arguments as Record<string, unknown>
        : {};
      try {
        const data = await handleTool(toolName, toolArgs);
        send({
          jsonrpc: '2.0',
          id: id ?? null,
          result: { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] },
        });
      } catch (err) {
        send({
          jsonrpc: '2.0',
          id: id ?? null,
          result: {
            isError: true,
            content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }],
          },
        });
      }
      return;
    }
    if (id !== undefined) {
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (err) {
    if (id !== undefined) {
      send({ jsonrpc: '2.0', id, error: { code: -32603, message: err instanceof Error ? err.message : String(err) } });
    }
  }
}

let buffer = '';
let queue: Promise<void> = Promise.resolve();

function processBuffer(): void {
  while (buffer.length > 0) {
    if (buffer.startsWith('Content-Length:')) {
      const sep = buffer.indexOf('\r\n\r\n');
      if (sep < 0) return;
      const match = /Content-Length:\s*(\d+)/i.exec(buffer.slice(0, sep));
      if (!match) { buffer = buffer.slice(sep + 4); continue; }
      const len = Number(match[1]);
      const start = sep + 4;
      if (Buffer.byteLength(buffer.slice(start), 'utf8') < len) return;
      const restBuf = Buffer.from(buffer.slice(start), 'utf8');
      const body = restBuf.subarray(0, len).toString('utf8');
      buffer = restBuf.subarray(len).toString('utf8');
      try {
        const parsed = JSON.parse(body) as JsonRpcRequest;
        queue = queue.then(() => handleMessage(parsed));
      } catch {
        // Ignore malformed frame.
      }
    } else {
      const nl = buffer.indexOf('\n');
      if (nl < 0) return;
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      try {
        const parsed = JSON.parse(line) as JsonRpcRequest;
        queue = queue.then(() => handleMessage(parsed));
      } catch {
        // Ignore non-JSON noise.
      }
    }
  }
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  buffer += chunk;
  processBuffer();
});
process.stdin.on('end', () => {
  void queue.then(() => process.exit(0));
});
