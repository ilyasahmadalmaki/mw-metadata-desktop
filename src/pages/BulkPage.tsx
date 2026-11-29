import { AlertTriangle, FileUp, Play, RotateCcw, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { BulkProgress, BulkResult } from '../../shared/mwApi'
import { AggregatesView } from '../components/Aggregates'
import { ExportBar } from '../components/ExportBar'
import { ModuleShell } from '../components/ModuleShell'
import { VideoTable } from '../components/VideoTable'
import { mw } from '../lib/mw'
import { useAppStore } from '../lib/store'

export function BulkPage() {
  const bulkPrefill = useAppStore((s) => s.bulkPrefill)
  const setBulkPrefill = useAppStore((s) => s.setBulkPrefill)
  const [urls, setUrls] = useState('')
  const [includeCreated, setIncludeCreated] = useState(false)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<BulkProgress | null>(null)
  const [result, setResult] = useState<BulkResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [importNote, setImportNote] = useState<string | null>(null)
  const jobIdRef = useRef<string | null>(null)

  useEffect(() => {
    if (bulkPrefill) {
      setUrls(bulkPrefill)
      setBulkPrefill('')
    }
  }, [bulkPrefill, setBulkPrefill])

  useEffect(() => {
    const unsubscribe = mw().onBulkProgress((p) => {
      if (p.jobId === jobIdRef.current) setProgress(p)
    })
    return unsubscribe
  }, [])

  const start = async (lines: string[]) => {
    const jobId = `bulk-${Date.now()}`
    jobIdRef.current = jobId
    setRunning(true)
    setProgress({ jobId, phase: 'parse', done: 0, total: lines.length, message: 'Starting…' })
    setResult(null)
    setError(null)
    try {
      const res = await mw().metadataBulk(jobId, lines, { includeCreatedPlaylists: includeCreated })
      setResult(res)
      if (res.error) setError(res.error.message)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk job failed.')
    } finally {
      setRunning(false)
      jobIdRef.current = null
    }
  }

  const cancel = async () => {
    if (jobIdRef.current) {
      await mw().metadataBulkCancel(jobIdRef.current)
    }
  }

  const importFile = async () => {
    try {
      const res = await mw().importData()
      if (!res) return
      setUrls(res.lines.join('\n'))
      setImportNote(`Imported ${res.count} input(s) from ${res.fileName}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.')
    }
  }

  const retryFailed = () => {
    if (!result || result.unavailable.length === 0) return
    setUrls(result.unavailable.join('\n'))
    void start(result.unavailable)
  }

  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.done / progress.total) * 100))
      : 0

  return (
    <ModuleShell
      title="Bulk Scraper"
      description="Paste a list of video, playlist, or channel URLs — one per line. Channels expand to their uploads; playlists expand to their videos."
    >
      <textarea
        value={urls}
        onChange={(e) => setUrls(e.target.value)}
        placeholder={'https://youtu.be/dQw4w9WgXcQ\nhttps://www.youtube.com/playlist?list=PL…\nhttps://www.youtube.com/@Google'}
        rows={6}
        spellCheck={false}
        disabled={running}
        className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 disabled:opacity-60 dark:border-edge dark:bg-panel2 dark:text-zinc-100"
      />

      <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm text-zinc-600 dark:text-zinc-300">
        <input
          type="checkbox"
          checked={includeCreated}
          onChange={(e) => setIncludeCreated(e.target.checked)}
          disabled={running}
          className="h-4 w-4 accent-violet-600"
        />
        Also expand each channel&apos;s created playlists (not just uploads)
      </label>

      <div className="mt-3 flex flex-wrap gap-2">
        {running ? (
          <button
            type="button"
            onClick={() => void cancel()}
            className="flex h-10 items-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-medium text-white transition-colors hover:bg-red-500"
          >
            <Square className="h-4 w-4" />
            Cancel job
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void start(urls.split('\n'))}
            disabled={urls.trim().length === 0}
            className="flex h-10 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white transition-colors hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            Start bulk job
          </button>
        )}
        {result && result.unavailable.length > 0 && !running ? (
          <button
            type="button"
            onClick={retryFailed}
            className="flex h-10 items-center gap-2 rounded-lg border border-zinc-300 px-3 text-sm font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:border-edge dark:text-zinc-300 dark:hover:bg-white/5"
          >
            <RotateCcw className="h-4 w-4" />
            Retry {result.unavailable.length} failed
          </button>
        ) : null}
        {!running ? (
          <button
            type="button"
            onClick={() => void importFile()}
            className="flex h-10 items-center gap-2 rounded-lg border border-zinc-300 px-3 text-sm font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:border-edge dark:text-zinc-300 dark:hover:bg-white/5"
          >
            <FileUp className="h-4 w-4" />
            Import file…
          </button>
        ) : null}
      </div>

      {importNote ? (
        <p className="mt-3 text-sm text-emerald-600 dark:text-emerald-400">{importNote}</p>
      ) : null}

      {progress ? (
        <div className="mt-4">
          <div className="mb-1 flex items-center justify-between text-sm">
            <span className="font-medium text-zinc-900 dark:text-zinc-100">
              {progress.phase === 'done' ? 'Done' : `Working: ${progress.phase}`}
            </span>
            <span className="text-zinc-500 dark:text-zinc-400">
              {progress.done} / {progress.total}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-panel2">
            <div
              className="h-full bg-violet-600 transition-all"
              style={{ width: `${progress.phase === 'done' ? 100 : pct}%` }}
            />
          </div>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{progress.message}</p>
        </div>
      ) : null}

      {error ? (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-700 dark:text-red-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {result ? (
        <div className="mt-6 space-y-6">
          <div className="flex flex-wrap gap-3 text-sm">
            <span className="rounded-full bg-violet-600/10 px-3 py-1 font-medium text-violet-700 dark:text-violet-300">
              {result.videoSummaries.length} video(s)
            </span>
            <span className="rounded-full bg-zinc-100 px-3 py-1 text-zinc-600 dark:bg-panel2 dark:text-zinc-300">
              {result.channels.length} channel(s)
            </span>
            <span className="rounded-full bg-zinc-100 px-3 py-1 text-zinc-600 dark:bg-panel2 dark:text-zinc-300">
              {result.playlists.length} playlist(s)
            </span>
            {result.unavailable.length > 0 ? (
              <span className="rounded-full bg-red-500/10 px-3 py-1 font-medium text-red-600 dark:text-red-400">
                {result.unavailable.length} unavailable
              </span>
            ) : null}
            {result.cancelled ? (
              <span className="rounded-full bg-amber-500/10 px-3 py-1 font-medium text-amber-600 dark:text-amber-400">
                Cancelled — partial results
              </span>
            ) : null}
          </div>

          <VideoTable videos={result.videoSummaries} />

          <ExportBar
            payload={{
              label: 'bulk',
              videos: result.videos,
              channels: result.channels,
              playlists: result.playlists,
              unavailable: result.unavailable,
            }}
          />

          {result.unavailable.length > 0 ? (
            <section className="rounded-xl border border-red-500/30 bg-red-500/5 p-5 dark:bg-red-500/5">
              <h3 className="text-sm font-semibold text-red-700 dark:text-red-300">
                Unavailable ({result.unavailable.length})
              </h3>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                These inputs produced no video: private/deleted videos, bad ids, or
                unresolvable channel URLs.
              </p>
              <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto font-mono text-xs text-zinc-600 dark:text-zinc-300">
                {result.unavailable.map((u) => (
                  <li key={u} className="break-all">
                    {u}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <AggregatesView aggregates={result.aggregates} />
        </div>
      ) : null}
    </ModuleShell>
  )
}
