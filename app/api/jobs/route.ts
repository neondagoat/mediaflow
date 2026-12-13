import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { readUpload, writeJob, listJobs, isValidId } from '@/shared/store.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const AUDIO_QUALITIES = ['64K', '96K', '128K', '192K', '256K', '320K'];

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const upload = isValidId(body?.uploadId) ? readUpload(body.uploadId) : null;

  if (!upload || upload.status !== 'ready' || !upload.probe) {
    return NextResponse.json(
      { error: 'That upload is not ready or has expired. Please upload it again.' },
      { status: 404 }
    );
  }

  const format = body.format === 'mp3' ? 'mp3' : 'mp4';
  const height = body.height === null || body.height === undefined
    ? null
    : Number(body.height);

  let options: { height?: number | null; audioQuality?: string };

  if (format === 'mp3') {
    if (!upload.probe.hasAudio) {
      return NextResponse.json(
        { error: 'This file does not contain an audio stream.' },
        { status: 400 }
      );
    }

    const audioQuality = AUDIO_QUALITIES.includes(body.audioQuality)
      ? body.audioQuality
      : '192K';

    options = { audioQuality };
  } else {
    if (!upload.probe.hasVideo) {
      return NextResponse.json(
        { error: 'This file does not contain a video stream.' },
        { status: 400 }
      );
    }

    if (height !== null && !upload.probe.allowedHeights.includes(height)) {
      return NextResponse.json(
        { error: 'That resolution is not available for this source.' },
        { status: 400 }
      );
    }

    options = { height };
  }

  if (listJobs().filter((j: any) => j.status === 'queued').length >= 10) {
    return NextResponse.json(
      { error: 'The queue is full. Please try again in a few minutes.' },
      { status: 429 }
    );
  }

  const job = {
    id: crypto.randomUUID(),
    type: format === 'mp3' ? 'convert-audio' : 'convert',
    outputExt: format,
    uploadId: upload.id,
    sourceName: upload.name,
    format,
    options,
    duration: upload.probe.duration,
    status: 'queued',
    progress: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  writeJob(job);
  return NextResponse.json({ id: job.id });
}
