import { AlertTriangle, Play, Search, Square } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { BulkProgress, SearchParams, SearchResult } from '../../shared/mwApi'
import { AggregatesView } from '../components/Aggregates'
import { ExportBar } from '../components/ExportBar'
import { ModuleShell } from '../components/ModuleShell'
import { VideoTable } from '../components/VideoTable'
import { mw } from '../lib/mw'
import { useAppStore } from '../lib/store'

const ORDERS: { value: SearchParams['order']; label: string }[] = [
  { value: 'relevance', label: 'Relevance' },
  { value: 'date', label: 'Date' },
  { value: 'viewCount', label: 'View count' },
  { value: 'rating', label: 'Rating' },
  { value: 'title', label: 'Title' },
  { value: 'videoCount', label: 'Video count' },
]

const DURATIONS: { value: SearchParams['videoDuration']; label: string }[] = [
  { value: 'any', label: 'Any duration' },
  { value: 'short', label: 'Short (< 4 min)' },
  { value: 'medium', label: 'Medium (4–20 min)' },
  { value: 'long', label: 'Long (> 20 min)' },
]

const TIMEFRAMES: { value: SearchParams['timeframe']; label: string }[] = [
  { value: 'any', label: 'Any time' },
  { value: 'hour', label: 'Past hour' },
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'year', label: 'This year' },
  { value: 'custom', label: 'Custom range…' },
]

const LANGUAGES: { value: string; label: string }[] = [
  { value: 'any', label: 'Any language' },
  { value: 'en', label: 'English' },
  { value: 'id', label: 'Indonesian' },
  { value: 'ja', label: 'Japanese' },
  { value: 'ko', label: 'Korean' },
  { value: 'es', label: 'Spanish' },
  { value: 'fr', label: 'French' },
  { value: 'de', label: 'German' },
  { value: 'pt', label: 'Portuguese' },
  { value: 'ru', label: 'Russian' },
  { value: 'hi', label: 'Hindi' },
  { value: 'ar', label: 'Arabic' },
  { value: 'zh', label: 'Chinese' },
]

const selectClass =
  'h-10 rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-900 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 disabled:opacity-60 dark:border-edge dark:bg-panel2 dark:text-zinc-100'

