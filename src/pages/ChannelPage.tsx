import { AlertTriangle, Camera, ExternalLink, Layers, Tv } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { formatWib } from '../../shared/format'
import type {
  BulkProgress,
  ChannelSummary,
  DnaSnapshot,
  DnaVideoLimit,
  SingleResult,
} from '../../shared/mwApi'
import { CopyButton } from '../components/CopyButton'
import { EmptyState } from '../components/EmptyState'
import { ExportBar } from '../components/ExportBar'
import { Field, StatCard, formatCount } from '../components/Fields'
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

const DNA_LIMIT_OPTIONS: { value: DnaVideoLimit; label: string }[] = [
  { value: '100', label: '100 latest videos' },
  { value: '250', label: '250 latest videos' },
  { value: '500', label: '500 latest videos' },
  { value: '1000', label: '1,000 latest videos' },
  { value: 'all', label: 'All videos' },
]

export function ChannelPage() {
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

  const summary = (result?.kind === 'channel' ? result.summary : null) as ChannelSummary | null
  const avatar = summary?.thumbnails.high ?? summary?.thumbnails.medium ?? summary?.thumbnails.default

  // DNA snapshot (Stage 7a): limit setting + last snapshot for this channel.
  const [dnaLimit, setDnaLimit] = useState<DnaVideoLimit>('500')
  const [dnaTaking, setDnaTaking] = useState(false)
  const [dnaProgress, setDnaProgress] = useState<BulkProgress | null>(null)
  const [dnaMessage, setDnaMessage] = useState<string | null>(null)
  const [lastSnapshot, setLastSnapshot] = useState<DnaSnapshot | null>(null)
  const dnaJobIdRef = useRef<string | null>(null)

  useEffect(() => {
    const unsubscribe = mw().onBulkProgress((p) => {
      if (p.jobId === dnaJobIdRef.current) setDnaProgress(p)
    })
    return unsubscribe
  }, [])

  useEffect(() => {
    if (!summary) return
    setDnaMessage(null)
    setDnaProgress(null)
    void mw()
      .dnaChannelLimit(summary.id)
      .then(setDnaLimit)
      .catch(() => undefined)
    void mw()
      .dnaListSnapshots(summary.id)
      .then((list) => setLastSnapshot(list[0] ?? null))
      .catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary?.id])

  const takeSnapshot = async () => {
    if (!summary || dnaTaking) return
    const jobId = `dna-${Date.now()}`
    dnaJobIdRef.current = jobId
    setDnaTaking(true)
    setDnaProgress({ jobId, phase: 'start', done: 0, total: 0, message: 'Starting snapshot…' })
    setDnaMessage(null)
    try {
      const res = await mw().dnaTakeSnapshot(jobId, summary.id, dnaLimit)
      if (res.error) {
        setDnaMessage(`Snapshot failed: ${res.error.message}`)
      } else if (res.snapshot) {
        const c = res.snapshot.completeness
        const coverage =
          c.playlistTotalResults !== null
            ? ` of ${c.playlistTotalResults.toLocaleString('en-US')} in the uploads playlist`
            : ''
        setDnaMessage(
          `Snapshot saved — ${res.snapshot.videosAnalyzed} video(s)${coverage}, ` +
            `${formatCount(res.snapshot.subscriberCount)} subscribers, ` +
            `${formatWib(res.snapshot.takenAt) ?? ''}.`,
        )
        setLastSnapshot(res.snapshot)
      }
    } catch (err) {
      setDnaMessage(err instanceof Error ? `Snapshot failed: ${err.message}` : 'Snapshot failed.')
    } finally {
      setDnaTaking(false)
      dnaJobIdRef.current = null
    }
  }

  const cancelSnapshot = async () => {
    if (dnaJobIdRef.current) {
      await mw().dnaTakeSnapshotCancel(dnaJobIdRef.current)
    }
  }

  // Reopen from History: prefill the input and run the lookup when a
  // prefill arrives. This must depend on lookupPrefill (not run once on
  // mount): with Phase 15 keep-alive the page stays mounted, so a prefill
  // set while it is hidden would otherwise never fire.
  useEffect(() => {
    const prefill = lookupPrefill
    if (prefill?.target === 'channel') {
      setLookupPrefill(null)
      setInitialInput(prefill.input)
      void runLookup(prefill.input)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookupPrefill])

  return (
    <ModuleShell
      title="Channel Scraper"
      description="Paste a channel URL, @handle, or channel ID."
    >
      <UrlInput
        placeholder="https://www.youtube.com/@Google"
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
            icon={Tv}
            title="No channel loaded"
            body="Name, description, creation date, subscriber and video counts, thumbnails and branding will appear here. @handles, /user/ and /c/ URLs are resolved to a channel id first, exactly like the original."
            phase="Phase 3"
          />
        </div>
      ) : null}

      {loading ? (
        <p className="mt-6 text-sm text-zinc-500 dark:text-zinc-400">
          Resolving the channel and fetching its 7 parts…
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
              <div className="flex flex-col gap-5 sm:flex-row">
                {avatar ? (
                  <img
                    src={avatar}
                    alt={summary.title ?? ''}
                    className="h-28 w-28 shrink-0 rounded-full object-cover"
                  />
                ) : null}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-1">
                    <a
                      href={`https://www.youtube.com/channel/${summary.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex min-w-0 items-start gap-1.5 text-lg font-semibold text-zinc-900 hover:text-violet-600 dark:text-zinc-50 dark:hover:text-violet-400"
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
                  {summary.customUrl ? (
                    <p className="mt-0.5 flex items-center gap-1 text-sm text-zinc-500 dark:text-zinc-400">
                      <span>{summary.customUrl}</span>
                      <CopyButton text={summary.customUrl} />
                    </p>
                  ) : null}
                  <p className="mt-0.5 flex items-center gap-1 font-mono text-xs text-zinc-400 dark:text-zinc-500">
                    <span>Channel id: {summary.id}</span>
                    <CopyButton text={summary.id} />
                  </p>
                  {summary.publishedAt ? (
                    <p className="mt-0.5 flex items-center gap-1 text-sm text-zinc-500 dark:text-zinc-400">
                      <span>Created {formatWib(summary.publishedAt) ?? '—'}</span>
                      <CopyButton text={formatWib(summary.publishedAt)} />
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="mt-5 grid grid-cols-3 gap-3">
                <StatCard label="Subscribers" value={formatCount(summary.subscriberCount)} copyText={summary.subscriberCount} />
                <StatCard label="Videos" value={formatCount(summary.videoCount)} copyText={summary.videoCount} />
                <StatCard label="Total views" value={formatCount(summary.viewCount)} copyText={summary.viewCount} />
              </div>

              <div className="mt-5 rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
                <Field label="Country" value={summary.countryName ? `${summary.country} — ${summary.countryName}` : null} />
                <Field label="Uploads playlist" value={summary.uploadsPlaylistId} mono />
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

              {summary.uploadsPlaylistId ? (
                <button
                  type="button"
                  onClick={() => {
                    setBulkPrefill(`https://www.youtube.com/playlist?list=${summary.uploadsPlaylistId}`)
                    setPage('bulk')
                  }}
                  className="mt-4 flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-violet-500"
                >
                  <Layers className="h-4 w-4" />
                  Inspect this channel&apos;s videos in Bulk Scraper
                </button>
              ) : null}

              <section className="mt-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  <Camera className="h-4 w-4 text-violet-500" />
                  DNA snapshot
                </h3>
                <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                  Capture this channel&apos;s current strategy — titles, keywords,
                  formats, upload pattern — so it can be compared with a later
                  snapshot. Snapshots are opt-in and stored only on this machine.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <label
                    htmlFor="dna-limit"
                    className="text-sm text-zinc-600 dark:text-zinc-300"
                  >
                    Videos per snapshot
                  </label>
                  <select
                    id="dna-limit"
                    value={dnaLimit}
                    disabled={dnaTaking}
                    onChange={(e) => setDnaLimit(e.target.value as DnaVideoLimit)}
                    className="h-9 rounded-lg border border-zinc-300 bg-white px-2 text-sm text-zinc-900 outline-none focus:border-violet-500 dark:border-edge dark:bg-panel2 dark:text-zinc-100"
                  >
                    {DNA_LIMIT_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void takeSnapshot()}
                    disabled={dnaTaking}
                    className="flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white transition-colors hover:bg-violet-500 disabled:opacity-50"
                  >
                    <Camera className="h-4 w-4" />
                    {dnaTaking ? 'Taking snapshot…' : 'Take snapshot'}
                  </button>
                  {dnaTaking ? (
                    <button
                      type="button"
                      onClick={() => void cancelSnapshot()}
                      className="flex h-9 items-center rounded-lg border border-zinc-300 px-3 text-sm font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:border-edge dark:text-zinc-300 dark:hover:bg-white/5"
                    >
                      Cancel
                    </button>
                  ) : null}
                </div>
                {dnaLimit === 'all' && summary.videoCount ? (
                  <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                    All videos means the full channel ({formatCount(summary.videoCount)}{' '}
                    videos) — this can take several minutes and use more proxy quota.
                  </p>
                ) : null}
                {dnaTaking && dnaProgress ? (
                  <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
                    {dnaProgress.message}
                  </p>
                ) : null}
                {dnaMessage ? (
                  <p className="mt-2 text-sm text-zinc-700 dark:text-zinc-300">{dnaMessage}</p>
                ) : null}
                {lastSnapshot && !dnaMessage ? (
                  <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
                    Last snapshot: {lastSnapshot.videosAnalyzed} video(s),{' '}
                    {formatWib(lastSnapshot.takenAt) ?? '—'}
                    {lastSnapshot.completeness.capped ? ' (capped at the limit)' : ''}.
                  </p>
                ) : null}
                <p className="mt-2 text-xs text-zinc-400 dark:text-zinc-500">
                  Compare snapshots, read the evolution report, and see the
                  Before/After dashboard in the DNA Evolution Tracker.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    const store = useAppStore.getState()
                    store.setDnaChannelId(summary.id)
                    store.setPage('dna')
                  }}
                  className="mt-3 flex items-center gap-2 rounded-lg border border-violet-500/40 bg-violet-500/10 px-4 py-2 text-sm font-medium text-violet-700 transition-colors hover:bg-violet-500/20 dark:text-violet-300"
                >
                  <Camera className="h-4 w-4" />
                  Track this channel&apos;s DNA
                </button>
              </section>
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
                label: `channel-${summary.id}`,
                videos: [],
                channels: [result.item],
                playlists: [],
                unavailable: [],
                raw: { name: 'channel.json', data: result.raw },
              }}
            />
          ) : null}
        </div>
      ) : null}
    </ModuleShell>
  )
}
