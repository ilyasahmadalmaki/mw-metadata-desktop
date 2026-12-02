/**
 * YouTube Downloader engine (Phase 12) — wraps the bundled yt-dlp + ffmpeg
 * + Node binaries. Runs in the main process; the renderer only sees typed
 * results through IPC. Nothing here touches the YouTube Data API or the
 * author's proxy — downloads go through yt-dlp directly, the same way the
 * standalone ytDownloader app does.
 *
 * Binaries (bundled in the installer via electron-builder extraResources):
 *   bin/win/yt-dlp.exe  — yt-dlp 2026.11.23 (The Unlicense)
 *   bin/win/ffmpeg.exe  — FFmpeg 9.1 essentials build, gyan.dev (LGPL)
 *   bin/win/node.exe    — Node.js v22.23.5 LTS, portable (MIT)
 * A `bin/README.md` in the repo explains how to fetch them; they are NOT
 * committed to git (ffmpeg.exe alone exceeds GitHub's 100 MB file limit).
 *
 * Why Node is bundled: yt-dlp cannot solve YouTube's player challenge
 * without a JavaScript runtime, so info checks AND downloads both fail
 * without `--js-runtime node:<path>` (lesson from ytDownloader / Bringas
 * Cut v2.19). The bundled node.exe guarantees a runtime exists on the
 * user's PC; system Node installs are only fallbacks.
 *
 * Safety rules:
 * - spawn() with an argument array, shell: false — no shell injection.
 * - The output directory is ALWAYS the system Downloads folder; the user
 *   cannot redirect it through options.
 * - Custom yt-dlp options go through a denylist (see BLOCKED_OPTIONS in
 *   downloaderFormats.ts): anything that executes code, reads
 *   credentials, or redirects output is rejected. The format is always
 *   chosen through the picker.
 * - `--no-playlist` on every info/search call: a playlist URL downloads
 *   one video, never the whole playlist (Phase 12 scope: single video).
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readdir, unlink } from 'node:fs/promises'
import { app } from 'electron'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DownloaderError,
  formatSeconds,
  isCancelledClose,
  parseDownloadProgressLine,
  toDownloaderInfo,
  toSearchEntry,
  validateCustomOptions,
} from './downloaderFormats.js'

export type {
  DownloadOptions,
  DownloadOutputFormat,
  DownloadProgress,
  DownloadStatus,
  DownloaderFormat,
  DownloaderInfo,
  DownloaderSearchEntry,
} from './downloaderFormats.js'
export {
  BLOCKED_OPTIONS,
  DownloaderError,
  formatBytes,
  formatSeconds,
  parseDownloadProgressLine,
  parseFormats,
  parseSizeLabel,
  tokenizeOptions,
  validateCustomOptions,
} from './downloaderFormats.js'

/** yt-dlp release pinned for this build. */
export const YT_DLP_VERSION = '2026.11.23'
/** Bundled Node LTS pinned for this build. */
export const BUNDLED_NODE_VERSION = 'v22.23.5'
/** FFmpeg build pinned for this build (gyan.dev essentials). */
export const FFMPEG_VERSION = '9.1'

/* ---------------- binary resolution ---------------- */

export interface DownloaderBinaries {
  ytdlp: string
  ffmpeg: string
  ffmpegDir: string
  node: string | null
  downloadsDir: string
}

function appRoot(): string {
  return app.getAppPath()
}

// The engine compiles to ESM, where `__dirname` does not exist — derive the
// module directory from the file URL instead. This matters because the
// Electron test runner's app.getAppPath() points at the runner directory,
// not the project root (same reason history.ts locates sql-wasm this way).
const moduleDir = path.dirname(fileURLToPath(import.meta.url))
function projectRoot(): string {
  // dist-electron/electron/engine/downloader.js -> project root.
  return path.resolve(moduleDir, '..', '..', '..')
}

function firstExisting(candidates: string[]): string {
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  return candidates[0]
}

function bundledWinPath(name: string): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'bin', 'win', name)
  }
  return firstExisting([
    path.join(appRoot(), 'bin', 'win', name),
    path.join(projectRoot(), 'bin', 'win', name),
  ])
}

function bundledLinuxPath(name: string): string {
  return firstExisting([
    path.join(appRoot(), 'bin', 'linux', name),
    path.join(projectRoot(), 'bin', 'linux', name),
  ])
}

