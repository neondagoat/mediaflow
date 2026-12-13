// npm run doctor               -> checks your setup
// npm run doctor -- file.mp4   -> also benchmarks whisper on the first 2 minutes
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { config, ensureDirs } from '../shared/config.mjs';

const ok = (m) => console.log('  OK   ' + m);
const bad = (m) => console.log('  FAIL ' + m);
console.log('Node', process.version, '|', os.cpus()[0]?.model, '|', Math.round(os.totalmem() / 2 ** 30), 'GB RAM');

for (const [name, p] of [['ffmpeg', config.ffmpeg], ['ffprobe', config.ffprobe]]) {
  try { ok(execFileSync(p, ['-version'], { windowsHide: true }).toString().split('\n')[0]); }
  catch { bad(`${name} not runnable at ${p} (check FFMPEG_DIR in .env.local)`); }
}
try { ensureDirs(); fs.accessSync(config.dataDir, fs.constants.W_OK); ok('data folder writable: ' + config.dataDir); }
catch { bad('data folder not writable: ' + config.dataDir); }

const haveWhisper = config.whisperCli && fs.existsSync(config.whisperCli) && config.whisperModel && fs.existsSync(config.whisperModel);
haveWhisper ? ok('whisper.cpp + model found') : console.log('  --   whisper.cpp not set up yet (needed from Stage 4, see SETUP-WINDOWS.md)');

const file = process.argv[2];
if (file) {
  if (!haveWhisper) { bad('cannot benchmark without whisper.cpp'); process.exit(1); }
  const wav = path.join(config.dataDir, 'bench.wav');
  const secs = Number(process.env.BENCH_SECONDS) || 120;
  execFileSync(config.ffmpeg, ['-y', '-v', 'error', '-i', file, '-t', String(secs), '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav], { windowsHide: true });
  const audioSec = Number(execFileSync(config.ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', wav], { windowsHide: true }).toString());
  console.log(`Benchmarking ${audioSec.toFixed(0)}s of audio with ${path.basename(config.whisperModel)}, ${config.whisperThreads} threads...`);
  const t0 = Date.now();
  execFileSync(config.whisperCli, ['-m', config.whisperModel, '-f', wav, '-t', String(config.whisperThreads), '-l', 'auto', '-nt', '-otxt', '-of', path.join(config.dataDir, 'bench')], { windowsHide: true, stdio: 'ignore' });
  const el = (Date.now() - t0) / 1000;
  console.log(`Took ${el.toFixed(1)}s -> ${(audioSec / el).toFixed(2)}x real time. A 15 min file would take about ${((900 / (audioSec / el)) / 60).toFixed(1)} min.`);
}
