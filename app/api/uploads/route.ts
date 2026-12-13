import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { config, ensureDirs } from '@/shared/config.mjs';
import { uploadPartPath, writeUpload } from '@/shared/store.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const size = Number(body?.size);
  const name = String(body?.name ?? 'upload').slice(0, 200);
  if (!Number.isFinite(size) || size <= 0) return NextResponse.json({ error: 'Invalid file size.' }, { status: 400 });
  if (size > config.maxUploadBytes)
    return NextResponse.json({ error: `File is too large. The limit is ${Math.round(config.maxUploadBytes / 1048576)} MB.` }, { status: 413 });
  ensureDirs();
  const id = crypto.randomUUID();
  fs.writeFileSync(uploadPartPath(id), '');
  writeUpload({ id, name, size, status: 'uploading', createdAt: Date.now() });
  return NextResponse.json({ id, chunkBytes: config.chunkBytes });
}