function findOnPath(name: string): string | null {
  const pathEnv = process.env.PATH ?? ''
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue
    const candidate = path.join(dir, process.platform === 'win32' ? `${name}.exe` : name)
    if (existsSync(candidate)) return candidate
  }
  return null
}

/**
 * Node discovery, in order (same order as Bringas Cut v2.19, with the
 * bundled portable Node first so the feature works on a PC that has
 * never installed Node):
 *   1. bundled bin/win/node.exe (Windows) — always shipped with the app
 *   2. node on PATH
 *   3. %ProgramFiles%/nodejs/node.exe and %ProgramFiles(x86)%/nodejs/node.exe
 *   4. ytDownloader's own Node, if the user has that app installed
 *   5. Linux/macOS dev: /usr/bin/node, /usr/local/bin/node
 */
export function discoverNode(): string | null {
  if (process.platform === 'win32') {
    const bundled = bundledWinPath('node.exe')
    if (existsSync(bundled)) return bundled
    const onPath = findOnPath('node')
    if (onPath) return onPath
    for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']]) {
      if (!base) continue
      const candidate = path.join(base, 'nodejs', 'node.exe')
      if (existsSync(candidate)) return candidate
    }
    const localAppData = process.env.LOCALAPPDATA
    const userProfile = process.env.USERPROFILE
    const ytDownloaderCandidates = [
      localAppData ? path.join(localAppData, 'Programs', 'ytDownloader', 'resources', 'node.exe') : null,
      userProfile ? path.join(userProfile, '.ytDownloader', 'node.exe') : null,
    ]
    for (const candidate of ytDownloaderCandidates) {
      if (candidate && existsSync(candidate)) return candidate
    }
    return null
  }
  const onPath = findOnPath('node')
  if (onPath) return onPath
  for (const candidate of ['/usr/bin/node', '/usr/local/bin/node']) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

export function resolveBinaries(): DownloaderBinaries {
  const downloadsDir = app.getPath('downloads')
  if (process.platform === 'win32') {
    const ytdlp = bundledWinPath('yt-dlp.exe')
    const ffmpeg = bundledWinPath('ffmpeg.exe')
    if (!existsSync(ytdlp) || !existsSync(ffmpeg)) {
      throw new DownloaderError(
        'binaries_missing',
        'Downloader binaries are missing. Run `node scripts/fetch-binaries.mjs` in the project folder, then rebuild the installer.',
      )
    }
    return {
      ytdlp,
      ffmpeg,
      ffmpegDir: path.dirname(ffmpeg),
      node: discoverNode(),
      downloadsDir,
    }
  }
  // Dev / test on Linux or macOS: the Linux yt-dlp + system ffmpeg/node.
  const ytdlp = bundledLinuxPath('yt-dlp')
  const ffmpeg = findOnPath('ffmpeg')
  if (!existsSync(ytdlp) || !ffmpeg) {
    throw new DownloaderError(
      'binaries_missing',
      'Downloader binaries are missing on this machine (need bin/linux/yt-dlp and ffmpeg on PATH).',
    )
  }
  return {
    ytdlp,
    ffmpeg,
    ffmpegDir: path.dirname(ffmpeg),
    node: discoverNode(),
    downloadsDir,
  }
}

/* ---------------- process helpers ---------------- */

interface RunResult {
  stdout: string
  stderr: string
}

function runYtDlp(
  args: string[],
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<RunResult> {
  const bins = resolveBinaries()
  return new Promise<RunResult>((resolvePromise, rejectPromise) => {
    const child = spawn(bins.ytdlp, args, {
      shell: false,
      windowsHide: true,
      signal,
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      child.kill('SIGKILL')
      rejectPromise(new DownloaderError('timeout', 'yt-dlp took too long to respond.'))
    }, timeoutMs)
    child.stdout?.on('data', (d: Buffer) => {
      stdout += d.toString('utf8')
    })
    child.stderr?.on('data', (d: Buffer) => {
      stderr += d.toString('utf8')
    })
    child.on('error', (err) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      rejectPromise(
        new DownloaderError('failed', `Could not start yt-dlp: ${err.message}`),
      )
    })
    child.on('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (code === 0) {
        resolvePromise({ stdout, stderr })
      } else {
        const detail = stderr.trim().split('\n').slice(-3).join(' ')
        rejectPromise(
          new DownloaderError(
            'failed',
            detail ? `yt-dlp failed: ${detail}` : `yt-dlp exited with code ${code}.`,
          ),
        )
      }
    })
  })
}

