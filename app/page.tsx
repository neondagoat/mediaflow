
'use client';

import { useRef, useState } from 'react';

type Info = {
  name: string;
  size: number;
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  hasVideo: boolean;
  allowedHeights: number[];
};

type Job = {
  id: string;
  status: string;
  progress: number;
  error?: string;
  queuePosition?: number;
  outputSize?: number;
};

type ExtractInfo = {
  title: string;
  thumbnail: string | null;
  duration: number | null;
  uploader: string;
  source: string;
  originalHeight: number | null;
  availableHeights: number[];
  mp4Available: boolean;
  mp3Available: boolean;
};

type Format = 'mp4' | 'mp3';
type DownloadPhase = 'idle' | 'submitting' | 'queued' | 'running' | 'done';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const mb = (n: number) => (n / 1048576).toFixed(1) + ' MB';
const mins = (s: number) =>
  `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : 'Something went wrong.';
}

async function uploadFile(
  file: File,
  onPct: (n: number) => void
): Promise<string> {
  const r = await fetch('/api/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: file.name, size: file.size }),
  });

  const j = await r.json();
  if (!r.ok) throw new Error(j.error || 'Upload failed.');

  const { id, chunkBytes } = j;
  let offset = 0;
  let failures = 0;

  while (offset < file.size) {
    const end = Math.min(offset + chunkBytes, file.size);

    const res = await fetch(`/api/uploads/${id}?offset=${offset}`, {
      method: 'PATCH',
      body: file.slice(offset, end),
    }).catch(() => null);

    if (res && res.ok) {
      offset = end;
      onPct(Math.round((offset / file.size) * 100));
      failures = 0;
      continue;
    }

    if (++failures > 5) {
      throw new Error('Upload failed after several retries.');
    }

    const s = await fetch(`/api/uploads/${id}`)
      .then((x) => x.json())
      .catch(() => null);

    if (s && typeof s.received === 'number') {
      offset = s.received;
    }

    await sleep(500 * failures);
  }

  return id;
}

export default function Home() {
  const [activeTab, setActiveTab] = useState<'download' | 'convert'>('download');

  // URL downloader
  const [url, setUrl] = useState('');
  const [format, setFormat] = useState<Format>('mp4');
  const [downloadHeight, setDownloadHeight] = useState('1080');
  const [audioQuality, setAudioQuality] = useState('192K');
  const [downloadPhase, setDownloadPhase] = useState<DownloadPhase>('idle');
  const [downloadJob, setDownloadJob] = useState<Job | null>(null);
  const [downloadError, setDownloadError] = useState('');
  const [videoInfo, setVideoInfo] = useState<ExtractInfo | null>(null);
  const [extractBusy, setExtractBusy] = useState(false);

  // Local file converter
  const [phase, setPhase] = useState<
    'idle' | 'uploading' | 'probing' | 'ready' | 'converting' | 'done'
  >('idle');
  const [pct, setPct] = useState(0);
  const [uploadId, setUploadId] = useState('');
  const [info, setInfo] = useState<Info | null>(null);
  const [height, setHeight] = useState('');
  const [outputFormat, setOutputFormat] = useState<Format>('mp4');
  const [convertAudioQuality, setConvertAudioQuality] = useState('192K');
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState('');

  const input = useRef<HTMLInputElement>(null);

  const downloadBusy =
    downloadPhase === 'submitting' ||
    downloadPhase === 'queued' ||
    downloadPhase === 'running';

  const converterBusy =
    phase === 'uploading' ||
    phase === 'probing' ||
    phase === 'converting';

  async function fetchVideo(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setDownloadError('');
    setVideoInfo(null);
    setDownloadJob(null);
    setDownloadPhase('idle');
    setExtractBusy(true);

    try {
      const response = await fetch('/api/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url.trim() }),
      });

      const data: ExtractInfo & { error?: string } = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Could not fetch video information.');
      }

      if (!data.mp4Available && !data.mp3Available) {
        throw new Error('No supported download formats were found.');
      }

      setVideoInfo(data);

      const heights = Array.isArray(data.availableHeights)
        ? data.availableHeights
        : [];

      setFormat(
        data.mp4Available && heights.length > 0
          ? 'mp4'
          : data.mp3Available
            ? 'mp3'
            : 'mp4'
      );

      if (heights.length > 0) {
        setDownloadHeight(
          String(heights.includes(1080) ? 1080 : Math.max(...heights))
        );
      }
    } catch (e) {
      setDownloadError(errorMessage(e));
    } finally {
      setExtractBusy(false);
    }
  }

  async function startDownload() {
    if (!videoInfo) {
      setDownloadError('Fetch video information first.');
      return;
    }

    if (format === 'mp4' && !videoInfo.mp4Available) {
      setDownloadError('MP4 is not available.');
      return;
    }

    if (
      format === 'mp4' &&
      !videoInfo.availableHeights.includes(Number(downloadHeight))
    ) {
      setDownloadError('Please select an available resolution.');
      return;
    }

    if (format === 'mp3' && !videoInfo.mp3Available) {
      setDownloadError('Audio is not available.');
      return;
    }

    setDownloadError('');
    setDownloadJob(null);
    setDownloadPhase('submitting');

    try {
      const response = await fetch('/api/downloads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: url.trim(),
          format,
          height: format === 'mp4' ? Number(downloadHeight) : null,
          audioQuality: format === 'mp3' ? audioQuality : null,
        }),
      });

      const created = await response.json();

      if (!response.ok) {
        throw new Error(created.error || 'Could not create download.');
      }

      if (typeof created.id !== 'string') {
        throw new Error('The server did not return a job ID.');
      }

      setDownloadPhase('queued');

      for (;;) {
        await sleep(1200);

        const response = await fetch(`/api/jobs/${created.id}`, {
          cache: 'no-store',
        });

        const status = await response.json();

        if (!response.ok) {
          throw new Error(status.error || 'Could not check download progress.');
        }

        const current: Job = { ...status, id: created.id };
        setDownloadJob(current);

        if (current.status === 'done') {
          setDownloadPhase('done');

          const downloadLink = document.createElement('a');
          downloadLink.href = `/api/jobs/${created.id}/download`;
          downloadLink.download = '';
          downloadLink.style.display = 'none';
          document.body.appendChild(downloadLink);
          downloadLink.click();
          downloadLink.remove();

          return;
        }

        if (current.status === 'failed' || current.status === 'expired') {
          throw new Error(
            current.error || 'The download could not be completed.'
          );
        }

        setDownloadPhase(
          current.status === 'running' ? 'running' : 'queued'
        );
      }
    } catch (e) {
      setDownloadPhase('idle');
      setDownloadError(errorMessage(e));
    }
  }

  async function onFile(file: File) {
    setError('');
    setJob(null);
    setInfo(null);
    setUploadId('');
    setPct(0);
    setHeight('');
    setOutputFormat('mp4');
    setConvertAudioQuality('192K');
    setPhase('uploading');

    try {
      const id = await uploadFile(file, setPct);

      setUploadId(id);
      setPhase('probing');

      const r = await fetch(`/api/uploads/${id}/probe`, {
        method: 'POST',
      });

      const j = await r.json();

      if (!r.ok) {
        throw new Error(j.error || 'Could not inspect the file.');
      }

      setInfo(j);
      setPhase('ready');
    } catch (e) {
      setError(errorMessage(e));
      setUploadId('');
      setPhase('idle');
    }
  }

  async function convert() {
    if (!uploadId || !info) {
      setError('Upload and inspect a video first.');
      return;
    }

    if (outputFormat === 'mp3' && !info.hasAudio) {
      setError('This video does not contain an audio stream.');
      return;
    }

    setError('');
    setJob(null);

    try {
      const r = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uploadId,
          format: outputFormat,
          height:
            outputFormat === 'mp4' && height
              ? Number(height)
              : null,
          audioQuality:
            outputFormat === 'mp3'
              ? convertAudioQuality
              : null,
        }),
      });

      const j = await r.json();

      if (!r.ok) {
        throw new Error(j.error || 'Could not create conversion.');
      }

      if (typeof j.id !== 'string') {
        throw new Error('The server did not return a job ID.');
      }

      setPhase('converting');

      for (;;) {
        await sleep(1000);

        const response = await fetch(`/api/jobs/${j.id}`, {
          cache: 'no-store',
        });

        const s: Job = await response.json();

        if (!response.ok) {
          throw new Error(
            s.error || 'Could not check conversion progress.'
          );
        }

        setJob({ ...s, id: j.id });

        if (s.status === 'done') {
          setPhase('done');

          const link = document.createElement('a');
          link.href = `/api/jobs/${j.id}/download`;
          link.download = '';
          link.style.display = 'none';
          document.body.appendChild(link);
          link.click();
          link.remove();

          return;
        }

        if (s.status === 'failed' || s.status === 'expired') {
          throw new Error(s.error || 'The conversion expired.');
        }
      }
    } catch (e) {
      setError(errorMessage(e));
      setPhase('ready');
    }
  }

  return (
    <div className="site-shell">
      <header className="topbar">
        <a className="brand" href="/">
          <span className="brand-icon">M</span>
          <span>
            mediaflow<span className="brand-dot">.</span>
          </span>
        </a>

        <nav className="top-nav">
          <a href="#tools">Tools</a>
          <a href="#how-it-works">How it works</a>
        </nav>

        <div className="header-status">
          <span className="status-dot" />
          Local processing
        </div>
      </header>

      <main className="main-content">
        <section className="hero">
          <div className="eyebrow">
            <span className="eyebrow-mark">✳</span>
            ONE WORKSPACE. EVERY FORMAT.
          </div>

          <h1>
            Your media.
            <br />
            <span>Without the friction.</span>
          </h1>

          <p className="hero-description">
            Download permitted media and convert your files.
            Everything you need, in one simple workspace.
          </p>
        </section>

        <section className="tool-card" id="tools">
          <div className="tool-tabs">
            <button
              type="button"
              className={`tool-tab ${activeTab === 'download' ? 'active' : ''}`}
              onClick={() => setActiveTab('download')}
            >
              <span className="tab-icon">↓</span>
              Video downloader
            </button>

            <button
              type="button"
              className={`tool-tab ${activeTab === 'convert' ? 'active' : ''}`}
              onClick={() => setActiveTab('convert')}
            >
              <span className="tab-icon">⇄</span>
              File converter
            </button>
          </div>

          {activeTab === 'download' && (
            <div className="tool-body">
              <div className="section-heading">
                <div>
                  <span className="section-kicker">DOWNLOAD TOOL</span>
                  <h2>Paste your video link</h2>
                  <p>Enter a supported public video URL.</p>
                </div>
                <span className="feature-icon">↗</span>
              </div>

              <form onSubmit={fetchVideo}>
                <label className="field-label" htmlFor="video-url">
                  VIDEO URL
                </label>

                <div className="url-field">
                  <span className="url-symbol">↗</span>

                  <input
                    id="video-url"
                    type="url"
                    placeholder="https://example.com/video..."
                    value={url}
                    onChange={(e) => {
                      setUrl(e.target.value);
                      setVideoInfo(null);
                      setDownloadJob(null);
                      setDownloadPhase('idle');
                      setDownloadError('');
                    }}
                    disabled={extractBusy || downloadBusy}
                    required
                    maxLength={4096}
                  />

                  {url && (
                    <button
                      type="button"
                      className="clear-url"
                      onClick={() => {
                        setUrl('');
                        setVideoInfo(null);
                        setDownloadJob(null);
                        setDownloadPhase('idle');
                        setDownloadError('');
                      }}
                      disabled={extractBusy || downloadBusy}
                    >
                      Clear
                    </button>
                  )}
                </div>

                <button
                  className="primary-button"
                  type="submit"
                  disabled={extractBusy || downloadBusy || !url.trim()}
                >
                  {extractBusy
                    ? 'Fetching video information...'
                    : 'Fetch video information'}
                  <span>→</span>
                </button>
              </form>

              {videoInfo && (
                <div className="video-preview">
                  <div className="video-preview-top">
                    {videoInfo.thumbnail ? (
                      <img
                        className="video-thumbnail"
                        src={videoInfo.thumbnail}
                        alt={videoInfo.title}
                      />
                    ) : (
                      <div className="video-preview-placeholder">
                        No thumbnail available
                      </div>
                    )}

                    <div className="video-preview-copy">
                      <span className="section-kicker">VIDEO FOUND</span>
                      <strong>{videoInfo.title}</strong>
                      <p>
                        {videoInfo.uploader} ·{' '}
                        {videoInfo.duration !== null
                          ? mins(videoInfo.duration)
                          : 'Duration unavailable'}
                      </p>
                      <p>{videoInfo.source}</p>
                    </div>
                  </div>

                  <div className="options-grid">
                    <div className="option-group">
                      <label className="field-label">FORMAT</label>

                      <div className="segmented">
                        <button
                          type="button"
                          className={format === 'mp4' ? 'selected' : ''}
                          disabled={
                            downloadBusy ||
                            !videoInfo.mp4Available ||
                            videoInfo.availableHeights.length === 0
                          }
                          onClick={() => setFormat('mp4')}
                        >
                          MP4 <span>Video</span>
                        </button>

                        <button
                          type="button"
                          className={format === 'mp3' ? 'selected' : ''}
                          disabled={downloadBusy || !videoInfo.mp3Available}
                          onClick={() => setFormat('mp3')}
                        >
                          MP3 <span>Audio</span>
                        </button>
                      </div>
                    </div>

                    {format === 'mp4' && (
                      <div className="option-group">
                        <label className="field-label" htmlFor="quality">
                          VIDEO QUALITY
                        </label>

                        <select
                          id="quality"
                          className="quality-select"
                          value={downloadHeight}
                          onChange={(e) =>
                            setDownloadHeight(e.target.value)
                          }
                          disabled={downloadBusy}
                        >
                          {videoInfo.availableHeights.map((h) => (
                            <option key={h} value={String(h)}>
                              {h}p
                              {h === 2160
                                ? ' 4K'
                                : h === 1440
                                  ? ' 2K'
                                  : h === 1080
                                    ? ' Full HD'
                                    : h === 720
                                      ? ' HD'
                                      : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {format === 'mp3' && (
                      <div className="option-group">
                        <label
                          className="field-label"
                          htmlFor="audio-quality"
                        >
                          MP3 AUDIO BITRATE
                        </label>

                        <select
                          id="audio-quality"
                          className="quality-select"
                          value={audioQuality}
                          onChange={(e) =>
                            setAudioQuality(e.target.value)
                          }
                          disabled={downloadBusy}
                        >
                          <option value="64K">64 kbps</option>
                          <option value="96K">96 kbps</option>
                          <option value="128K">128 kbps</option>
                          <option value="192K">192 kbps</option>
                          <option value="256K">256 kbps</option>
                          <option value="320K">320 kbps</option>
                        </select>

                        <p className="permission-note">
                          Higher bitrates cannot restore quality missing
                          from the original audio.
                        </p>
                      </div>
                    )}
                  </div>

                  <p className="permission-note">
                    Only qualities actually available for this video can
                    be selected and downloaded.
                  </p>

                  <p className="permission-note">
                    Your browser will automatically download your file
                    when processing is complete.
                  </p>

                  <button
                    type="button"
                    className="primary-button"
                    disabled={
                      downloadBusy ||
                      (format === 'mp4'
                        ? !videoInfo.mp4Available ||
                          !videoInfo.availableHeights.includes(
                            Number(downloadHeight)
                          )
                        : !videoInfo.mp3Available)
                    }
                    onClick={() => void startDownload()}
                  >
                    Download {format.toUpperCase()}
                    <span>↓</span>
                  </button>
                </div>
              )}

              {downloadBusy && (
                <div className="progress-card">
                  <div className="progress-heading">
                    <span>
                      {downloadPhase === 'queued'
                        ? 'Waiting in queue'
                        : 'Processing media'}
                    </span>
                    <strong>{downloadJob?.progress ?? 0}%</strong>
                  </div>

                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{
                        width: `${downloadJob?.progress ?? 0}%`,
                      }}
                    />
                  </div>

                  <p>
                    {downloadPhase === 'queued'
                      ? `Your job is queued. Position: ${
                          downloadJob?.queuePosition ?? 'calculating'
                        }.`
                      : 'Your download is being prepared. Your browser will instantly download your file when processing finishes.'}
                  </p>
                </div>
              )}

              {downloadPhase === 'done' && downloadJob && (
                <div className="success-card">
                  <div className="success-icon">✓</div>

                  <div className="success-copy">
                    <strong>Your file is ready</strong>
                    <span>
                      {downloadJob.outputSize
                        ? mb(downloadJob.outputSize)
                        : 'Download complete'}
                    </span>
                  </div>

                  <a
                    className="download-button"
                    href={`/api/jobs/${downloadJob.id}/download`}
                  >
                    Download {format.toUpperCase()} ↓
                  </a>
                </div>
              )}

              {downloadError && (
                <p className="error-message" role="alert">
                  {downloadError}
                </p>
              )}

              <p className="permission-note">
                Only download content you own or are authorized to save.
                Protected or private media is not supported.
              </p>
            </div>
          )}

          {activeTab === 'convert' && (
            <div className="tool-body">
              <div className="section-heading">
                <div>
                  <span className="section-kicker">FILE CONVERTER</span>
                  <h2>Convert your video</h2>
                  <p>
                    Upload a video from your device and convert it to MP4
                    or MP3.
                  </p>
                </div>
                <span className="feature-icon">⇄</span>
              </div>

              <div className="upload-area">
                <input
                  ref={input}
                  type="file"
                  accept="video/*"
                  disabled={converterBusy}
                  onChange={(e) => {
                    const file = e.currentTarget.files?.[0];
                    e.currentTarget.value = '';
                    if (file) void onFile(file);
                  }}
                />

                <div className="upload-symbol">↑</div>
                <strong>Choose a video file</strong>
                <span>
                  MP4, MOV, MKV and other supported video files
                </span>

                <button
                  type="button"
                  className="secondary-button"
                  disabled={converterBusy}
                  onClick={() => input.current?.click()}
                >
                  Browse files
                </button>
              </div>

              {phase === 'uploading' && (
                <div className="progress-card">
                  <div className="progress-heading">
                    <span>Uploading video</span>
                    <strong>{pct}%</strong>
                  </div>

                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              )}

              {phase === 'probing' && (
                <p className="muted-message">
                  Inspecting video file...
                </p>
              )}

              {info && phase !== 'idle' && (
                <div className="file-details">
                  <div>
                    <strong>{info.name}</strong>
                    <p>
                      {mb(info.size)} · {mins(info.duration)} ·{' '}
                      {info.width} × {info.height}
                    </p>
                  </div>

                  <label className="quality-label">
                    OUTPUT FORMAT
                    <select
                      value={outputFormat}
                      disabled={converterBusy || phase === 'done'}
                      onChange={(e) =>
                        setOutputFormat(e.target.value as Format)
                      }
                    >
                      <option value="mp4">MP4 - Video</option>
                      <option value="mp3" disabled={!info.hasAudio}>
                        MP3 - Audio
                      </option>
                    </select>
                  </label>

                  {outputFormat === 'mp4' && (
                    <label className="quality-label">
                      OUTPUT RESOLUTION
                      <select
                        value={height}
                        disabled={converterBusy || phase === 'done'}
                        onChange={(e) => setHeight(e.target.value)}
                      >
                        <option value="">
                          Original ({info.height}p)
                        </option>

                        {info.allowedHeights
                          .filter((h) => h < info.height)
                          .map((h) => (
                            <option key={h} value={h}>
                              {h}p
                            </option>
                          ))}
                      </select>
                    </label>
                  )}

                  {outputFormat === 'mp3' && (
                    <label className="quality-label">
                      MP3 AUDIO BITRATE
                      <select
                        value={convertAudioQuality}
                        disabled={converterBusy || phase === 'done'}
                        onChange={(e) =>
                          setConvertAudioQuality(e.target.value)
                        }
                      >
                        <option value="64K">64 kbps</option>
                        <option value="96K">96 kbps</option>
                        <option value="128K">128 kbps</option>
                        <option value="192K">192 kbps</option>
                        <option value="256K">256 kbps</option>
                        <option value="320K">320 kbps</option>
                      </select>
                    </label>
                  )}

                  {phase !== 'done' && (
                    <button
                      type="button"
                      className="primary-button"
                      disabled={
                        converterBusy ||
                        (outputFormat === 'mp3' && !info.hasAudio)
                      }
                      onClick={() => void convert()}
                    >
                      Convert to {outputFormat.toUpperCase()}
                      <span>→</span>
                    </button>
                  )}
                </div>
              )}

              {phase === 'converting' && (
                <div className="progress-card">
                  <div className="progress-heading">
                    <span>
                      {job?.status === 'queued'
                        ? `Queued · Position ${job.queuePosition ?? '?'}`
                        : 'Converting media'}
                    </span>
                    <strong>{job?.progress ?? 0}%</strong>
                  </div>

                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ width: `${job?.progress ?? 0}%` }}
                    />
                  </div>
                </div>
              )}

              {phase === 'done' && job && (
                <div className="success-card">
                  <div className="success-icon">✓</div>

                  <div className="success-copy">
                    <strong>Conversion complete</strong>
                    <span>
                      {job.outputSize
                        ? mb(job.outputSize)
                        : `${outputFormat.toUpperCase()} ready`}
                    </span>
                  </div>

                  <a
                    className="download-button"
                    href={`/api/jobs/${job.id}/download`}
                  >
                    Download {outputFormat.toUpperCase()} ↓
                  </a>
                </div>
              )}

              {error && (
                <p className="error-message" role="alert">
                  {error}
                </p>
              )}

              <p className="permission-note">
                Your uploaded file is processed locally and removed
                automatically according to your retention settings.
              </p>
            </div>
          )}
        </section>

        <section className="platform-section">
          <p className="section-kicker">BUILT FOR YOUR WORKFLOW</p>

          <div className="platform-list">
            <span>YouTube</span>
            <span>TikTok</span>
            <span>Instagram</span>
            <span>Reddit</span>
            <span>X</span>
            <span>Pinterest</span>
          </div>

          <p className="platform-note">
            Availability depends on source support and permission to
            download.
          </p>
        </section>

        <section className="how-section" id="how-it-works">
          <span className="section-kicker">SIMPLE BY DESIGN</span>
          <h2>Three steps. That's it.</h2>

          <div className="steps-grid">
            <div className="step-card">
              <span>01</span>
              <h3>Paste or upload</h3>
              <p>
                Enter a supported public URL or select a video from
                your device.
              </p>
            </div>

            <div className="step-card">
              <span>02</span>
              <h3>Choose your format</h3>
              <p>
                Select MP4 or MP3 and choose an available video
                resolution.
              </p>
            </div>

            <div className="step-card">
              <span>03</span>
              <h3>Get your file</h3>
              <p>
                Follow processing progress and download your finished
                file.
              </p>
            </div>
          </div>
        </section>

        <footer className="footer">
          <a className="brand footer-brand" href="/">
            <span className="brand-icon">M</span>
            <span>
              mediaflow<span className="brand-dot">.</span>
            </span>
          </a>

          <span>MediaFlow · Your media workspace</span>
        </footer>
      </main>
    </div>
  );
}
