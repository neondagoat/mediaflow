
import { spawn } from 'node:child_process';
import { NextResponse } from 'next/server';
import { config } from '@/shared/config.mjs';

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

const QUALITY_LEVELS = [360, 480, 720, 1080, 1440, 2160];

function validateUrl(value: string): URL {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error('Please enter a valid video URL.');
  }

  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');

  const allowed = ALLOWED_DOMAINS.some(
    domain =>
      hostname === domain ||
      hostname.endsWith(`.${domain}`)
  );

  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (url.port && url.port !== '443') ||
    !allowed
  ) {
    throw new Error('This video source is not supported.');
  }

  return url;
}

function extractMetadata(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      config.ytDlp,
      [
        '--ignore-config',
        '--print',
        '%(.{title,thumbnail,duration,uploader,channel})j',
        '--print',
        '%(formats.:.{format_id,height,width,vcodec,acodec,ext,filesize,filesize_approx})j',
        '--skip-download',
        '--no-playlist',
        '--no-warnings',
        '--socket-timeout', '15',
        '--retries', '1',
        '--extractor-retries', '1',
        url,
      ],
      {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timeout = setTimeout(() => {
      child.kill();

      finish(() =>
        reject(new Error('Video information request timed out.'))
      );
    }, 30000);

    function finish(callback: () => void) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      callback();
    }

    child.stdout?.on('data', chunk => {
      stdout += String(chunk);

      if (stdout.length > 5_000_000) {
        child.kill();

        finish(() =>
          reject(new Error('Video metadata response is too large.'))
        );
      }
    });

    child.stderr?.on('data', chunk => {
      stderr = (stderr + String(chunk)).slice(-4000);
    });

    child.on('error', error => {
      finish(() => reject(error));
    });

    child.on('close', code => {
      if (code !== 0) {
        finish(() =>
          reject(
            new Error(
              stderr.trim().slice(-500) ||
              'Could not retrieve video information.'
            )
          )
        );
        return;
      }

      finish(() => {
        try {
          const lines = stdout
            .split(/\r?\n/)
            .map(line => line.trim())
            .filter(Boolean);

          if (lines.length !== 2) {
            throw new Error('Expected two compact JSON records.');
          }

          const metadata = JSON.parse(lines[0]);
          const formats = JSON.parse(lines[1]);

          if (
            !metadata ||
            typeof metadata !== 'object' ||
            !Array.isArray(formats)
          ) {
            throw new Error('Invalid metadata or format list.');
          }

          resolve(JSON.stringify({
            ...metadata,
            formats,
          }));
        } catch {
          reject(new Error(
            'yt-dlp returned invalid compact metadata. Check its format output.'
          ));
        }
      });
    });
  });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();

    if (
      !body ||
      typeof body.url !== 'string' ||
      body.url.length > 4096
    ) {
      return NextResponse.json(
        { error: 'Please enter a valid video URL.' },
        { status: 400 }
      );
    }

    if (!config.ytDlp) {
      return NextResponse.json(
        { error: 'yt-dlp is not configured.' },
        { status: 500 }
      );
    }

    const url = validateUrl(body.url);

    const raw = await extractMetadata(url.toString());
    const info = JSON.parse(raw);

    if (!info || typeof info !== 'object') {
      throw new Error('Invalid video information returned.');
    }

    const formats = Array.isArray(info.formats)
      ? info.formats
      : [];

    const videoFormats = formats.filter(
      (f: any) =>
        f &&
        f.vcodec &&
        f.vcodec !== 'none' &&
        Number(f.height) > 0
    );

    const audioFormats = formats.filter(
      (f: any) =>
        f &&
        f.acodec &&
        f.acodec !== 'none'
    );

    const maxHeight = videoFormats.length
      ? Math.max(...videoFormats.map((f: any) => Number(f.height)))
      : 0;

    const availableHeights = [...new Set<number>(
      videoFormats
        .map((f: any) => Number(f.height))
        .filter((height: number) =>
          Number.isInteger(height) && QUALITY_LEVELS.includes(height)
        )
    )].sort((a, b) => a - b);

    const thumbnail = typeof info.thumbnail === 'string' &&
      info.thumbnail.startsWith('https://')
        ? info.thumbnail
        : null;

    return NextResponse.json(
      {
        title: String(info.title || 'Untitled video').slice(0, 300),
        thumbnail,
        duration: Number.isFinite(Number(info.duration))
          ? Number(info.duration)
          : null,
        uploader: String(info.uploader || info.channel || 'Unknown').slice(0, 150),
        source: url.hostname,
        originalHeight: maxHeight || null,
                availableHeights,
        mp4Available: videoFormats.length > 0,
        mp3Available: audioFormats.length > 0,
      },
      {
        headers: {
          'Cache-Control': 'no-store',
        },
      }
    );
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : 'Could not retrieve video information.';

    return NextResponse.json(
      { error: message },
      { status: 400 }
    );
  }
}