function baseArgs(bins: DownloaderBinaries): string[] {
  const args: string[] = ['--no-playlist', '--no-warnings']
  if (bins.node) {
    args.push('--js-runtime', `node:${bins.node}`)
  }
  args.push('--ffmpeg-location', bins.ffmpegDir)
  return args
}

function isLikelyVideoUrl(input: string): boolean {
  const trimmed = input.trim()
  return (
    /^(https?:\/\/)?(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(trimmed) ||
    /^[A-Za-z0-9_-]{11}$/.test(trimmed)
  )
}

/* ---------------- public API ---------------- */

/**
 * Fetch a video's info (title, formats) without downloading anything.
 * Throws DownloaderError on bad input, missing binaries, or yt-dlp failure.
 */
export async function getVideoInfo(
  url: string,
  signal?: AbortSignal,
): Promise<import('./downloaderFormats.js').DownloaderInfo> {
  const trimmed = url.trim()
  if (!isLikelyVideoUrl(trimmed)) {
    throw new DownloaderError(
      'invalid_url',
      'That does not look like a YouTube video URL or ID. Paste a youtube.com or youtu.be link.',
    )
  }
  const bins = resolveBinaries()
  const args = [
    ...baseArgs(bins),
    '--dump-single-json',
    trimmed,
  ]
  const { stdout } = await runYtDlp(args, 60_000, signal)
  let raw: unknown
  try {
    raw = JSON.parse(stdout) as unknown
  } catch {
    throw new DownloaderError('failed', 'yt-dlp returned output that could not be read as video info.')
  }
  if (typeof raw !== 'object' || raw === null) {
    throw new DownloaderError('failed', 'yt-dlp returned no video info.')
  }
  const info = toDownloaderInfo(raw as Record<string, unknown>)
  if (info.videoFormats.length === 0 && info.audioFormats.length === 0) {
    throw new DownloaderError('not_found', 'No downloadable formats were found for this video.')
  }
  return info
}

/**
 * In-app YouTube search via yt-dlp (ytsearch) — no API quota is used.
 * Returns up to `count` entries.
 */
export async function searchVideos(
  query: string,
  count = 5,
  signal?: AbortSignal,
): Promise<import('./downloaderFormats.js').DownloaderSearchEntry[]> {
  const trimmed = query.trim()
  if (trimmed.length === 0) {
    throw new DownloaderError('invalid_url', 'Type something to search for.')
  }
  const bins = resolveBinaries()
  const safeCount = Math.min(Math.max(count, 1), 10)
  const args = [
    ...baseArgs(bins),
    '--dump-single-json',
    // Flat playlist: list entries without extracting each video's full
    // details. Full extraction trips YouTube's "sign in to confirm you're
    // not a bot" wall on search results; the flat list stays readable.
    // Duration / view counts are null here — they load when a result is opened.
    '--flat-playlist',
    `ytsearch${safeCount}:${trimmed}`,
  ]
  const { stdout } = await runYtDlp(args, 60_000, signal)
  let raw: unknown
  try {
    raw = JSON.parse(stdout) as unknown
  } catch {
    throw new DownloaderError('failed', 'yt-dlp returned output that could not be read as search results.')
  }
  if (typeof raw !== 'object' || raw === null || !Array.isArray((raw as Record<string, unknown>).entries)) {
    throw new DownloaderError('failed', 'yt-dlp returned no search results.')
  }
  return ((raw as Record<string, unknown>).entries as Record<string, unknown>[])
    .filter((e) => typeof e.id === 'string')
    .map(toSearchEntry)
}

/* ---------------- downloads ---------------- */

const activeJobs = new Map<string, ChildProcess>()
/** Job ids the user cancelled (Phase 16). The flag — not the OS signal —
 * decides whether a child's exit counts as a cancel: on Windows Node
 * never reports the SIGTERM/SIGKILL signal name (close gets signal
 * null), so without the flag a cancel was misread as a failure — or,
 * when the signal path missed entirely, as nothing at all. */
const cancelledJobs = new Set<string>()

/**
 * Kill a download's process tree. Windows has no POSIX signals, and
 * `child.kill('SIGTERM')` only terminates yt-dlp itself — a child
 * ffmpeg (merging) can survive it and keep writing. `taskkill /T /F`
 * kills the whole tree; the plain kill stays as a fallback when
 * taskkill itself fails (e.g. the process is already gone).
 */
function killProcessTree(child: ChildProcess): void {
  if (process.platform === 'win32' && child.pid !== undefined) {
    try {
      spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true })
    } catch {
      // Fall through to the plain kill below.
    }
  }
  try {
    child.kill('SIGTERM')
  } catch {
    // Already gone.
  }
  setTimeout(() => {
    try {
      child.kill('SIGKILL')
    } catch {
      // Already gone.
    }
  }, 2000).unref()
}