export function SearchPage() {
  const setPage = useAppStore((s) => s.setPage)
  const setLookupPrefill = useAppStore((s) => s.setLookupPrefill)
  const [keywords, setKeywords] = useState('')
  const [order, setOrder] = useState<SearchParams['order']>('relevance')
  const [safeSearch, setSafeSearch] = useState<SearchParams['safeSearch']>('moderate')
  const [videoDuration, setVideoDuration] = useState<SearchParams['videoDuration']>('any')
  const [timeframe, setTimeframe] = useState<SearchParams['timeframe']>('any')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [relevanceLanguage, setRelevanceLanguage] = useState('any')
  const [live, setLive] = useState(false)
  const [cc, setCc] = useState(false)
  const [hq, setHq] = useState(false)
  const [dimension3d, setDimension3d] = useState(false)
  const [paidProduct, setPaidProduct] = useState(false)
  const [maxPages, setMaxPages] = useState(1)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<BulkProgress | null>(null)
  const [result, setResult] = useState<SearchResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const unsubscribe = mw().onBulkProgress((p) => {
      if (p.jobId.startsWith('search-')) setProgress(p)
    })
    return unsubscribe
  }, [])

  const start = async () => {
    setRunning(true)
    setResult(null)
    setError(null)
    setProgress({ jobId: 'search-pending', phase: 'search', done: 0, total: maxPages, message: 'Starting search…' })
    try {
      const params: SearchParams = {
        q: keywords.trim(),
        order,
        safeSearch,
        videoDuration,
        timeframe,
        dateFrom: timeframe === 'custom' ? dateFrom : undefined,
        dateTo: timeframe === 'custom' ? dateTo : undefined,
        relevanceLanguage,
        live,
        cc,
        hq,
        dimension3d,
        paidProduct,
        maxPages,
      }
      const res = await mw().metadataSearch(params)
      setResult(res)
      if (res.error) setError(res.error.message)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed.')
    } finally {
      setRunning(false)
    }
  }

  const cancel = async () => {
    await mw().metadataSearchCancel()
  }

  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.done / progress.total) * 100))
      : 0

  return (
    <ModuleShell
      title="Search Explorer"
      description="Find videos through YouTube search, then inspect them like a bulk job. Each search page costs 100 quota units — pages are capped at 5, like the original."
    >
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          value={keywords}
          onChange={(e) => setKeywords(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && keywords.trim() && !running) void start()
          }}
          placeholder="Search keywords…"
          spellCheck={false}
          disabled={running}
          className="h-10 flex-1 rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 disabled:opacity-60 dark:border-edge dark:bg-panel2 dark:text-zinc-100"
        />
        {running ? (
          <button
            type="button"
            onClick={() => void cancel()}
            className="flex h-10 items-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-medium text-white transition-colors hover:bg-red-500"
          >
            <Square className="h-4 w-4" />
            Cancel
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void start()}
            disabled={keywords.trim().length === 0}
            className="flex h-10 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white transition-colors hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Search className="h-4 w-4" />
            Search
          </button>
        )}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        <label className="flex flex-col gap-1 text-xs text-zinc-500 dark:text-zinc-400">
          Sort by
          <select value={order} onChange={(e) => setOrder(e.target.value as SearchParams['order'])} disabled={running} className={selectClass}>
            {ORDERS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-500 dark:text-zinc-400">
          Safe search
          <select value={safeSearch} onChange={(e) => setSafeSearch(e.target.value as SearchParams['safeSearch'])} disabled={running} className={selectClass}>
            <option value="moderate">Moderate</option>
            <option value="strict">Strict</option>
            <option value="none">None</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-500 dark:text-zinc-400">
          Duration
          <select value={videoDuration} onChange={(e) => setVideoDuration(e.target.value as SearchParams['videoDuration'])} disabled={running} className={selectClass}>
            {DURATIONS.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-500 dark:text-zinc-400">
          Timeframe
          <select value={timeframe} onChange={(e) => setTimeframe(e.target.value as SearchParams['timeframe'])} disabled={running} className={selectClass}>
            {TIMEFRAMES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-500 dark:text-zinc-400">
          Relevance language
          <select value={relevanceLanguage} onChange={(e) => setRelevanceLanguage(e.target.value)} disabled={running} className={selectClass}>
            {LANGUAGES.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-500 dark:text-zinc-400">
          Pages (max 5)
          <select value={maxPages} onChange={(e) => setMaxPages(Number(e.target.value))} disabled={running} className={selectClass}>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n} page{n > 1 ? 's' : ''} (≤ {n * 50} results)
              </option>
            ))}
          </select>
        </label>
        {timeframe === 'custom' ? (
          <>
            <label className="flex flex-col gap-1 text-xs text-zinc-500 dark:text-zinc-400">
              From
              <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} disabled={running} className={selectClass} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-zinc-500 dark:text-zinc-400">
              To
              <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} disabled={running} className={selectClass} />
            </label>
          </>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap gap-4 text-sm text-zinc-600 dark:text-zinc-300">
        {(
          [
            ['live', live, setLive, 'Live only'],
            ['cc', cc, setCc, 'Creative Commons'],
            ['hq', hq, setHq, 'HD only'],
            ['3d', dimension3d, setDimension3d, '3D'],
            ['paid', paidProduct, setPaidProduct, 'Paid promotion'],
          ] as const
        ).map(([key, value, setter, label]) => (
          <label key={key} className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={value}
              onChange={(e) => setter(e.target.checked)}
              disabled={running}
              className="h-4 w-4 accent-violet-600"
            />
            {label}
          </label>
        ))}
      </div>

      {progress && (running || progress.phase === 'done') ? (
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
              {result.videoSummaries.length} video(s) fetched
            </span>
            <span className="rounded-full bg-zinc-100 px-3 py-1 text-zinc-600 dark:bg-panel2 dark:text-zinc-300">
              {result.totalFound.toLocaleString('en-US')} total match(es) · {result.pagesUsed} page(s)
            </span>
            {result.cancelled ? (
              <span className="rounded-full bg-amber-500/10 px-3 py-1 font-medium text-amber-600 dark:text-amber-400">
                Cancelled — partial results
              </span>
            ) : null}
          </div>
          <VideoTable
            videos={result.videoSummaries}
            museSend
            onGetMetadata={(v) => {
              setLookupPrefill({ target: 'video', input: `https://youtu.be/${v.id}` })
              setPage('video')
            }}
          />
          <ExportBar
            payload={{
              label: `search-${keywords.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'query'}`,
              videos: result.videos,
              channels: [],
              playlists: [],
              unavailable: [],
            }}
          />
          <AggregatesView aggregates={result.aggregates} />
        </div>
      ) : null}

      {!result && !running && !progress ? (
        <p className="mt-6 flex items-start gap-2 text-sm text-zinc-500 dark:text-zinc-400">
          <Play className="mt-0.5 h-4 w-4 shrink-0" />
          Results will appear here as a video table with the same tag, geotag, link and
          upload-frequency aggregates as bulk jobs.
        </p>
      ) : null}
    </ModuleShell>
  )
}
