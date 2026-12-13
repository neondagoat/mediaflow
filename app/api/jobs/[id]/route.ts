import { NextResponse } from 'next/server';
import { readJob, listJobs } from '@/shared/store.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const job = readJob(params.id);
  if (!job) return NextResponse.json({ error: 'Job not found (it may have expired).' }, { status: 404 });
  let queuePosition: number | undefined;
  if (job.status === 'queued')
    queuePosition = listJobs().filter((j: any) => (j.status === 'queued' || j.status === 'running') && j.createdAt < job.createdAt).length + 1;
  return NextResponse.json({
    id: job.id, type: job.type, status: job.status, progress: job.progress,
    error: job.error, outputSize: job.outputSize, queuePosition,
  });
}
