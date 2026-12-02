import { ArrowLeftRight, Camera, Download, Map as MapIcon, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type {
  BulkProgress,
  ChannelBlueprint,
  DnaEvent,
  DnaEvolutionReport,
  DnaFeatureProfile,
  DnaReportSection,
  DnaSnapshot,
  DnaSnapshotVideo,
  DnaVideoLimit,
} from '../../shared/mwApi'
import { formatWib } from '../../shared/format'
import { mw } from '../lib/mw'
import { useAppStore } from '../lib/store'
import { CopyButton } from '../components/CopyButton'
import { formatCount } from '../components/Fields'
import { KeywordMovement } from '../components/KeywordMovement'
import { ModuleShell } from '../components/ModuleShell'
import { ShiftBadge } from '../components/ShiftBadge'
import { SnapshotTimeline } from '../components/SnapshotTimeline'
import { UrlInput } from '../components/UrlInput'

const DNA_LIMIT_OPTIONS: { value: DnaVideoLimit; label: string }[] = [
  { value: '100', label: '100 latest' },
  { value: '250', label: '250 latest' },
  { value: '500', label: '500 latest' },
  { value: '1000', label: '1,000 latest' },
  { value: 'all', label: 'All videos' },
]

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function fmtDuration(seconds: number | null): string {
  if (seconds === null) return '—'
  const s = Math.round(seconds)
  if (s < 60) return `${s}s`
  return `${Math.floor(s / 60)}m ${s % 60}s`
}

function sectionText(section: DnaReportSection): string {
  const lines = [section.title]
  for (const f of section.findings) {
    lines.push(`[${f.class}] ${f.title}`)
    lines.push(f.detail)
    for (const e of f.evidence) lines.push(`  - ${e}`)
  }
  if (section.note) lines.push(section.note)
  return lines.join('\n')
}

function downloadBlueprintMd(bp: ChannelBlueprint) {
  const blob = new Blob([bp.markdown], { type: 'text/markdown' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `channel-blueprint-${bp.channelId}-${bp.comparedSnapshots[0]}-to-${bp.comparedSnapshots[1]}.md`
  a.click()
  URL.revokeObjectURL(url)
}

function downloadReportJson(report: DnaEvolutionReport) {
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `dna-report-${report.channelId}-${report.blueprintInput.compared_snapshots[0]}-to-${report.blueprintInput.compared_snapshots[1]}.json`
  a.click()
  URL.revokeObjectURL(url)
}

/** One Before/After stat: A value, B value, and the direction of the move. */
function BeforeAfterStat({
  label,
  valueA,
  valueB,
  pct,
}: {
  label: string
  valueA: string
  valueB: string
  pct: number | null
}) {
  const dir = pct === null || Math.abs(pct) < 0.5 ? 'flat' : pct > 0 ? 'up' : 'down'
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-edge dark:bg-panel">
      <p className="text-xs text-zinc-500 dark:text-zinc-400">{label}</p>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="text-sm font-medium text-zinc-500 dark:text-zinc-400">{valueA}</span>
        <span className="text-zinc-300 dark:text-zinc-600">→</span>
        <span className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">{valueB}</span>
      </div>
      <p
        className={`mt-0.5 text-[11px] font-medium ${
          dir === 'up'
            ? 'text-emerald-600 dark:text-emerald-400'
            : dir === 'down'
              ? 'text-red-600 dark:text-red-400'
              : 'text-zinc-400 dark:text-zinc-500'
        }`}
      >
        {pct === null ? 'No change measured' : `${pct >= 0 ? '+' : ''}${pct.toFixed(0)}% vs snapshot A`}
      </p>
    </div>
  )
}

export function DnaTrackerPage() {
  const dnaChannelId = useAppStore((s) => s.dnaChannelId)
  const setDnaChannelId = useAppStore((s) => s.setDnaChannelId)
  const [input, setInput] = useState('')
  const [channelId, setChannelId] = useState<string | null>(null)
  const [channelTitle, setChannelTitle] = useState<string | null>(null)
  const [loadingChannel, setLoadingChannel] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [snapshots, setSnapshots] = useState<DnaSnapshot[]>([])
  const [reports, setReports] = useState<DnaEvolutionReport[]>([])
  const [events, setEvents] = useState<DnaEvent[]>([])
  const [selected, setSelected] = useState<number[]>([])
  const [dnaLimit, setDnaLimit] = useState<DnaVideoLimit>('500')
  const [taking, setTaking] = useState(false)
  const [progress, setProgress] = useState<BulkProgress | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [comparing, setComparing] = useState(false)
  const [compareError, setCompareError] = useState<string | null>(null)
  const [activeReport, setActiveReport] = useState<DnaEvolutionReport | null>(null)
  const [blueprint, setBlueprint] = useState<ChannelBlueprint | null>(null)
  const [blueprintLoading, setBlueprintLoading] = useState(false)
  const [blueprintError, setBlueprintError] = useState<string | null>(null)
  const [doneSteps, setDoneSteps] = useState<string[]>([])
  const [profileA, setProfileA] = useState<DnaFeatureProfile | null>(null)
  const [profileB, setProfileB] = useState<DnaFeatureProfile | null>(null)
  const [videosA, setVideosA] = useState<DnaSnapshotVideo[]>([])
  const [videosB, setVideosB] = useState<DnaSnapshotVideo[]>([])
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)
  const [deletingReportId, setDeletingReportId] = useState<number | null>(null)
  const jobIdRef = useRef<string | null>(null)

  useEffect(() => {
    const unsubscribe = mw().onBulkProgress((p) => {
      if (p.jobId === jobIdRef.current) setProgress(p)
    })
    return unsubscribe
  }, [])

  const refreshLists = async (id: string) => {
    try {
      const [snaps, reps, evts] = await Promise.all([
        mw().dnaListSnapshots(id),
        mw().dnaListReports(id),
        mw().dnaListEvents(id),
      ])
      setSnapshots(snaps)
      setReports(reps)
      setEvents(evts)
    } catch {
      // Lists stay as they are; the page still works.
    }
  }

  const loadChannel = async (value: string) => {
    setLoadingChannel(true)
    setLoadError(null)
    setActiveReport(null)
    setProfileA(null)
    setProfileB(null)
    setSelected([])
    try {
      const res = await mw().metadataLookup(value)
      if (res.error || res.kind !== 'channel' || !res.summary) {
        setLoadError(res.error?.message ?? 'That input is not a channel.')
        setChannelId(null)
        setChannelTitle(null)
        return
      }
      const id = res.summary.id
      setChannelId(id)
      setChannelTitle(res.summary.title)
      setInput(value)
      try {
        setDnaLimit(await mw().dnaChannelLimit(id))
      } catch {
        // Keep the default.
      }
      await refreshLists(id)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Channel lookup failed.')
      setChannelId(null)
    } finally {
      setLoadingChannel(false)
    }
  }

  // Prefill from the Channel page's "Track this channel's DNA" shortcut.
  // This must depend on dnaChannelId (not run once on mount): with Phase
  // 15 keep-alive the page stays mounted, so a shortcut clicked while it
  // is hidden would otherwise never fire.
  useEffect(() => {
    if (!dnaChannelId) return
    setDnaChannelId(null)
    setInput(dnaChannelId)
    void loadChannel(dnaChannelId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dnaChannelId])

  const takeSnapshot = async () => {
    if (!channelId || taking) return
    const jobId = `dna-${Date.now()}`
    jobIdRef.current = jobId
    setTaking(true)
    setProgress({ jobId, phase: 'start', done: 0, total: 0, message: 'Starting snapshot…' })
    setMessage(null)
    try {
      const res = await mw().dnaTakeSnapshot(jobId, channelId, dnaLimit)
      if (res.error) {
        setMessage(`Snapshot failed: ${res.error.message}`)
      } else if (res.snapshot) {
        const c = res.snapshot.completeness
        const coverage =
          c.playlistTotalResults !== null
            ? ` of ${c.playlistTotalResults.toLocaleString('en-US')} in the uploads playlist`
            : ''
        setMessage(
          `Snapshot saved — ${res.snapshot.videosAnalyzed} video(s)${coverage}, ` +
            `${formatCount(res.snapshot.subscriberCount)} subscribers, ` +
            `${formatWib(res.snapshot.takenAt) ?? ''}.`,
        )
        await refreshLists(channelId)
      }
    } catch (err) {
      setMessage(err instanceof Error ? `Snapshot failed: ${err.message}` : 'Snapshot failed.')
    } finally {
      setTaking(false)
      jobIdRef.current = null
    }
  }

  const toggleSelect = (id: number) => {
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id)
      if (prev.length >= 2) return [prev[1], id]
      return [...prev, id]
    })
  }

  const loadDashboard = async (report: DnaEvolutionReport) => {
    try {
      const [pA, pB, gA, gB] = await Promise.all([
        mw().dnaSnapshotProfile(report.snapshotAId),
        mw().dnaSnapshotProfile(report.snapshotBId),
        mw().dnaGetSnapshot(report.snapshotAId),
        mw().dnaGetSnapshot(report.snapshotBId),
      ])
      setProfileA(pA)
      setProfileB(pB)
      setVideosA(gA?.videos ?? [])
      setVideosB(gB?.videos ?? [])
    } catch {
      setProfileA(null)
      setProfileB(null)
    }
  }

  const openReport = (report: DnaEvolutionReport) => {
    setActiveReport(report)
    setBlueprint(null)
    setBlueprintError(null)
    setDoneSteps([])
    setProfileA(null)
    setProfileB(null)
    setVideosA([])
    setVideosB([])
    void loadDashboard(report)
  }

  const generateBlueprint = async () => {
    if (!activeReport?.id || blueprintLoading) return
    setBlueprintLoading(true)
    setBlueprintError(null)
    try {
      const bp = await mw().dnaBlueprint(activeReport.id)
      if (!bp) {
        setBlueprintError('Blueprint could not be generated for this report.')
        return
      }
      setBlueprint(bp)
      setDoneSteps([])
    } catch (err) {
      setBlueprintError(err instanceof Error ? err.message : 'Blueprint failed.')
    } finally {
      setBlueprintLoading(false)
    }
  }

  const toggleStep = (id: string) => {
    setDoneSteps((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const compareSelected = async () => {
    if (selected.length !== 2 || comparing) return
    const ordered = selected
      .map((id) => snapshots.find((s) => s.id === id))
      .filter((s): s is DnaSnapshot => Boolean(s))
      .sort((a, b) => a.takenAt.localeCompare(b.takenAt))
    if (ordered.length !== 2) return
    setComparing(true)
    setCompareError(null)
    try {
      const res = await mw().dnaCompare(ordered[0].id, ordered[1].id)
      if (res.error || !res.report) {
        setCompareError(res.error?.message ?? 'Comparison failed.')
        return
      }
      if (channelId) await refreshLists(channelId)
      openReport(res.report)
    } catch (err) {
      setCompareError(err instanceof Error ? err.message : 'Comparison failed.')
    } finally {
      setComparing(false)
    }
  }

  const deleteSnapshot = async (id: number) => {
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id)
      return
    }
    setConfirmDeleteId(null)
    setDeletingId(id)
    try {
      await mw().dnaDeleteSnapshot(id)
      setSelected((prev) => prev.filter((x) => x !== id))
      if (activeReport && (activeReport.snapshotAId === id || activeReport.snapshotBId === id)) {
        setActiveReport(null)
        setProfileA(null)
        setProfileB(null)
      }
      if (channelId) await refreshLists(channelId)
    } finally {
      setDeletingId(null)
    }
  }

  const deleteReport = async (id: number) => {
    setDeletingReportId(id)
    try {
      await mw().dnaDeleteReport(id)
      if (activeReport?.id === id) {
        setActiveReport(null)
        setProfileA(null)
        setProfileB(null)
      }
      if (channelId) await refreshLists(channelId)
    } finally {
      setDeletingReportId(null)
    }
  }

  const snapA = activeReport ? snapshots.find((s) => s.id === activeReport.snapshotAId) : undefined
  const snapB = activeReport ? snapshots.find((s) => s.id === activeReport.snapshotBId) : undefined

  const pctOf = (a: number | null, b: number | null): number | null => {
    if (a === null || b === null || a === 0) return null
    return ((b - a) / a) * 100
  }

  // Category share rows for the dashboard: top 5 by the larger share.
  const catRows =
    profileA && profileB
      ? [...new Map([...profileA.categories, ...profileB.categories].map((c) => [c.key, c])).values()]
          .map((c) => ({
            key: c.key,
            name: c.name,
            shareA: profileA.categories.find((x) => x.key === c.key)?.share ?? 0,
            shareB: profileB.categories.find((x) => x.key === c.key)?.share ?? 0,
          }))
          .sort((x, y) => Math.max(y.shareA, y.shareB) - Math.max(x.shareA, x.shareB))
          .slice(0, 5)
      : []
  const maxWeekday = profileA && profileB ? Math.max(0, ...profileA.cadence.weekday, ...profileB.cadence.weekday) : 0

  return (
    <ModuleShell
      title="DNA Evolution Tracker"
      description="Snapshot a competitor channel over time, compare two snapshots, and read the evolution report. Monitoring is opt-in — nothing is tracked until you take a snapshot."
    >
      <section className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
        <UrlInput
          placeholder="Channel URL, @handle, or channel ID — e.g. https://www.youtube.com/@Google"
          buttonLabel={loadingChannel ? 'Loading…' : 'Load channel'}
          initialValue={input}
          onSubmit={(v) => void loadChannel(v)}
        />
        {loadError ? (
          <p className="mt-3 text-sm text-red-600 dark:text-red-400">{loadError}</p>
        ) : null}
        {channelId ? (
          <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-300">
            Tracking <span className="font-semibold text-zinc-900 dark:text-zinc-50">{channelTitle ?? channelId}</span>
            {' · '}
            <span className="font-mono text-xs">{channelId}</span>
          </p>
        ) : (
          <p className="mt-3 text-sm text-zinc-500 dark:text-zinc-400">
            Load a channel to see its snapshots, or take the first one. Snapshots are stored
            locally in the app database — one per channel, never mixed.
          </p>
        )}
      </section>

      {channelId ? (
        <>
          <section className="mt-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Take snapshot</h3>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              Captures the channel&apos;s current state: counts, the latest videos (up to the
              limit), and the dna-v1 feature profile. A snapshot of 500 videos costs roughly
              20 proxy quota units.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <select
                id="dna-limit"
                value={dnaLimit}
                disabled={taking}
                onChange={(e) => setDnaLimit(e.target.value as DnaVideoLimit)}
                className="h-10 rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-900 outline-none focus:border-violet-500 dark:border-edge dark:bg-panel2 dark:text-zinc-100"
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
                disabled={taking}
                className="flex h-10 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white transition-colors hover:bg-violet-500 disabled:opacity-50"
              >
                <Camera className="h-4 w-4" />
                {taking ? 'Taking snapshot…' : 'Take snapshot'}
              </button>
              {taking ? (
                <button
                  type="button"
                  onClick={() => {
                    if (jobIdRef.current) void mw().dnaTakeSnapshotCancel(jobIdRef.current)
                  }}
                  className="flex h-10 items-center rounded-lg border border-zinc-300 px-3 text-sm font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:border-edge dark:text-zinc-300 dark:hover:bg-white/5"
                >
                  Cancel
                </button>
              ) : null}
            </div>
            {dnaLimit === 'all' && snapB?.videoCount ? (
              <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                “All videos” on this channel can take several minutes and use more proxy quota.
              </p>
            ) : null}
            {taking && progress ? (
              <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">{progress.message}</p>
            ) : null}
            {message ? <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">{message}</p> : null}
          </section>

          <section className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                Snapshots ({snapshots.length})
              </h3>
              <button
                type="button"
                onClick={() => void compareSelected()}
                disabled={selected.length !== 2 || comparing}
                className="flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-3 text-sm font-medium text-white transition-colors hover:bg-violet-500 disabled:opacity-50"
              >
                <ArrowLeftRight className="h-4 w-4" />
                {comparing ? 'Comparing…' : selected.length === 2 ? 'Compare selected' : 'Select 2 snapshots to compare'}
              </button>
            </div>
            {selected.length === 1 ? (
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                One snapshot selected — comparison needs a second snapshot taken later.
              </p>
            ) : null}
            {compareError ? (
              <p className="mt-2 text-sm text-red-600 dark:text-red-400">{compareError}</p>
            ) : null}
            <SnapshotTimeline
              snapshots={snapshots}
              selected={selected}
              onToggleSelect={toggleSelect}
              onDelete={(id) => void deleteSnapshot(id)}
              events={events}
              deletingId={deletingId}
              confirmDeleteId={confirmDeleteId}
            />
          </section>

          {reports.length > 0 ? (
            <section className="mt-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                Stored reports ({reports.length})
              </h3>
              <ul className="mt-3 space-y-2">
                {reports.map((r) => (
                  <li
                    key={r.id}
                    className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-100 px-3 py-2 dark:border-white/5"
                  >
                    <button
                      type="button"
                      onClick={() => openReport(r)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <span className="block truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                        {r.blueprintInput.compared_snapshots[0]} → {r.blueprintInput.compared_snapshots[1]}
                      </span>
                      <span className="block truncate text-xs text-zinc-500 dark:text-zinc-400">
                        {r.summary}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteReport(r.id ?? 0)}
                      disabled={deletingReportId === r.id}
                      aria-label={`Delete report ${r.blueprintInput.compared_snapshots[0]} to ${r.blueprintInput.compared_snapshots[1]}`}
                      title="Delete this report"
                      className="shrink-0 rounded p-1.5 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-red-600 dark:hover:bg-white/5 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}

      {activeReport ? (
        <section className="mt-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
                Evolution report: {activeReport.blueprintInput.compared_snapshots[0]} →{' '}
                {activeReport.blueprintInput.compared_snapshots[1]}
              </h3>
              <p className="mt-1 max-w-2xl text-sm text-zinc-500 dark:text-zinc-400">
                {activeReport.summary}
              </p>
            </div>
            <div className="flex gap-2">
              <CopyButton text={JSON.stringify(activeReport, null, 2)} label="Copy report JSON" />
              <button
                type="button"
                onClick={() => downloadReportJson(activeReport)}
                className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs font-medium text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/5 dark:hover:text-zinc-200"
              >
                <Download className="h-3.5 w-3.5" />
                Download JSON
              </button>
            </div>
          </div>
          <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
            {activeReport.trendNote}
          </p>

          {profileA && profileB && snapA && snapB ? (
            <>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <BeforeAfterStat
                  label="Subscribers"
                  valueA={formatCount(snapA.subscriberCount)}
                  valueB={formatCount(snapB.subscriberCount)}
                  pct={pctOf(Number(snapA.subscriberCount), Number(snapB.subscriberCount))}
                />
                <BeforeAfterStat
                  label="Videos analyzed"
                  valueA={String(snapA.videosAnalyzed)}
                  valueB={String(snapB.videosAnalyzed)}
                  pct={pctOf(snapA.videosAnalyzed, snapB.videosAnalyzed)}
                />
                <BeforeAfterStat
                  label="Upload cadence (videos/week)"
                  valueA={(profileA.cadence.videosPerWeek ?? 0).toFixed(1)}
                  valueB={(profileB.cadence.videosPerWeek ?? 0).toFixed(1)}
                  pct={pctOf(profileA.cadence.videosPerWeek, profileB.cadence.videosPerWeek)}
                />
                <BeforeAfterStat
                  label="Median duration"
                  valueA={fmtDuration(profileA.durationMedianSeconds)}
                  valueB={fmtDuration(profileB.durationMedianSeconds)}
                  pct={pctOf(profileA.durationMedianSeconds, profileB.durationMedianSeconds)}
                />
                <BeforeAfterStat
                  label="Median views"
                  valueA={formatCount(
                    profileA.performance.medianViews === null ? null : String(profileA.performance.medianViews),
                  )}
                  valueB={formatCount(
                    profileB.performance.medianViews === null ? null : String(profileB.performance.medianViews),
                  )}
                  pct={pctOf(profileA.performance.medianViews, profileB.performance.medianViews)}
                />
              </div>

              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
                  <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                    Keyword movement
                  </h4>
                  <KeywordMovement profileA={profileA} profileB={profileB} />
                </div>
                <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
                  <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                    Category share — A vs B
                  </h4>
                  <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                    Violet is snapshot A (older), emerald is snapshot B (newer).
                  </p>
                  <div className="mt-3 space-y-2.5">
                    {catRows.map((c) => (
                      <div key={c.key} className="text-xs">
                        <div className="flex justify-between gap-2">
                          <span className="font-medium text-zinc-900 dark:text-zinc-100">{c.name}</span>
                          <span className="font-mono text-zinc-500 dark:text-zinc-400">
                            {(c.shareA * 100).toFixed(1)}% → {(c.shareB * 100).toFixed(1)}%
                          </span>
                        </div>
                        <div className="mt-1 space-y-1">
                          <div className="h-2 overflow-hidden rounded bg-zinc-100 dark:bg-panel2">
                            <div className="h-full rounded bg-violet-500" style={{ width: `${c.shareA * 100}%` }} />
                          </div>
                          <div className="h-2 overflow-hidden rounded bg-zinc-100 dark:bg-panel2">
                            <div className="h-full rounded bg-emerald-500" style={{ width: `${c.shareB * 100}%` }} />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <h4 className="mt-5 text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                    Uploads by weekday — A vs B
                  </h4>
                  <div className="mt-3 space-y-1.5">
                    {WEEKDAYS.map((day, i) => (
                      <div key={day} className="flex items-center gap-3 text-xs">
                        <span className="w-8 shrink-0 font-mono text-zinc-500 dark:text-zinc-400">{day}</span>
                        <div className="h-4 flex-1 overflow-hidden rounded bg-zinc-100 dark:bg-panel2">
                          <div
                            className="h-full rounded bg-violet-500"
                            style={{ width: `${maxWeekday > 0 ? (profileA.cadence.weekday[i] / maxWeekday) * 100 : 0}%` }}
                          />
                        </div>
                        <div className="h-4 flex-1 overflow-hidden rounded bg-zinc-100 dark:bg-panel2">
                          <div
                            className="h-full rounded bg-emerald-500"
                            style={{ width: `${maxWeekday > 0 ? (profileB.cadence.weekday[i] / maxWeekday) * 100 : 0}%` }}
                          />
                        </div>
                        <span className="w-12 text-right font-mono text-zinc-500 dark:text-zinc-400">
                          {profileA.cadence.weekday[i]} → {profileB.cadence.weekday[i]}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="mt-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
                <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  Thumbnail contact sheet
                </h4>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  The 12 newest thumbnails of each snapshot, side by side, for human eyeballing.
                  Style is your judgment — the report makes no machine claim about it.
                </p>
                <div className="mt-3 grid gap-4 md:grid-cols-2">
                  {[
                    { label: `Snapshot A — ${formatWib(snapA.takenAt) ?? ''}`, videos: videosA },
                    { label: `Snapshot B — ${formatWib(snapB.takenAt) ?? ''}`, videos: videosB },
                  ].map((col) => (
                    <div key={col.label}>
                      <p className="text-xs font-medium text-zinc-600 dark:text-zinc-300">{col.label}</p>
                      <div className="mt-2 grid grid-cols-3 gap-2">
                        {col.videos.slice(0, 12).map((v) =>
                          v.thumbnailUrl ? (
                            <img
                              key={v.videoId}
                              src={v.thumbnailUrl}
                              alt={v.title ?? v.videoId}
                              title={v.title ?? v.videoId}
                              loading="lazy"
                              className="aspect-video w-full rounded object-cover bg-zinc-100 dark:bg-panel2"
                            />
                          ) : (
                            <div
                              key={v.videoId}
                              title={v.title ?? v.videoId}
                              className="flex aspect-video w-full items-center justify-center rounded bg-zinc-100 p-1 text-center text-[10px] text-zinc-400 dark:bg-panel2 dark:text-zinc-500"
                            >
                              No thumbnail
                            </div>
                          ),
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : null}

          <div className="mt-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
            <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Blueprint handoff</h4>
            <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">
              <span className="font-medium text-zinc-900 dark:text-zinc-100">Positioning now: </span>
              {activeReport.blueprintInput.positioning_now}
            </p>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">
              <span className="font-medium text-zinc-900 dark:text-zinc-100">Niche shift: </span>
              {activeReport.blueprintInput.niche_shift.from} → {activeReport.blueprintInput.niche_shift.to}
            </p>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">
              <span className="font-medium text-zinc-900 dark:text-zinc-100">Recommendation: </span>
              <span className="rounded-full border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-violet-700 dark:text-violet-300">
                {activeReport.blueprintInput.recommendation}
              </span>{' '}
              {activeReport.blueprintInput.recommendation_reason}
            </p>
          </div>

          <div className="mt-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h4 className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                <MapIcon className="h-4 w-4 text-violet-500" />
                Channel Blueprint
              </h4>
              {blueprint ? (
                <div className="flex gap-2">
                  <CopyButton text={blueprint.markdown} label="Copy blueprint" />
                  <button
                    type="button"
                    onClick={() => downloadBlueprintMd(blueprint)}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs font-medium text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/5 dark:hover:text-zinc-200"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download .md
                  </button>
                </div>
              ) : null}
            </div>
            {!blueprint ? (
              <>
                <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">
                  Turn this report into a step-by-step action plan plus an exportable strategy
                  document — built only from what the two snapshots actually show.
                </p>
                <button
                  type="button"
                  onClick={() => void generateBlueprint()}
                  disabled={blueprintLoading}
                  className="mt-3 inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-violet-500 disabled:opacity-50"
                >
                  {blueprintLoading ? 'Generating…' : 'Generate Blueprint'}
                </button>
                {blueprintError ? (
                  <p className="mt-2 text-sm text-red-600 dark:text-red-400">{blueprintError}</p>
                ) : null}
              </>
            ) : (
              <>
                <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">
                  <span className="font-medium text-zinc-900 dark:text-zinc-100">Recommendation: </span>
                  <span className="rounded-full border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-violet-700 dark:text-violet-300">
                    {blueprint.recommendation}
                  </span>{' '}
                  {blueprint.recommendationReason}
                </p>
                <div className="mt-3">
                  <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                    <span>
                      {doneSteps.length} / {blueprint.steps.length} steps done
                    </span>
                    <span>
                      {blueprint.steps.length > 0
                        ? `${Math.round((doneSteps.length / blueprint.steps.length) * 100)}%`
                        : '—'}
                    </span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded bg-zinc-100 dark:bg-panel2">
                    <div
                      className="h-full rounded bg-violet-500 transition-all"
                      style={{
                        width: `${
                          blueprint.steps.length > 0
                            ? (doneSteps.length / blueprint.steps.length) * 100
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
                <ul className="mt-3 space-y-3">
                  {blueprint.steps.map((step) => {
                    const done = doneSteps.includes(step.id)
                    return (
                      <li key={step.id} className="flex gap-3">
                        <input
                          type="checkbox"
                          checked={done}
                          onChange={() => toggleStep(step.id)}
                          aria-label={`Mark step done: ${step.title}`}
                          className="mt-1 h-4 w-4 shrink-0 accent-violet-600"
                        />
                        <div className="min-w-0">
                          <p
                            className={`text-sm font-medium ${
                              done
                                ? 'text-zinc-400 line-through dark:text-zinc-500'
                                : 'text-zinc-900 dark:text-zinc-100'
                            }`}
                          >
                            {step.title}
                            <span className="ml-2 rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:bg-white/5 dark:text-zinc-400">
                              {step.timebox}
                            </span>
                          </p>
                          <p className="mt-0.5 text-sm text-zinc-600 dark:text-zinc-300">{step.detail}</p>
                          <p className="mt-0.5 text-xs italic text-zinc-400 dark:text-zinc-500">
                            Why: {step.why}
                          </p>
                        </div>
                      </li>
                    )
                  })}
                </ul>
                {blueprint.limitations.length > 0 ? (
                  <p className="mt-3 text-[11px] italic text-zinc-400 dark:text-zinc-500">
                    Limits: {blueprint.limitations[0]}
                  </p>
                ) : null}
              </>
            )}
          </div>

          {activeReport.sections.map((section) => (
            <article
              key={section.key}
              className="mt-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel"
            >
              <div className="flex items-center justify-between gap-3">
                <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">{section.title}</h4>
                <CopyButton text={sectionText(section)} label="Copy section" />
              </div>
              {section.note ? (
                <p className="mt-2 text-sm italic text-zinc-500 dark:text-zinc-400">{section.note}</p>
              ) : null}
              {section.findings.length === 0 && !section.note ? (
                <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
                  Nothing to report in this section.
                </p>
              ) : null}
              <ul className="mt-3 space-y-4">
                {section.findings.map((f) => (
                  <li key={f.id} className="border-l-2 border-violet-500/40 pl-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <ShiftBadge findingClass={f.class} />
                      <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{f.title}</span>
                    </div>
                    <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">{f.detail}</p>
                    {f.evidence.length > 0 ? (
                      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-zinc-500 dark:text-zinc-400">
                        {f.evidence.map((e, i) => (
                          <li key={i}>{e}</li>
                        ))}
                      </ul>
                    ) : null}
                    <p className="mt-1 text-[11px] text-zinc-400 dark:text-zinc-500">
                      Confidence: {f.confidence} · Sample: {f.sampleSize} videos · Magnitude:{' '}
                      {f.magnitude.toFixed(2)}
                    </p>
                    {f.limitations.length > 0 ? (
                      <p className="mt-0.5 text-[11px] italic text-zinc-400 dark:text-zinc-500">
                        Limits: {f.limitations[0]}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </section>
      ) : null}
    </ModuleShell>
  )
}
