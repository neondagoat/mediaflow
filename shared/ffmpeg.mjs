import { execFile } from 'node:child_process';
import { config } from './config.mjs';

export const RESOLUTIONS = [360, 480, 720, 1080, 1440, 2160];

// Only heights at or below the source: we never fake an upscale.
export const allowedHeights = (sourceHeight) => RESOLUTIONS.filter((h) => h <= sourceHeight);

export function probeFile(file) {
  return new Promise((resolve, reject) => {
    execFile(
      config.ffprobe,
      ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file],
      { timeout: 30000, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
      (err, stdout) => {
        const bad = new Error('This file could not be read as media.');
        if (err) return reject(bad);
        try {
          const j = JSON.parse(stdout);
          const streams = j.streams || [];
          const v = streams.find((s) => s.codec_type === 'video' && s.disposition?.attached_pic !== 1);
          const a = streams.find((s) => s.codec_type === 'audio');
          const d = Number(j.format?.duration);
          resolve({
            duration: Number.isFinite(d) ? d : 0,
            hasVideo: !!v,
            hasAudio: !!a,
            width: v?.width || 0,
            height: v?.height || 0,
          });
        } catch {
          reject(bad);
        }
      }
    );
  });
}

// Arguments are an array and never go through a shell.
export function buildConvertArgs(input, output, options) {
  const args = ['-hide_banner', '-nostdin', '-y', '-i', input, '-map', '0:v:0', '-map', '0:a:0?'];
  args.push('-c:v', 'libx264', '-preset', config.ffmpegPreset, '-crf', '23', '-pix_fmt', 'yuv420p');
  if (options.height) args.push('-vf', `scale=-2:${options.height}`);
  args.push('-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart');
  args.push('-threads', String(config.ffmpegThreads), '-progress', 'pipe:1', '-nostats', output);
  return args;
}

export function buildConvertAudioArgs(input, output, options = {}) {
  const allowed = ['64K', '96K', '128K', '192K', '256K', '320K'];
  const bitrate = allowed.includes(options.audioQuality)
    ? options.audioQuality
    : '192K';

  return [
    '-hide_banner', '-nostdin', '-y',
    '-i', input,
    '-vn',
    '-c:a', 'libmp3lame',
    '-b:a', bitrate,
    '-threads', String(config.ffmpegThreads),
    '-progress', 'pipe:1',
    '-nostats',
    output
  ];
}
