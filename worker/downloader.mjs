
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { config } from '../shared/config.mjs';
import { writeJob, outputPath } from '../shared/store.mjs';

const ALLOWED_DOMAINS = [
  'youtube.com',
  'youtu.be',
  'tiktok.com',
  'instagram.com',
  'reddit.com',
  'redd.it',
  'x.com',
  'twitter.com',
  'snapchat.com',
  'pinterest.com',
  'pin.it',
];

const ALLOWED_HEIGHTS = [360, 480, 720, 1080, 1440, 2160];
const ALLOWED_AUDIO_QUALITIES = ['64K', '96K', '128K', '192K', '256K', '320K'];

function update(job, patch) {
  Object.assign(job, patch, { updatedAt: Date.now() });
  writeJob(job);
}

function validateUrl(value) {
  let url;

  try {
    url = new URL(value);
  } catch {
    throw new Error('Invalid video URL.');
  }

  const allowed = ALLOWED_DOMAINS.some(
    domain =>
      url.hostname === domain ||
      url.hostname.endsWith(`.${domain}`)
  );

  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (url.port && url.port !== '443') ||
    !allowed
  ) {
    throw new Error('Unsupported video source.');
  }

  return url;
}

export async function runDownload(job) {
  if (!config.ytDlp || !fs.existsSync(config.ytDlp)) {
    throw new Error('yt-dlp is not configured correctly.');
  }

  const url = validateUrl(job.sourceUrl);

  const format = job.format === 'mp3' ? 'mp3' : 'mp4';
  const height = Number(job.height);
  const audioQuality = String(job.audioQuality || '192K').toUpperCase();
  if (format === 'mp3' && !ALLOWED_AUDIO_QUALITIES.includes(audioQuality)) {
    throw new Error('Invalid MP3 audio bitrate.');
  }

  if (
    format === 'mp4' &&
    !ALLOWED_HEIGHTS.includes(height)
  ) {
    throw new Error('Invalid video resolution.');
  }

  const template = path.join(
    config.outputsDir,
    `${job.id}.%(ext)s`
  );

  const output = outputPath(job.id, format);

  const args = [
    '--no-playlist',
    '--no-warnings',
    '--newline',
    '--progress',
    '--ffmpeg-location',
    path.dirname(config.ffmpeg),
    '--output',
    template,
  ];

  if (format === 'mp3') {
    args.push(
      '--format', 'bestaudio/best',
      '--extract-audio',
      '--audio-format', 'mp3',
      '--audio-quality', audioQuality
    );
  } else {
    args.push(
      '--format',
      `bv*[height=${height}]+ba/b[height=${height}]`,
      '--merge-output-format',
      'mp4',
      '--remux-video',
      'mp4'
    );
  }

  args.push(url.toString());

  update(job, {
    status: 'running',
    progress: 0,
    outputExt: format,
    startedAt: Date.now(),
  });

  let stderrTail = '';
  let pending = '';
  let lastProgress = -1;

  const code = await new Promise((resolve, reject) => {
    const child = spawn(config.ytDlp, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    function handleOutput(chunk) {
      const content = String(chunk);
      stderrTail = (stderrTail + content).slice(-4000);
      pending += content;

      const lines = pending.split(/\r?\n/);
      pending = lines.pop() || '';

      for (const line of lines) {
        const match = line.match(/\[download\]\s+([\d.]+)%/);

        if (match) {
          const pct = Math.min(99, Math.floor(Number(match[1])));

          if (pct !== lastProgress) {
            lastProgress = pct;
            update(job, { progress: pct });
          }
        }
      }
    }

    child.stdout.on('data', handleOutput);
    child.stderr.on('data', handleOutput);

    child.on('error', reject);
    child.on('close', code => resolve(code ?? -1));
  });

  if (code !== 0) {
    throw new Error(
      'Download failed: ' +
      (stderrTail.trim().slice(-500) || 'Unknown downloader error.')
    );
  }

  if (!fs.existsSync(output)) {
    throw new Error('The downloader finished, but the output file was not found.');
  }

  const stats = fs.statSync(output);

  if (!stats.isFile() || stats.size === 0) {
    throw new Error('The downloaded output file is empty or invalid.');
  }

  update(job, {
    status: 'done',
    progress: 100,
    outputExt: format,
    outputSize: stats.size,
    finishedAt: Date.now(),
  });
}
