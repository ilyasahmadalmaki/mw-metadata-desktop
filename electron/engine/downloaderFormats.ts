/**
 * Pure downloader helpers (Phase 12) — no Electron import, so the unit
 * suite can test them under plain Node. The process-spawning half lives
 * in downloader.ts and re-exports these types.
 *
 * Covers: format-list parsing from a raw `-J` JSON object, custom-option
 * validation, byte/time formatting, and download-progress line parsing.
 */
export interface DownloaderFormat {
  /** yt-dlp format id (video) or 'best' for the merged best-quality entry. */
  id: string
  /** 'video' entries merge video + best audio; 'audio' entries are audio-only. */
  kind: 'video' | 'audio'
  label: string
  /** Human size, e.g. '~84 MB' or 'unknown size'. */
  sizeLabel: string
  /** Estimated total bytes (video + audio for merged entries), null when unknown. */
  estimatedBytes: number | null
  /** The exact yt-dlp -f selector passed to the download. */
  selector: string
  height: number | null
  ext: string
  /** Video codec short name (avc1/vp9/av01) or audio codec (mp4a/opus). */
  codec: string
}

export interface DownloaderInfo {
  id: string
  title: string
  uploader: string | null
  durationSeconds: number | null
  viewCount: number | null
  thumbnailUrl: string | null
  webpageUrl: string
  videoFormats: DownloaderFormat[]
  audioFormats: DownloaderFormat[]
}

export interface DownloaderSearchEntry {
  id: string
  title: string
  uploader: string | null
  durationSeconds: number | null
  viewCount: number | null
  thumbnailUrl: string | null
  url: string
}

export type DownloadOutputFormat = 'auto' | 'mp4' | 'webm' | 'mkv'

export interface DownloadOptions {
  /** Video ('video') or audio-only ('audio') download. */
  mode: 'video' | 'audio'
  /** The format selector from the picker (DownloaderFormat.selector). */
  formatSelector: string
  /** Start/end in seconds; null = whole video. */
  rangeStartSeconds: number | null
  rangeEndSeconds: number | null
  subtitles: boolean
  subtitleLang: string
  outputFormat: DownloadOutputFormat
  /** Raw custom yt-dlp options from the text field (validated). */
  customOptions: string
}

export type DownloadStatus =
  | 'starting'
  | 'downloading'
  | 'merging'
  | 'done'
  | 'cancelled'
  | 'failed'

export interface DownloadProgress {
  jobId: string
  status: DownloadStatus
  /** 0-100 while downloading; 100 when done. */
  percent: number
  downloadedBytes: number | null
  totalBytes: number | null
  speedLabel: string | null
  etaLabel: string | null
  message: string
  /** Final saved file path, set on 'done'. */
  filePath: string | null
  /** Error text, set on 'failed'. */
  error: string | null
}

export class DownloaderError extends Error {
  readonly code:
    | 'binaries_missing'
    | 'invalid_url'
    | 'not_found'
    | 'blocked_option'
    | 'timeout'
    | 'cancelled'
    | 'failed'

  constructor(
    code: DownloaderError['code'],
    message: string,
  ) {
    super(message)
    this.name = 'DownloaderError'
    this.code = code
  }
}

/* ---------------- formatting ---------------- */

