import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { writeJob, listJobs } from '@/shared/store.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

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

export async function POST(req: Request) {
  try {
    const body = await req.json();

    if (typeof body.url !== 'string' || body.url.length > 4096) {
      return NextResponse.json(
        { error: 'Please enter a valid video URL.' },
        { status: 400 }
      );
    }

    let url: URL;

    try {
      url = new URL(body.url);
    } catch {
      return NextResponse.json(
        { error: 'Invalid URL.' },
        { status: 400 }
      );
    }

    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      (url.port && url.port !== '443') ||
      !ALLOWED_DOMAINS.some(
        domain =>
          url.hostname === domain ||
          url.hostname.endsWith(`.${domain}`)
      )
    ) {
      return NextResponse.json(
        { error: 'This video source is not supported.' },
        { status: 400 }
      );
    }

    const format = body.format === 'mp3' ? 'mp3' : 'mp4';
    const audioQuality = format === 'mp3' ? String(body.audioQuality || '192K').toUpperCase() : null;

    if (format === 'mp3' && !ALLOWED_AUDIO_QUALITIES.includes(audioQuality!)) {
      return NextResponse.json({ error: 'Invalid MP3 audio bitrate.' }, { status: 400 });
    }

    const height = format === 'mp4'
      ? Number(body.height ?? 1080)
      : null;

    if (format === 'mp4' && !ALLOWED_HEIGHTS.includes(height!)) {
      return NextResponse.json(
        { error: 'Invalid video resolution.' },
        { status: 400 }
      );
    }

    const activeJobs = listJobs().filter(
      (job: any) =>
        job.status === 'queued' || job.status === 'running'
    );

    if (activeJobs.length >= 10) {
      return NextResponse.json(
        { error: 'Download queue is full. Try again later.' },
        { status: 429 }
      );
    }

    const job = {
      id: crypto.randomUUID(),
      type: 'download',
      sourceUrl: url.toString(),
      sourceName: url.hostname,
      format,
      height,
      audioQuality,
      status: 'queued',
      progress: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    writeJob(job);

    return NextResponse.json({ id: job.id });
  } catch {
       return NextResponse.json(
      { error: 'Could not create download job.' },
      { status: 500 }
    );
  }
}