/**
 * YouTube Downloader page (Phase 12) — modeled on the ytDownloader UI
 * the user screenshotted: URL + in-app search, Video/Audio tabs, a format
 * picker with sizes, a Download button, and a "More options" panel
 * (time range, subtitles, output format, custom yt-dlp options).
 *
 * Downloads always land in the system Downloads folder. Single video
 * only — a playlist URL fetches one video (the engine passes
 * --no-playlist). Progress comes from the main process over IPC.
 */
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSearch,
  FolderOpen,
  Play,
  Search,
  Square,
  XCircle,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type {
  DownloadOptions,
  DownloadOutputFormat,
  DownloadProgress,
  DownloaderFormat,
  DownloaderInfo,
  DownloaderSearchEntry,
} from '../../shared/mwApi'
import { ModuleShell } from '../components/ModuleShell'
import { TimeRangeSlider } from '../components/TimeRangeSlider'
import { mw } from '../lib/mw'

const inputClass =
  'h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-900 outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/20 disabled:opacity-60 dark:border-edge dark:bg-panel2 dark:text-zinc-100'

const selectClass =
  'h-10 rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-900 outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/20 disabled:opacity-60 dark:border-edge dark:bg-panel2 dark:text-zinc-100'

const primaryBtn =
  'inline-flex h-10 items-center gap-2 rounded-lg bg-cyan-600 px-4 text-sm font-medium text-white transition-colors hover:bg-cyan-500 disabled:opacity-60'

const ghostBtn =
  'inline-flex h-10 items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-60 dark:border-edge dark:bg-panel2 dark:text-zinc-200 dark:hover:bg-white/5'

function formatDuration(totalSeconds: number | null): string {
  if (totalSeconds === null) return '—'
  const h = Math.floor(totalSeconds / 3600)
  const m = Math.floor((totalSeconds % 3600) / 60)
  const s = Math.floor(totalSeconds % 60)
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m)
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

function formatCount(n: number | null): string {
  if (n === null) return '—'
  return n.toLocaleString('en-US')
}