async function removePartFiles(downloadsDir: string, videoId: string): Promise<void> {
  try {
    const files = await readdir(downloadsDir)
    const targets = files.filter((f) => f.includes(videoId) && (f.endsWith('.part') || f.endsWith('.ytdl')))
    await Promise.all(targets.map((f) => unlink(path.join(downloadsDir, f)).catch(() => undefined)))
  } catch {
    // Best effort only — leftover .part files are harmless.
  }
}

export interface StartDownloadParams {
  jobId: string
  url: string
  options: import('./downloaderFormats.js').DownloadOptions
  onProgress: (progress: import('./downloaderFormats.js').DownloadProgress) => void
}

/**
 * Start a download. Progress arrives through onProgress; the returned
 * promise resolves with the final saved path (or rejects with
 * DownloaderError). Cancel with cancelDownload(jobId).
 */
export async function startDownload(params: StartDownloadParams): Promise<string> {
  const { jobId, url, options, onProgress } = params
  const bins = resolveBinaries()
  const customTokens = validateCustomOptions(options.customOptions)

  // The output folder is the system Downloads folder, but it is not
  // guaranteed to exist (a fresh VM / redirected profile). yt-dlp does
  // not create it — without this the spawn "succeeds" and exits with no
  // file, surfacing as the misleading "no file was produced" error.
  await mkdir(bins.downloadsDir, { recursive: true })

  const emit = (partial: Partial<import('./downloaderFormats.js').DownloadProgress> & { status: import('./downloaderFormats.js').DownloadStatus; message: string }) => {
    onProgress({
      jobId,
      percent: 0,
      downloadedBytes: null,
      totalBytes: null,
      speedLabel: null,
      etaLabel: null,
      filePath: null,
      error: null,
      ...partial,
    })
  }

  emit({ status: 'starting', message: 'Starting download…' })

  const args: string[] = [...baseArgs(bins)]
  args.push('--format', options.formatSelector)
  if (options.mode === 'video') {
    args.push('--merge-output-format', 'mp4')
    if (options.outputFormat !== 'auto' && options.outputFormat !== 'mp4') {
      args.push('--remux-video', options.outputFormat)
    }
  }
  if (options.rangeStartSeconds !== null || options.rangeEndSeconds !== null) {
    const start = options.rangeStartSeconds ?? 0
    const end = options.rangeEndSeconds
    args.push(
      '--download-sections',
      end !== null ? `*${formatSeconds(start)}-${formatSeconds(end)}` : `*${formatSeconds(start)}-inf`,
    )
  }
  if (options.subtitles) {
    args.push('--write-subs', '--sub-langs', options.subtitleLang || 'en')
  }
  args.push(...customTokens)
  args.push(
    '--output',
    path.join(bins.downloadsDir, '%(title)s [%(id)s].%(ext)s'),
    url.trim(),
  )

  return new Promise<string>((resolvePromise, rejectPromise) => {
    const child = spawn(bins.ytdlp, args, { shell: false, windowsHide: true })
    activeJobs.set(jobId, child)
    let settled = false
    let finalPath: string | null = null
    let lastPercent = 0
    let lastTotal: number | null = null
    let errorDetail = ''

    const finish = (err: DownloaderError | null, filePath: string | null) => {
      if (settled) return
      settled = true
      activeJobs.delete(jobId)
      if (err) {
        if (err.code === 'cancelled') {
          emit({ status: 'cancelled', percent: lastPercent, totalBytes: lastTotal, message: 'Download cancelled.' })
        } else {
          emit({ status: 'failed', percent: lastPercent, totalBytes: lastTotal, message: err.message, error: err.message })
        }
        rejectPromise(err)
      } else if (filePath) {
        emit({ status: 'done', percent: 100, totalBytes: lastTotal, message: 'Download complete.', filePath })
        resolvePromise(filePath)
      } else {
        const fallback = new DownloaderError('failed', 'yt-dlp finished but no file was produced.')
        emit({ status: 'failed', percent: lastPercent, totalBytes: lastTotal, message: fallback.message, error: fallback.message })
        rejectPromise(fallback)
      }
    }

    let stdoutBuffer = ''
    child.stdout?.on('data', (d: Buffer) => {
      // yt-dlp writes progress with \r (in-place line updates), not \n —
      // splitting on \n alone swallows every progress line until the
      // download finishes. Split on both.
      stdoutBuffer += d.toString('utf8')
      const lines = stdoutBuffer.split(/[\r\n]/)
      stdoutBuffer = lines.pop() ?? ''
      for (const line of lines) {
        const trimmed = line.trim()
        if (trimmed.startsWith('[download] Destination:')) {
          const dest = trimmed.slice('[download] Destination:'.length).trim()
          if (dest && !dest.endsWith('.part')) finalPath = dest
        } else if (trimmed.startsWith('[Merger] Merging formats into')) {
          const merged = trimmed.slice('[Merger] Merging formats into'.length).trim().replace(/^"|"$/g, '')
          if (merged) {
            finalPath = merged
            emit({ status: 'merging', percent: 100, totalBytes: lastTotal, message: 'Merging video and audio…' })
          }
        } else if (trimmed.startsWith('[download]') && trimmed.includes('%')) {
          const parsed = parseDownloadProgressLine(trimmed)
          if (parsed) {
            lastPercent = parsed.percent
            lastTotal = parsed.totalBytes
            emit({
              status: 'downloading',
              percent: parsed.percent,
              totalBytes: parsed.totalBytes,
              downloadedBytes:
                parsed.totalBytes !== null
                  ? Math.round((parsed.totalBytes * parsed.percent) / 100)
                  : null,
              speedLabel: parsed.speedLabel,
              etaLabel: parsed.etaLabel,
              message: `Downloading… ${parsed.percent.toFixed(1)}%`,
            })
          }
        } else if (trimmed.startsWith('[download]') && trimmed.includes('100%')) {
          lastPercent = 100
        }
      }
    })
    child.stderr?.on('data', (d: Buffer) => {
      const text = d.toString('utf8')
      const lines = text.trim().split('\n').filter(Boolean)
      if (lines.length > 0) errorDetail = lines[lines.length - 1]
    })
    child.on('error', (err) => {
      finish(new DownloaderError('failed', `Could not start yt-dlp: ${err.message}`), null)
    })
    child.on('close', (code, signalName) => {
      if (settled) return
      // Phase 16: the cancel flag decides first. On Windows the close
      // event reports signal null (no POSIX signals), so checking the
      // signal name alone could never recognise a cancel there.
      if (isCancelledClose(cancelledJobs.has(jobId), signalName)) {
        cancelledJobs.delete(jobId)
        const videoId = url.trim().match(/([A-Za-z0-9_-]{11})/)?.[1]
        if (videoId) void removePartFiles(bins.downloadsDir, videoId)
        finish(new DownloaderError('cancelled', 'Download cancelled.'), null)
        return
      }
      if (code === 0 && finalPath) {
        finish(null, finalPath)
      } else if (code === 0) {
        finish(new DownloaderError('failed', 'yt-dlp finished but no file was produced.'), null)
      } else {
        finish(
          new DownloaderError(
            'failed',
            errorDetail ? `Download failed: ${errorDetail}` : `yt-dlp exited with code ${code}.`,
          ),
          null,
        )
      }
    })
  })
}

/**
 * Kill a running download job. Returns true when a job was running.
 * The renderer treats a false return as feedback ("already finished"),
 * never as silence — a cancel click that finds no job must say so.
 */
export function cancelDownload(jobId: string): boolean {
  const child = activeJobs.get(jobId)
  if (!child) return false
  activeJobs.delete(jobId)
  cancelledJobs.add(jobId)
  killProcessTree(child)
  return true
}
