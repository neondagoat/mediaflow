
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { NextResponse } from 'next/server';
import { readJob, outputPath } from '@/shared/store.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  props: { params: Promise<{ id: string }> }
) {
  const params = await props.params;
  const job = readJob(params.id);

  if (!job || job.status !== 'done') {
    return NextResponse.json(
      { error: 'This download is not ready or has expired.' },
      { status: 404 }
    );
  }

  const ext = job.outputExt === 'mp3' ? 'mp3' : 'mp4';
  const file = outputPath(job.id, ext);

  if (!fs.existsSync(file)) {
    return NextResponse.json(
      { error: 'The output file is unavailable.' },
      { status: 404 }
    );
  }

  const base = String(job.sourceName || 'mediaflow')
    .replace(/\.[^.]*$/, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .slice(0, 80) || 'mediaflow';

  const stat = fs.statSync(file);
  const stream = fs.createReadStream(file);

  return new Response(
    Readable.toWeb(stream) as unknown as ReadableStream,
    {
      headers: {
        'Content-Type': ext === 'mp3' ? 'audio/mpeg' : 'video/mp4',
        'Content-Length': String(stat.size),
        'Content-Disposition': `attachment; filename="${base}.${ext}"`,
      },
    }
  );
}
