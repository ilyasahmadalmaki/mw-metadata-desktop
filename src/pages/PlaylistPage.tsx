import { AlertTriangle, ExternalLink, Layers, ListVideo } from 'lucide-react'
import { useEffect, useState } from 'react'
import { formatWib } from '../../shared/format'
import type { PlaylistSummary, SingleResult } from '../../shared/mwApi'
import { CopyButton } from '../components/CopyButton'
import { EmptyState } from '../components/EmptyState'
import { ExportBar } from '../components/ExportBar'
import { Field, StatCard } from '../components/Fields'
import { LocalizationsView } from '../components/Localizations'
import { ModuleShell } from '../components/ModuleShell'
import { PartStatusList } from '../components/PartStatusList'
import { RawJson } from '../components/RawJson'
import { UrlInput } from '../components/UrlInput'
import { mw } from '../lib/mw'
import { useAppStore } from '../lib/store'

type Tab = 'overview' | 'metadata' | 'raw'
const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'metadata', label: 'Metadata' },
  { id: 'raw', label: 'Raw JSON' },
]

export function PlaylistPage() {
  const [tab, setTab] = useState<Tab>('overview')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<SingleResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [initialInput, setInitialInput] = useState('')
  const lookupPrefill = useAppStore((s) => s.lookupPrefill)
  const setLookupPrefill = useAppStore((s) => s.setLookupPrefill)
  const setPage = useAppStore((s) => s.setPage)
  const setBulkPrefill = useAppStore((s) => s.setBulkPrefill)

  const runLookup = async (value: string) => {
    setLoading(true)
    setError(null)
    setResult(null)
    try {
      const res = await mw().metadataLookup(value)
      setResult(res)
      if (res.error) {
        setError(
          res.error.code === 'cooldown' && res.error.retryAfterMs
            ? `${res.error.message} (${Math.ceil(res.error.retryAfterMs / 1000)}s)`
            : res.error.message,
        )
      } else {
        setTab('overview')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lookup failed.')
    } finally {
      setLoading(false)
    }
  }

  const summary = (result?.kind === 'playlist' ? result.summary : null) as PlaylistSummary | null
  const thumb = summary?.thumbnails.high ?? summary?.thumbnails.medium ?? summary?.thumbnails.standard

  // Reopen from History: prefill the input and run the lookup when a
  // prefill arrives. This must depend on lookupPrefill (not run once on
  // mount): with Phase 15 keep-alive the page stays mounted, so a prefill
  // set while it is hidden would otherwise never fire.
  useEffect(() => {
    const prefill = lookupPrefill
    if (prefill?.target === 'playlist') {
      setLookupPrefill(null)
      setInitialInput(prefill.input)
      void runLookup(prefill.input)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookupPrefill])

  return (
    <ModuleShell
      title="Playlist Scraper"
      description="Paste a playlist URL or playlist ID."
    >
      <UrlInput
        placeholder="https://www.youtube.com/playlist?list=PL…"
        buttonLabel={loading ? 'Fetching…' : 'Fetch Metadata'}
        initialValue={initialInput}
        onSubmit={(value) => void runLookup(value)}
      />

      {error ? (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-700 dark:text-red-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {!result && !loading ? (
        <div className="mt-6">
          <EmptyState
            icon={ListVideo}
            title="No playlist loaded"
            body="Title, description, owner, video count and privacy will appear here. Use Bulk Scraper to expand the playlist into its full video list."
            phase="Phase 3"
          />
        </div>
      ) : null}

      {loading ? (
        <p className="mt-6 text-sm text-zinc-500 dark:text-zinc-400">
          Fetching the playlist and its 4 parts…
        </p>
      ) : null}

      {result && result.found && summary ? (
        <div className="mt-6">
          <div className="flex gap-1 border-b border-zinc-200 dark:border-edge">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={
                  tab === t.id
                    ? 'border-b-2 border-violet-500 px-3 py-2 text-sm font-medium text-zinc-900 dark:text-zinc-50'
                    : 'px-3 py-2 text-sm text-zinc-400 hover:text-zinc-600 dark:text-zinc-500 dark:hover:text-zinc-300'
                }
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'overview' ? (
            <div className="mt-5">
              <div className="flex flex-col gap-5 md:flex-row">
                {thumb ? (
                  <img
                    src={thumb}
                    alt={summary.title ?? ''}
                    className="w-full rounded-xl object-cover md:w-[320px]"
                  />
                ) : null}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-1">
                    <a
                      href={`https://www.youtube.com/playlist?list=${summary.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex min-w-0 items-start gap-1.5 text-lg font-semibold leading-snug text-zinc-900 hover:text-violet-600 dark:text-zinc-50 dark:hover:text-violet-400"
                    >
                      <span>{summary.title ?? summary.id}</span>
                      <ExternalLink className="mt-1.5 h-4 w-4 shrink-0 text-zinc-400" />
                    </a>
                    <CopyButton
                      text={summary.title ?? summary.id}
                      label="Copy title"
                      className="mt-1"
                    />
                  </div>
                  <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                    By{' '}
                    {summary.channelId ? (
                      <a
                        href={`https://www.youtube.com/channel/${summary.channelId}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-violet-600 hover:underline dark:text-violet-400"
                      >
                        {summary.channelTitle ?? summary.channelId}
                      </a>
                    ) : (
                      summary.channelTitle ?? 'Unknown channel'
                    )}
                  </p>
                  {summary.publishedAt ? (
                    <p className="mt-1 flex items-center gap-1 text-sm text-zinc-500 dark:text-zinc-400">
                      <span>Created {formatWib(summary.publishedAt) ?? '—'}</span>
                      <CopyButton text={formatWib(summary.publishedAt)} />
                    </p>
                  ) : null}
                  <p className="mt-1 flex items-center gap-1 font-mono text-xs text-zinc-400 dark:text-zinc-500">
                    <span>Playlist id: {summary.id}</span>
                    <CopyButton text={summary.id} />
                  </p>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3">
                <StatCard
                  label="Videos in playlist"
                  value={summary.itemCount === null ? '—' : summary.itemCount.toLocaleString('en-US')}
                  copyText={summary.itemCount === null ? null : String(summary.itemCount)}
                />
                <StatCard label="Privacy" value={summary.privacyStatus ?? '—'} copyText={summary.privacyStatus} />
              </div>

              <div className="mt-5 rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
                <Field label="Channel" value={summary.channelTitle} />
                <div className="pt-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-medium uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
                      Description
                    </span>
                    <CopyButton text={summary.description} label="Copy description" />
                  </div>
                  <p className="mt-1 max-h-64 overflow-y-auto whitespace-pre-wrap text-sm text-zinc-700 dark:text-zinc-300">
                    {summary.description || 'No description.'}
                  </p>
                </div>
              </div>

              <LocalizationsView
                localizations={summary.localizations}
                partFound={result.partStatus.find((p) => p.part === 'localizations')?.found ?? false}
              />

              <button
                type="button"
                onClick={() => {
                  setBulkPrefill(`https://www.youtube.com/playlist?list=${summary.id}`)
                  setPage('bulk')
                }}
                className="mt-4 flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-violet-500"
              >
                <Layers className="h-4 w-4" />
                Expand this playlist into videos in Bulk Scraper
              </button>
            </div>
          ) : null}

          {tab === 'metadata' ? (
            <div className="mt-5">
              <PartStatusList parts={result.partStatus} />
            </div>
          ) : null}

          {tab === 'raw' ? (
            <div className="mt-5">
              <RawJson data={result.raw} />
            </div>
          ) : null}

          {result.item ? (
            <ExportBar
              payload={{
                label: `playlist-${summary.id}`,
                videos: [],
                channels: [],
                playlists: [result.item],
                unavailable: [],
                raw: { name: 'playlist.json', data: result.raw },
              }}
            />
          ) : null}
        </div>
      ) : null}
    </ModuleShell>
  )
}