export function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes <= 0) return 'unknown size'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `~${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
}

export function formatSeconds(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m)
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

function codecShort(codec: string | undefined): string {
  if (!codec) return ''
  if (codec.startsWith('avc1')) return 'AVC'
  if (codec.startsWith('vp09') || codec.startsWith('vp9')) return 'VP9'
  if (codec.startsWith('av01')) return 'AV1'
  if (codec.startsWith('mp4a')) return 'AAC'
  if (codec.startsWith('opus')) return 'Opus'
  return codec.split('.')[0]
}

/** Best audio stream to merge with a video format (mp4-compatible first). */
function bestAudioForMerge(formats: Record<string, unknown>[]): Record<string, unknown> | null {
  const audioOnly = formats.filter(
    (f) => (f.vcodec === 'none' || f.vcodec === undefined) && f.acodec !== 'none' && f.acodec !== undefined,
  )
  if (audioOnly.length === 0) return null
  const m4a = audioOnly.filter((f) => f.ext === 'm4a')
  const pool = m4a.length > 0 ? m4a : audioOnly
  return [...pool].sort((a, b) => Number(b.abr ?? 0) - Number(a.abr ?? 0))[0] ?? null
}

function estimatedSize(format: Record<string, unknown>, durationSeconds: number | null): number | null {
  if (typeof format.filesize === 'number') return format.filesize
  if (typeof format.filesize_approx === 'number') return format.filesize_approx
  if (typeof format.tbr === 'number' && durationSeconds) {
    return Math.round(((format.tbr * 1000) / 8) * durationSeconds)
  }
  return null
}

/**
 * Turn a raw `-J` JSON object into the picker's format lists.
 *
 * Video entries: one per height, the best mp4 video-only format by
 * bitrate (YouTube serves no combined AV formats for most videos any
 * more, so every entry merges its video stream with the best audio).
 * Audio entries: every audio-only format, best bitrate first.
 */
export function parseFormats(info: Record<string, unknown>): {
  videoFormats: DownloaderFormat[]
  audioFormats: DownloaderFormat[]
} {
  const raw = info.formats
  const formats = Array.isArray(raw) ? (raw as Record<string, unknown>[]) : []
  const durationSeconds =
    typeof info.duration === 'number' ? info.duration : null
  const mergeAudio = bestAudioForMerge(formats)
  const mergeAudioBytes = mergeAudio
    ? estimatedSize(mergeAudio, durationSeconds)
    : null
  const mergeAudioId = mergeAudio ? String(mergeAudio.format_id) : 'bestaudio'

  const videoOnly = formats.filter(
    (f) => f.vcodec !== 'none' && f.vcodec !== undefined && (f.acodec === 'none' || f.acodec === undefined),
  )
  // Best mp4 video stream per height (mp4 merges cleanly with m4a audio).
  const byHeight = new Map<number, Record<string, unknown>>()
  for (const f of videoOnly) {
    if (f.ext !== 'mp4') continue
    const height = typeof f.height === 'number' ? f.height : 0
    if (height <= 0) continue
    const current = byHeight.get(height)
    if (!current || Number(f.tbr ?? 0) > Number(current.tbr ?? 0)) {
      byHeight.set(height, f)
    }
  }
  const heights = [...byHeight.keys()].sort((a, b) => b - a)
  const videoFormats: DownloaderFormat[] = []
  if (heights.length > 0) {
    videoFormats.push({
      id: 'best',
      kind: 'video',
      label: 'Best quality (merged video + audio)',
      sizeLabel: 'largest file',
      estimatedBytes: null,
      selector: 'bv*+ba/b',
      height: heights[0],
      ext: 'mp4',
      codec: 'auto',
    })
  }
  for (const height of heights) {
    const f = byHeight.get(height) as Record<string, unknown>
    const videoBytes = estimatedSize(f, durationSeconds)
    const total =
      videoBytes !== null && mergeAudioBytes !== null
        ? videoBytes + mergeAudioBytes
        : (videoBytes ?? mergeAudioBytes)
    videoFormats.push({
      id: String(f.format_id),
      kind: 'video',
      label: `${height}p MP4 (${codecShort(String(f.vcodec ?? ''))})`,
      sizeLabel: formatBytes(total),
      estimatedBytes: total,
      selector: `${String(f.format_id)}+${mergeAudioId}/b`,
      height,
      ext: 'mp4',
      codec: codecShort(String(f.vcodec ?? '')),
    })
  }

  const audioOnly = formats
    .filter(
      (f) => (f.vcodec === 'none' || f.vcodec === undefined) && f.acodec !== 'none' && f.acodec !== undefined,
    )
    .sort((a, b) => Number(b.abr ?? 0) - Number(a.abr ?? 0))
  const audioFormats: DownloaderFormat[] = audioOnly.map((f) => {
    const abr = typeof f.abr === 'number' ? Math.round(f.abr) : null
    const bytes = estimatedSize(f, durationSeconds)
    return {
      id: String(f.format_id),
      kind: 'audio',
      label: abr ? `${abr} kbps ${String(f.ext).toUpperCase()} (${codecShort(String(f.acodec ?? ''))})` : `${String(f.ext).toUpperCase()} audio`,
      sizeLabel: formatBytes(bytes),
      estimatedBytes: bytes,
      selector: String(f.format_id),
      height: null,
      ext: String(f.ext ?? ''),
      codec: codecShort(String(f.acodec ?? '')),
    }
  })

  return { videoFormats, audioFormats }
}

export function toDownloaderInfo(raw: Record<string, unknown>): DownloaderInfo {
  const thumbs = Array.isArray(raw.thumbnails)
    ? (raw.thumbnails as Record<string, unknown>[])
    : []
  const thumb = thumbs.length > 0 ? thumbs[thumbs.length - 1] : null
  const { videoFormats, audioFormats } = parseFormats(raw)
  return {
    id: String(raw.id ?? ''),
    title: String(raw.title ?? 'Untitled video'),
    uploader: typeof raw.uploader === 'string' ? raw.uploader : null,
    durationSeconds: typeof raw.duration === 'number' ? raw.duration : null,
    viewCount: typeof raw.view_count === 'number' ? raw.view_count : null,
    thumbnailUrl: thumb && typeof thumb.url === 'string' ? thumb.url : null,
    webpageUrl: typeof raw.webpage_url === 'string' ? raw.webpage_url : '',
    videoFormats,
    audioFormats,
  }
}

export function toSearchEntry(raw: Record<string, unknown>): DownloaderSearchEntry {
  const thumbs = Array.isArray(raw.thumbnails)
    ? (raw.thumbnails as Record<string, unknown>[])
    : []
  const thumb = thumbs.length > 0 ? thumbs[thumbs.length - 1] : null
  return {
    id: String(raw.id ?? ''),
    title: String(raw.title ?? 'Untitled video'),
    uploader: typeof raw.uploader === 'string' ? raw.uploader : null,
    durationSeconds: typeof raw.duration === 'number' ? raw.duration : null,
    viewCount: typeof raw.view_count === 'number' ? raw.view_count : null,
    thumbnailUrl: thumb && typeof thumb.url === 'string' ? thumb.url : null,
    url: typeof raw.webpage_url === 'string' ? raw.webpage_url : `https://youtu.be/${String(raw.id ?? '')}`,
  }
}

