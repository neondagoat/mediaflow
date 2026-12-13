// Run with: npm run worker   (separate Windows process from the website)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { config, ensureDirs } from '../shared/config.mjs';
import { writeJob, listJobs, deleteJob, uploadFilePath, outputPath } from '../shared/store.mjs';
import { buildConvertArgs, buildConvertAudioArgs, probeFile } from '../shared/ffmpeg.mjs';
import { runDownload } from './downloader.mjs';

ensureDirs();
const running = new Set();
const log = (...a) => console.log(new Date().toLocaleTimeString(), ...a);
const update = (job, patch) => {
  Object.assign(job, patch, { updatedAt: Date.now() });
  writeJob(job);
};
const unlinkQuiet = (p) => { try { fs.unlinkSync(p); } catch {} };
const lastLines = (s) => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(-3).join(' | ');

for (const j of listJobs()) {
  if (j.status === 'running') update(j, { status: 'failed', error: 'The worker restarted while this job was running. Please try again.' });
}

async function runConvert(job) {
  const input = uploadFilePath(job.uploadId);
  const isAudio = job.type === 'convert-audio';
  const ext = isAudio ? 'mp3' : 'mp4';
  const output = outputPath(job.id, ext);

  if (!fs.existsSync(input)) {
    return update(job, {
      status: 'failed',
      error: 'The uploaded file is no longer available. Please upload it again.'
    });
  }

  update(job, { status: 'running', progress: 0, startedAt: Date.now() });

  const args = isAudio
    ? buildConvertAudioArgs(input, output, job.options)
    : buildConvertArgs(input, output, job.options);

  let lastPct = -1;
  let stderrTail = '';

  const code = await new Promise((resolve) => {
    const child = spawn(config.ffmpeg, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });

    try {
      os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
    } catch {}

    let buf = '';

    child.stdout.on('data', (d) => {
      buf += d;
      let i;

      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        const m = line.match(/^out_time_(?:us|ms)=(\d+)$/);

        if (m) {
          const pct = Math.min(
            99,
            Math.floor((Number(m[1]) / 1e6 / job.duration) * 100)
          );

          if (pct !== lastPct) {
            lastPct = pct;
            update(job, { progress: pct });
          }
        }
      }
    });

    child.stderr.on('data', (d) => {
      stderrTail = (stderrTail + d).slice(-2000);
    });

    child.on('error', (e) => {
      stderrTail = String(e.message);
      resolve(-1);
    });

    child.on('close', (c) => resolve(c));
  });

  if (code !== 0) {
    unlinkQuiet(output);
    return update(job, {
      status: 'failed',
      error: 'FFmpeg failed: ' + (lastLines(stderrTail) || 'unknown error')
    });
  }

  try {
    const p = await probeFile(output);

    if (isAudio) {
      if (!p.hasAudio || Math.abs(p.duration - job.duration) > 3) {
        throw new Error('MP3 output verification failed.');
      }
    } else {
      if (!p.hasVideo || Math.abs(p.duration - job.duration) > 2) {
        throw new Error('MP4 output verification failed.');
      }
    }

    update(job, {
      status: 'done',
      progress: 100,
      outputExt: ext,
      outputSize: fs.statSync(output).size,
      finishedAt: Date.now()
    });
  } catch {
    unlinkQuiet(output);
    update(job, {
      status: 'failed',
      error: 'FFmpeg finished but the output file did not pass verification.'
    });
  }
}
function tick() {
  if (running.size >= config.maxConcurrentJobs) return;
  const queued = listJobs().filter((j) => j.status === 'queued').sort((a, b) => a.createdAt - b.createdAt);
  for (const job of queued) {
    if (running.size >= config.maxConcurrentJobs) break;
    running.add(job.id);
    log('start', job.id, job.type);
    (job.type === 'download' ? runDownload(job) : runConvert(job))
      .catch((e) => update(job, { status: 'failed', error: String(e.message || e) }))
      .finally(() => { running.delete(job.id); log('end', job.id, job.status); });
  }
}

function cleanup() {
  const now = Date.now();
  const jobs = listJobs();

  const activeJobs = jobs.filter(
    (j) => j.status === 'queued' || j.status === 'running'
  );

  const busyUploads = new Set(
    activeJobs.map((j) => j.uploadId).filter(Boolean)
  );

  const busyOutputs = new Set(activeJobs.map((j) => j.id));

  for (const [dir, busy] of [
    [config.uploadsDir, busyUploads],
    [config.outputsDir, busyOutputs],
  ]) {
    for (const f of fs.readdirSync(dir)) {
      if (busy.has(f.split('.')[0])) continue;

      const p = path.join(dir, f);

      try {
        if (now - fs.statSync(p).mtimeMs > config.fileTtlMs) {
          fs.unlinkSync(p);
        }
      } catch {}
    }
  }

  for (const j of jobs) {
    const ext = j.outputExt || (j.format === 'mp3' ? 'mp3' : 'mp4');

    if (
      j.status === 'done' &&
      !fs.existsSync(outputPath(j.id, ext))
    ) {
      update(j, { status: 'expired' });
    } else if (
      (j.status === 'failed' || j.status === 'expired') &&
      now - (j.updatedAt || 0) > 24 * 3600 * 1000
    ) {
      deleteJob(j.id);
    }
  }
}

log(`MediaFlow worker started. Concurrent jobs: ${config.maxConcurrentJobs}, FFmpeg threads: ${config.ffmpegThreads}`);
setInterval(tick, 1000);
setInterval(cleanup, 5 * 60 * 1000);
cleanup();