function formatBytes(bytes: number | null): string {
  if (bytes === null) return '—'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[unit]}`
}

export function DownloaderPage() {
  const [url, setUrl] = useState('')
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [searchResults, setSearchResults] = useState<DownloaderSearchEntry[]>([])
  const [fetchingInfo, setFetchingInfo] = useState(false)
  const [info, setInfo] = useState<DownloaderInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<'video' | 'audio'>('video')
  const [videoFormatId, setVideoFormatId] = useState('best')
  const [audioFormatId, setAudioFormatId] = useState('')
  const [rangeStartSeconds, setRangeStartSeconds] = useState<number | null>(null)
  const [rangeEndSeconds, setRangeEndSeconds] = useState<number | null>(null)
  const [subtitles, setSubtitles] = useState(false)
  const [subtitleLang, setSubtitleLang] = useState('en')
  const [outputFormat, setOutputFormat] = useState<DownloadOutputFormat>('auto')
  const [customOptions, setCustomOptions] = useState('')
  const [showMore, setShowMore] = useState(false)
  const [jobId, setJobId] = useState<string | null>(null)
  const [progress, setProgress] = useState<DownloadProgress | null>(null)
  const [savedPath, setSavedPath] = useState<string | null>(null)
  const jobIdRef = useRef<string | null>(null)
  /** Last REAL progress event (Phase 16): the optimistic 'cancelled'
   * state never overwrites this, so a failed cancel can restore the
   * true state instead of leaving the page stuck. */
  const progressRef = useRef<DownloadProgress | null>(null)
  const [confirmingCancel, setConfirmingCancel] = useState(false)

  useEffect(() => {
    const unsubscribe = mw().onDownloadProgress((p) => {
      if (p.jobId === jobIdRef.current) {
        progressRef.current = p
        setProgress(p)
      }
    })
    return unsubscribe
  }, [])

  const downloading = progress !== null && (progress.status === 'starting' || progress.status === 'downloading' || progress.status === 'merging')
  const done = progress !== null && progress.status === 'done'
  const failed = progress !== null && progress.status === 'failed'
  const cancelled = progress !== null && progress.status === 'cancelled'

  const activeFormats: DownloaderFormat[] =
    mode === 'video' ? (info?.videoFormats ?? []) : (info?.audioFormats ?? [])
  const selectedFormatId = mode === 'video' ? videoFormatId : audioFormatId
  const selectedFormat = activeFormats.find((f) => f.id === selectedFormatId) ?? activeFormats[0] ?? null

  const fetchInfo = async (targetUrl: string) => {
    const trimmed = targetUrl.trim()
    if (!trimmed) return
    setFetchingInfo(true)
    setInfo(null)
    setError(null)
    setProgress(null)
    setSavedPath(null)
    setSearchResults([])
    setRangeStartSeconds(null)
    setRangeEndSeconds(null)
    try {
      const result = await mw().downloadInfo(trimmed)
      setInfo(result)
      setUrl(trimmed)
      if (result.videoFormats.length > 0) setVideoFormatId(result.videoFormats[0].id)
      if (result.audioFormats.length > 0) setAudioFormatId(result.audioFormats[0].id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not fetch video info.')
    } finally {
      setFetchingInfo(false)
    }
  }

  const runSearch = async () => {
    const trimmed = query.trim()
    if (!trimmed) return
    setSearching(true)
    setError(null)
    setSearchResults([])
    try {
      const results = await mw().downloadSearch(trimmed)
      setSearchResults(results)
      if (results.length === 0) setError('No results found for that search.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed.')
    } finally {
      setSearching(false)
    }
  }

  const startDownload = async () => {
    if (!info || !selectedFormat) return
    // The slider clamps both ends, so these guards are belt-and-braces.
    const startSeconds = rangeStartSeconds
    const endSeconds = rangeEndSeconds
    if (startSeconds !== null && endSeconds !== null && endSeconds <= startSeconds) {
      setError('End time must be after the start time.')
      return
    }
    if (info.durationSeconds !== null) {
      if (startSeconds !== null && startSeconds >= info.durationSeconds) {
        setError('Start time is past the end of the video.')
        return
      }
      if (endSeconds !== null && endSeconds > info.durationSeconds) {
        setError('End time is past the end of the video.')
        return
      }
    }
    const id = `download-${Date.now()}`
    jobIdRef.current = id
    setJobId(id)
    setError(null)
    setConfirmingCancel(false)
    const starting: DownloadProgress = {
      jobId: id,
      status: 'starting',
      percent: 0,
      downloadedBytes: null,
      totalBytes: null,
      speedLabel: null,
      etaLabel: null,
      message: 'Starting download…',
      filePath: null,
      error: null,
    }
    progressRef.current = starting
    setProgress(starting)
    setSavedPath(null)
    const options: DownloadOptions = {
      mode,
      formatSelector: selectedFormat.selector,
      rangeStartSeconds: startSeconds,
      rangeEndSeconds: endSeconds,
      subtitles,
      subtitleLang,
      outputFormat,
      customOptions,
    }
    try {
      const filePath = await mw().downloadStart(id, info.webpageUrl || url, options)
      setSavedPath(filePath)
    } catch (err) {
      // The progress event already carries 'cancelled'/'failed'; only show
      // a message box for a real failure. A cancel must never surface as
      // a red error: the message check covers the race where the
      // rejection lands before the 'cancelled' progress event reaches
      // this page (the old code read the stale `progress` state here).
      const message = err instanceof Error ? err.message : 'Download failed.'
      if (
        jobIdRef.current === id &&
        progressRef.current?.status !== 'cancelled' &&
        !/cancelled/i.test(message)
      ) {
        setError(message)
      }
    }
  }

  const cancelDownload = async () => {
    if (!jobId) return
    setConfirmingCancel(false)
    // Optimistic: show "Dibatalkan" at once — the engine's 'cancelled'
    // progress event confirms it a moment later. progressRef keeps the
    // last real event, so a failed cancel restores the true state and
    // says so, instead of leaving the button dead with no feedback.
    const lastReal = progressRef.current
    if (lastReal) {
      setProgress({ ...lastReal, status: 'cancelled', message: 'Download dibatalkan.' })
    }
    const ok = await mw().downloadCancel(jobId)
    if (!ok) {
      setProgress(lastReal)
      setError('Download sudah tidak berjalan — mungkin sudah selesai atau gagal.')
    }
  }

  const reveal = async () => {
    if (savedPath) await mw().revealFile(savedPath)
  }

  return (
    <ModuleShell
      title="Downloader"
      description="Download a YouTube video or its audio with the bundled yt-dlp. Files save to your system Downloads folder."
    >
      <div className="space-y-4">
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <div className="space-y-4">
            {/* URL + fetch */}
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-edge dark:bg-panel">
          <label className="mb-2 block text-sm font-medium text-zinc-700 dark:text-zinc-300" htmlFor="dl-url">
            Video URL or ID
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="dl-url"
              className={inputClass}
              placeholder="https://youtu.be/dQw4w9WgXcQ"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void fetchInfo(url)
              }}
              disabled={fetchingInfo || downloading}
            />
            <button
              type="button"
              className={primaryBtn}
              onClick={() => void fetchInfo(url)}
              disabled={fetchingInfo || downloading || url.trim() === ''}
            >
              <FileSearch className="h-4 w-4" />
              {fetchingInfo ? 'Fetching…' : 'Fetch info'}
            </button>
          </div>

          {/* In-app search */}
          <div className="mt-4 border-t border-zinc-200 pt-4 dark:border-edge">
            <label className="mb-2 block text-sm font-medium text-zinc-700 dark:text-zinc-300" htmlFor="dl-search">
              Or search YouTube (no API quota — search runs through yt-dlp)
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="dl-search"
                className={inputClass}
                placeholder="lofi hip hop radio"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void runSearch()
                }}
                disabled={searching || downloading}
              />
              <button
                type="button"
                className={ghostBtn}
                onClick={() => void runSearch()}
                disabled={searching || downloading || query.trim() === ''}
              >
                <Search className="h-4 w-4" />
                {searching ? 'Searching…' : 'Search'}
              </button>
            </div>
            {searchResults.length > 0 && (
              <ul className="mt-3 divide-y divide-zinc-200 dark:divide-edge">
                {searchResults.map((entry) => (
                  <li key={entry.id}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-3 py-2 text-left hover:bg-zinc-50 dark:hover:bg-white/5"
                      onClick={() => void fetchInfo(entry.url)}
                      disabled={fetchingInfo || downloading}
                    >
                      <Play className="h-4 w-4 shrink-0 text-cyan-400" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                          {entry.title}
                        </span>
                        <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                          {entry.uploader ?? 'Unknown channel'} · {formatDuration(entry.durationSeconds)}
                          {entry.viewCount !== null ? ` · ${formatCount(entry.viewCount)} views` : ''}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Error */}
        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Video info + format picker */}
        {info && (
          <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-edge dark:bg-panel">
            <div className="flex gap-4">
              {info.thumbnailUrl && (
                <img
                  src={info.thumbnailUrl}
                  alt=""
                  className="hidden h-20 w-36 shrink-0 rounded-lg object-cover sm:block"
                />
              )}
              <div className="min-w-0">
                <p className="truncate text-base font-semibold text-zinc-900 dark:text-zinc-50" title={info.title}>
                  {info.title}
                </p>
                <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                  {info.uploader ?? 'Unknown channel'} · {formatDuration(info.durationSeconds)}
                  {info.viewCount !== null ? ` · ${formatCount(info.viewCount)} views` : ''}
                </p>
              </div>
            </div>

            {/* Video / Audio tabs */}
            <div className="mt-4 flex gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-white/5">
              {(['video', 'audio'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setMode(tab)}
                  disabled={downloading}
                  className={
                    mode === tab
                      ? 'flex-1 rounded-md bg-white px-3 py-1.5 text-sm font-medium text-zinc-900 shadow-sm dark:bg-panel2 dark:text-zinc-50'
                      : 'flex-1 rounded-md px-3 py-1.5 text-sm text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                  }
                >
                  {tab === 'video' ? 'Video' : 'Audio'}
                </button>
              ))}
            </div>

            {/* Format picker */}
            <div className="mt-3">
              <label className="mb-2 block text-sm font-medium text-zinc-700 dark:text-zinc-300" htmlFor="dl-format">
                Select format
              </label>
              {activeFormats.length === 0 ? (
                <p className="text-sm text-zinc-500 dark:text-zinc-400">
                  No {mode === 'video' ? 'video' : 'audio'} formats were found for this video.
                </p>
              ) : (
                <select
                  id="dl-format"
                  className={`${selectClass} w-full`}
                  value={selectedFormatId}
                  onChange={(e) => {
                    if (mode === 'video') setVideoFormatId(e.target.value)
                    else setAudioFormatId(e.target.value)
                  }}
                  disabled={downloading}
                >
                  {activeFormats.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label} — {f.sizeLabel}
                    </option>
                  ))}
                </select>
              )}
              {selectedFormat && (
                <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
                  {mode === 'video'
                    ? 'Video and audio are merged into one MP4 file with the bundled FFmpeg.'
                    : 'Audio only — no video is downloaded.'}
                </p>
              )}
            </div>

            {/* Download / cancel */}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={primaryBtn}
                onClick={() => void startDownload()}
                disabled={downloading || !selectedFormat}
              >
                <Download className="h-4 w-4" />
                Download
              </button>
              {downloading && !confirmingCancel && (
                <button type="button" className={ghostBtn} onClick={() => setConfirmingCancel(true)}>
                  <Square className="h-4 w-4" />
                  Cancel
                </button>
              )}
              {downloading && confirmingCancel && (
                <span className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
                  Batalin download ini? File yang sudah terunduh sebagian akan dihapus.
                  <button
                    type="button"
                    onClick={() => void cancelDownload()}
                    className="rounded-md bg-amber-600 px-2 py-1 text-xs font-medium text-white"
                  >
                    Ya, batalin
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingCancel(false)}
                    className="rounded-md border border-amber-500/40 px-2 py-1 text-xs font-medium"
                  >
                    Lanjut download
                  </button>
                </span>
              )}
              {done && savedPath && (
                <button type="button" className={ghostBtn} onClick={() => void reveal()}>
                  <FolderOpen className="h-4 w-4" />
                  Reveal file
                </button>
              )}
            </div>

            {/* More options */}
            <div className="mt-4 border-t border-zinc-200 pt-4 dark:border-edge">
              <button
                type="button"
                className="text-sm font-medium text-cyan-600 hover:text-cyan-400 dark:text-cyan-300"
                onClick={() => setShowMore((v) => !v)}
              >
                {showMore ? 'Hide more options' : 'More options'}
              </button>
              {showMore && (
                <div className="mt-3 space-y-3">
                  <div>
                    <span className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                      Time range — drag the handles, or click the track
                    </span>
                    {info.durationSeconds !== null ? (
                      <TimeRangeSlider
                        durationSeconds={info.durationSeconds}
                        startSeconds={rangeStartSeconds}
                        endSeconds={rangeEndSeconds}
                        onChange={(s, e) => {
                          setRangeStartSeconds(s)
                          setRangeEndSeconds(e)
                        }}
                        disabled={downloading}
                      />
                    ) : (
                      <p className="text-sm text-zinc-500 dark:text-zinc-400">
                        Duration unknown — time range is unavailable for this video.
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
                      <input
                        type="checkbox"
                        checked={subtitles}
                        onChange={(e) => setSubtitles(e.target.checked)}
                        disabled={downloading}
                        className="h-4 w-4 rounded border-zinc-300 accent-cyan-400"
                      />
                      Subtitles
                    </label>
                    {subtitles && (
                      <select
                        className={selectClass}
                        value={subtitleLang}
                        onChange={(e) => setSubtitleLang(e.target.value)}
                        disabled={downloading}
                        aria-label="Subtitle language"
                      >
                        <option value="en">English</option>
                        <option value="id">Indonesian</option>
                        <option value="auto">Auto-generated</option>
                      </select>
                    )}
                    <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300" htmlFor="dl-output-format">
                      Output format
                      <select
                        id="dl-output-format"
                        className={selectClass}
                        value={outputFormat}
                        onChange={(e) => setOutputFormat(e.target.value as DownloadOutputFormat)}
                        disabled={downloading || mode === 'audio'}
                      >
                        <option value="auto">Auto</option>
                        <option value="mp4">MP4</option>
                        <option value="webm">WebM</option>
                        <option value="mkv">MKV</option>
                      </select>
                    </label>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400" htmlFor="dl-custom">
                      Custom yt-dlp options
                    </label>
                    <input
                      id="dl-custom"
                      className={inputClass}
                      placeholder="--sponsorblock-remove all"
                      value={customOptions}
                      onChange={(e) => setCustomOptions(e.target.value)}
                      disabled={downloading}
                    />
                    <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                      Passed straight to yt-dlp. Options that run code, read credentials, or change
                      the output folder are blocked.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
          </div>
          <div className="space-y-4">
            {/* Progress / result */}
        {progress && (
          <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-edge dark:bg-panel">
            <div className="flex items-center gap-2">
              {done ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-500" />
              ) : failed ? (
                <XCircle className="h-5 w-5 text-red-500" />
              ) : cancelled ? (
                <XCircle className="h-5 w-5 text-amber-500" />
              ) : (
                <Download className="h-5 w-5 animate-pulse text-cyan-400" />
              )}
              <p className="text-sm font-medium text-zinc-900 dark:text-zinc-50">{progress.message}</p>
            </div>
            {/* Progress bar — visible from the moment Download is clicked,
                not only once bytes start flowing: the 'starting' phase
                (player challenge, format setup) can take a while with
                nothing to count yet, so it shows an animated bar at 0%. */}
            {downloading && (
              <>
                <div className="mt-3 flex items-baseline justify-between gap-2">
                  <span
                    id="dl-progress-percent"
                    className="text-2xl font-bold tabular-nums text-zinc-900 dark:text-zinc-50"
                  >
                    {progress.status === 'starting' ? '0%' : `${progress.percent.toFixed(1)}%`}
                  </span>
                  <span className="text-right text-xs text-zinc-500 dark:text-zinc-400">
                    {progress.downloadedBytes !== null && progress.totalBytes !== null
                      ? `${formatBytes(progress.downloadedBytes)} of ${formatBytes(progress.totalBytes)}`
                      : progress.totalBytes !== null
                        ? `Total ${formatBytes(progress.totalBytes)}`
                        : progress.status === 'starting'
                          ? 'Preparing download…'
                          : ''}
                    {progress.speedLabel ? ` · ${progress.speedLabel}` : ''}
                    {progress.etaLabel ? ` · ETA ${progress.etaLabel}` : ''}
                  </span>
                </div>
                <div
                  id="dl-progress"
                  className="mt-2 h-3 overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10"
                >
                  <div
                    id="dl-progress-bar"
                    className={`h-full rounded-full transition-all ${
                      progress.status === 'starting'
                        ? 'w-1/3 animate-pulse bg-cyan-400'
                        : 'bg-cyan-600'
                    }`}
                    style={
                      progress.status === 'starting'
                        ? undefined
                        : { width: `${Math.min(100, Math.max(0, progress.percent))}%` }
                    }
                  />
                </div>
              </>
            )}
            {done && progress.filePath && (
              <p className="mt-2 break-all text-xs text-zinc-500 dark:text-zinc-400">
                Saved to {progress.filePath}
              </p>
            )}
            {failed && progress.error && (
              <p className="mt-2 text-sm text-red-600 dark:text-red-400">{progress.error}</p>
            )}
          </div>
        )}
        {!progress && (
          <div className="rounded-xl border border-dashed border-zinc-300 p-4 text-sm text-zinc-500 dark:border-edge dark:text-zinc-400">
            Belum ada download — progress dan hasil muncul di sini begitu download jalan.
          </div>
        )}

        <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
          Powered by the bundled yt-dlp 2026.11.23 + FFmpeg 9.1 + Node v22.23.5 — no
          personal API key, no proxy quota. Single video only: a playlist link
          downloads one video. Files save to your system Downloads folder.
        </p>
          </div>
        </div>
      </div>
    </ModuleShell>
  )
}
