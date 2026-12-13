import { NextResponse } from 'next/server';
import fs from 'node:fs';
import { config } from '@/shared/config.mjs';
import { isValidId, readUpload, writeUpload, uploadFilePath } from '@/shared/store.mjs';
import { probeFile, allowedHeights } from '@/shared/ffmpeg.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const meta = isValidId(params.id) ? readUpload(params.id) : null;
  if (!meta || meta.status === 'uploading') return NextResponse.json({ error: 'Upload not found or not finished.' }, { status: 404 });

  const reject = (msg: string) => {
    try { fs.unlinkSync(uploadFilePath(meta.id)); } catch {}
    return NextResponse.json({ error: msg }, { status: 422 });
  };
  try {
    const p = await probeFile(uploadFilePath(meta.id));
    if (!p.hasVideo) return reject('No video stream found in this file. Audio tools arrive in Stage 2.');
    if (!(p.duration > 0)) return reject('Could not determine the duration of this file.');
    if (p.duration > config.maxDurationSec)
      return reject(`This file is ${Math.round(p.duration / 60)} min long. The current limit is ${Math.round(config.maxDurationSec / 60)} min.`);
    const probe = { ...p, allowedHeights: allowedHeights(p.height) };
    writeUpload({ ...meta, status: 'ready', probe });
    return NextResponse.json({ name: meta.name, size: meta.size, ...probe });
  } catch (e: any) {
    return reject(e.message || 'This file could not be read as media.');
  }
}
