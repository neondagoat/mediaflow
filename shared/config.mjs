// Shared by the web app and the worker. All limits come from .env.local.
import fs from 'node:fs';
import path from 'node:path';

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (line.trim().startsWith('#')) continue;
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
loadEnvFile(path.join(process.cwd(), '.env.local'));

const num = (key, fallback) => {
  const v = Number(process.env[key]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};
const exe = (name) => (process.platform === 'win32' ? `${name}.exe` : name);

const dataDir = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
const ffDir = process.env.FFMPEG_DIR || 'C:/ffmpeg/ffmpeg-9.1-essentials_build/bin';

export const config = {
  dataDir,
  uploadsDir: path.join(dataDir, 'uploads'),
  outputsDir: path.join(dataDir, 'outputs'),
  jobsDir: path.join(dataDir, 'jobs'),
  ffmpeg: path.join(ffDir, exe('ffmpeg')),
  ffprobe: path.join(ffDir, exe('ffprobe')),
  ytDlp: process.env.YTDLP_PATH || '',
  maxUploadBytes: num('MAX_UPLOAD_MB', 200) * 1024 * 1024,
  maxDurationSec: num('MAX_DURATION_MIN', 30) * 60,
  maxConcurrentJobs: Math.floor(num('MAX_CONCURRENT_JOBS', 1)),
  ffmpegThreads: Math.floor(num('FFMPEG_THREADS', 2)),
  ffmpegPreset: process.env.FFMPEG_PRESET || 'veryfast',
  fileTtlMs: num('FILE_TTL_MINUTES', 60) * 60 * 1000,
  chunkBytes: 4 * 1024 * 1024,
  whisperCli: process.env.WHISPER_CLI || '',
  whisperModel: process.env.WHISPER_MODEL || '',
  whisperThreads: Math.floor(num('WHISPER_THREADS', 4)),
};

export function ensureDirs() {
  for (const d of [config.uploadsDir, config.outputsDir, config.jobsDir]) fs.mkdirSync(d, { recursive: true });
}
