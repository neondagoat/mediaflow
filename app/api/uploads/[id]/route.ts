import { NextResponse } from 'next/server';
import fs from 'node:fs';
import { isValidId, readUpload, writeUpload, uploadPartPath, uploadFilePath } from '@/shared/store.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function receivedBytes(id: string, status: string) {
  try { return fs.statSync(status === 'uploading' ? uploadPartPath(id) : uploadFilePath(id)).size; } catch { return 0; }
}

export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const meta = isValidId(params.id) ? readUpload(params.id) : null;
  if (!meta) return NextResponse.json({ error: 'Upload not found.' }, { status: 404 });
  return NextResponse.json({ received: receivedBytes(meta.id, meta.status), size: meta.size, status: meta.status });
}

// Appends one chunk. The offset must match what the server already has, which makes retries safe.
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const meta = isValidId(params.id) ? readUpload(params.id) : null;
  if (!meta) return NextResponse.json({ error: 'Upload not found.' }, { status: 404 });
  if (meta.status !== 'uploading') return NextResponse.json({ error: 'Upload already finished.' }, { status: 409 });

  const offset = Number(new URL(req.url).searchParams.get('offset'));
  const current = receivedBytes(meta.id, 'uploading');
  if (offset !== current) return NextResponse.json({ error: 'Offset mismatch.', received: current }, { status: 409 });

  const chunk = Buffer.from(await req.arrayBuffer());
  if (chunk.length === 0 || current + chunk.length > meta.size)
    return NextResponse.json({ error: 'Invalid chunk size.', received: current }, { status: 400 });

  fs.appendFileSync(uploadPartPath(meta.id), chunk);
  const received = current + chunk.length;
  if (received === meta.size) {
    fs.renameSync(uploadPartPath(meta.id), uploadFilePath(meta.id));
    writeUpload({ ...meta, status: 'uploaded' });
  }
  return NextResponse.json({ received });
}