/* ---------------- custom options validation ---------------- */

/**
 * Options that must never come from the user's free-text field:
 * code execution, credential files, output redirection, config loading,
 * and anything that would change the format or skip the download.
 * The format is always chosen through the picker, never through text.
 */
export const BLOCKED_OPTIONS = [
  '--exec',
  '--exec-before-download',
  '--exec-after-download',
  '--cookies',
  '--cookies-from-browser',
  '--username',
  '--password',
  '--config-location',
  '--config-locations',
  '--batch-file',
  '--load-info-json',
  '--output',
  '--paths',
  '--ffmpeg-location',
  '--js-runtime',
  '--format',
  '--extract-audio',
  '--audio-format',
  '--recode-video',
  '--remux-video',
  '--merge-output-format',
  '--download-sections',
  '--write-subs',
  '--sub-langs',
  '--embed-subs',
  '--simulate',
  '--skip-download',
  '--get-title',
  '--get-id',
  '--get-url',
  '--dump-json',
  '--dump-single-json',
  '--flat-playlist',
  '--no-playlist',
  '--yes-playlist',
]

/** Split a free-text options string on whitespace, honoring double quotes. */
export function tokenizeOptions(input: string): string[] {
  const tokens: string[] = []
  let current = ''
  let inQuotes = false
  for (const ch of input) {
    if (ch === '"') {
      inQuotes = !inQuotes
      continue
    }
    if (!inQuotes && /\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current)
        current = ''
      }
      continue
    }
    current += ch
  }
  if (current.length > 0) tokens.push(current)
  return tokens
}

export function validateCustomOptions(input: string): string[] {
  const tokens = tokenizeOptions(input.trim())
  for (const token of tokens) {
    const flag = token.split('=')[0]
    const short = token.length === 2 && token.startsWith('-') ? token : null
    if (
      BLOCKED_OPTIONS.includes(flag) ||
      (short !== null && ['-o', '-f', '-a', '-u', '-p'].includes(short))
    ) {
      throw new DownloaderError(
        'blocked_option',
        `Option "${token}" is not allowed in the custom options field (it is either set by the app or unsafe).`,
      )
    }
  }
  return tokens
}

/* ---------------- progress line parsing ---------------- */

export function parseSizeLabel(label: string): number | null {
  const match = /^([\d.]+)([KMGT]?i?B)$/.exec(label)
  if (!match) return null
  const value = Number(match[1])
  const unit = match[2]
  const factor =
    unit === 'B' ? 1
    : unit === 'KiB' ? 1024
    : unit === 'MiB' ? 1024 ** 2
    : unit === 'GiB' ? 1024 ** 3
    : unit === 'TiB' ? 1024 ** 4
    : unit === 'KB' ? 1000
    : unit === 'MB' ? 1000 ** 2
    : unit === 'GB' ? 1000 ** 3
    : 1
  return Math.round(value * factor)
}

/**
 * Pure decision (Phase 16): was this child exit a user cancel? The
 * `cancelled` flag (set by cancelDownload) wins; the POSIX signal names
 * are the fallback for Linux/macOS runs. Lives here (not downloader.ts)
 * so plain `node --test` can cover it — downloader.ts imports Electron.
 * The Windows case is (cancelled=true, signal=null): on Windows Node
 * never reports the SIGTERM/SIGKILL signal name, so without the flag a
 * cancel was misread as a failure — or as nothing at all.
 */
export function isCancelledClose(cancelled: boolean, signal: NodeJS.Signals | null): boolean {
  return cancelled || signal === 'SIGTERM' || signal === 'SIGKILL'
}

/**
 * Parse a yt-dlp progress line:
 *   [download]  45.2% of 1.23GiB at 2.10MiB/s ETA 00:30
 * Returns null for any other line.
 */
export function parseDownloadProgressLine(line: string): {
  percent: number
  totalBytes: number | null
  speedLabel: string | null
  etaLabel: string | null
} | null {
  const match = /\[download\]\s+(\d+(?:\.\d+)?)% of\s+(\S+)(?:\s+at\s+(\S+))?(?:\s+ETA\s+(\S+))?/.exec(line)
  if (!match) return null
  const percent = Number(match[1])
  const totalRaw = match[2] ?? ''
  return {
    percent,
    totalBytes: parseSizeLabel(totalRaw),
    speedLabel: match[3] ?? null,
    etaLabel: match[4] ?? null,
  }
}
