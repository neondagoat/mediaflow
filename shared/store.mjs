// File-based job/upload store. No native modules, so it installs cleanly on Windows.
// Swap this one file for Postgres/Redis later; the rest of the app only uses these functions.
import fs from 'node:fs';
import path from 'node:path';
import { config, ensureDirs } from './config.mjs';

const ID_RE = /^[a-f0-9-]{36}$/;
export const isValidId = (id) => typeof id === 'string' && ID_RE.test(id);

export const uploadPartPath = (id) => path.join(config.uploadsDir, `${id}.part`);
export const uploadFilePath = (id) => path.join(config.uploadsDir, `${id}.bin`);
export const uploadMetaPath = (id) => path.join(config.uploadsDir, `${id}.json`);
export const outputPath = (id, ext) => path.join(config.outputsDir, `${id}.${ext}`);
const jobPath = (id) => path.join(config.jobsDir, `${id}.json`);

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function readJson(file) {
  for (let i = 0; i < 3; i++) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      sleepSync(20);
    }
  }
  return null;
}

// Atomic write (temp file + rename). Windows can briefly lock files, so retry.
export function writeJson(file, obj) {
  ensureDirs();
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj));
  for (let i = 0; i < 15; i++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (e) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      sleepSync(30);
    }
  }
  throw new Error('Could not write file: ' + file);
}

export const readUpload = (id) => (isValidId(id) ? readJson(uploadMetaPath(id)) : null);
export const writeUpload = (meta) => writeJson(uploadMetaPath(meta.id), meta);
export const readJob = (id) => (isValidId(id) ? readJson(jobPath(id)) : null);
export const writeJob = (job) => writeJson(jobPath(job.id), job);
export const deleteJob = (id) => {
  try { fs.unlinkSync(jobPath(id)); } catch {}
};
export function listJobs() {
  ensureDirs();
  return fs
    .readdirSync(config.jobsDir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => readJob(f.slice(0, -5)))
    .filter(Boolean);
}
