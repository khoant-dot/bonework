import { poseAt } from '../core/animation';
import type { Animation, SkeletonDoc, Skin } from '../core/model';
import type { FileAccess } from '../io/file-access';
import type { RgbaImage } from '../io/image';
import { basenamePath, dirnamePath, joinPath } from '../io/path';
import { encodePng } from '../io/png';
import { clipTransform, fitBounds } from './camera';
import { buildDrawList, FLOATS_PER_VERTEX } from './draw-list';
import { GlRenderer } from './gl-renderer';

export interface FrameExportOptions { width: number; height: number; startFrame: number; endFrame: number; fps?: number; background?: [number, number, number] }

/** Export fixed-crop transparent PNGs; the bounding box covers the whole selected range. */
export async function exportAnimationFrames(fs: FileAccess, path: string, doc: SkeletonDoc, animation: Animation,
  skin: Skin, images: ReadonlyMap<string, RgbaImage>, options: FrameExportOptions,
  progress: (done: number, total: number) => void = () => {}): Promise<number> {
  const { width, height, startFrame, endFrame } = options;
  const fps = options.fps ?? doc.fps;
  if (!Number.isInteger(fps) || fps < 1 || fps > 240) throw new Error('Export FPS must be between 1 and 240.');
  if (options.background && !options.background.every(v => Number.isFinite(v) && v >= 0 && v <= 1)) throw new Error('Invalid export background.');
  if (![width, height, startFrame, endFrame].every(Number.isInteger) || width < 1 || height < 1
    || width > 2048 || height > 2048 || startFrame < 0 || endFrame < startFrame)
    throw new Error('Choose valid dimensions (1–2048) and a nonnegative frame range.');
  const count = endFrame - startFrame + 1;
  if (count > 600 || count * width * height > 250_000_000) throw new Error('This range is too large; export at most 600 frames and 250 million total pixels.');
  if (!Number.isFinite(doc.fps) || doc.fps <= 0) throw new Error('Project frame rate is invalid.');
  const folder = dirnamePath(path), base = basenamePath(path).replace(/\.png$/i, '');
  if (!base) throw new Error('Choose a name for the PNG sequence.');
  const files = Array.from({ length: count }, (_, i) => joinPath(folder, `${base}_${String(startFrame + i).padStart(4, '0')}.png`));
  for (const file of files) if (await fs.exists(file)) throw new Error(`File already exists: ${file}. Choose another name to avoid overwriting it.`);

  const canvas = document.createElement('canvas'), renderer = new GlRenderer(canvas, true);
  try {
    if (width > renderer.maxSize() || height > renderer.maxSize()) throw new Error('Export dimensions exceed the GPU limit.');
    renderer.resize(width, height, 1); renderer.setTextures(images);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const commandsAt = (frame: number) => buildDrawList(doc, poseAt(doc, animation, frame / fps, skin), skin, name => renderer.hasTexture(name));
    for (let frame = startFrame; frame <= endFrame; frame++) {
      const commands = commandsAt(frame);
      if (commands.some(command => command.texture === null)) throw new Error('An image is missing; restore it before exporting frames.');
      for (const command of commands) for (let i = 0; i < command.vertices.length; i += FLOATS_PER_VERTEX) {
        const x = command.vertices[i], y = command.vertices[i + 1];
        minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
      if ((frame - startFrame) % 20 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minY)) throw new Error('No visible image attachments in this frame range.');
    const camera = fitBounds({ x: minX, y: minY, width: maxX - minX, height: maxY - minY }, { width, height });
    const clip = clipTransform(camera, { width, height });
    await fs.mkdirp(folder);
    for (let i = 0; i < count; i++) {
      renderer.render(commandsAt(startFrame + i), clip, options.background ?? [0, 0, 0], options.background ? 1 : 0);
      await fs.writeBytes(files[i], encodePng(renderer.readImage()));
      progress(i + 1, count);
    }
    return count;
  } finally { renderer.dispose(); }
}
