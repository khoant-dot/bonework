import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MediaFormat, MediaJob } from '../shared/api';

interface PendingJob extends MediaJob { directory: string; format: MediaFormat }

export class MediaExportJobs {
  private readonly jobs = new Map<string, PendingJob>();

  constructor(private readonly ffmpegPath: string) {}

  async create(format: MediaFormat, outputPath: string): Promise<MediaJob> {
    if (!['gif', 'mp4', 'mov'].includes(format)) throw new Error('Unsupported media format.');
    if (!outputPath.toLowerCase().endsWith(`.${format}`)) throw new Error(`Choose a .${format} output file.`);
    const directory = await mkdtemp(join(tmpdir(), 'bonework-media-'));
    const job: PendingJob = { id: randomUUID(), format, outputPath, directory, framePrefix: join(directory, 'frame.png') };
    this.jobs.set(job.id, job);
    return { id: job.id, framePrefix: job.framePrefix, outputPath: job.outputPath };
  }

  async encode(id: string, startFrame: number, fps: number): Promise<string> {
    const job = this.jobs.get(id);
    if (!job) throw new Error('Media export job expired.');
    if (!Number.isInteger(startFrame) || startFrame < 0 || !Number.isInteger(fps) || fps < 1 || fps > 240)
      throw new Error('Invalid media frame range or frame rate.');
    if (!existsSync(this.ffmpegPath)) throw new Error('Bundled FFmpeg encoder is missing. Reinstall Bonework.');
    const input = join(job.directory, 'frame_%04d.png');
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-framerate', String(fps),
      '-start_number', String(startFrame), '-i', input];
    if (job.format === 'gif') args.push('-filter_complex', '[0:v]split[a][b];[a]palettegen=reserve_transparent=on[p];[b][p]paletteuse',
      '-loop', '0');
    else if (job.format === 'mp4') args.push('-vf', 'format=yuv420p', '-c:v', 'libx264', '-crf', '18', '-movflags', '+faststart');
    else args.push('-c:v', 'qtrle', '-pix_fmt', 'argb');
    args.push(job.outputPath);
    try {
      await new Promise<void>((resolve, reject) => {
        const child = spawn(this.ffmpegPath, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
        let errorText = '';
        child.stderr.on('data', (chunk: Buffer) => { errorText = (errorText + chunk.toString()).slice(-8000); });
        child.once('error', reject);
        child.once('close', code => code === 0 ? resolve() : reject(new Error(errorText.trim() || `FFmpeg exited with code ${code}.`)));
      });
      return job.outputPath;
    } finally { await this.cancel(id); }
  }

  async cancel(id: string): Promise<void> {
    const job = this.jobs.get(id);
    if (!job) return;
    this.jobs.delete(id);
    await rm(job.directory, { recursive: true, force: true });
  }
}
