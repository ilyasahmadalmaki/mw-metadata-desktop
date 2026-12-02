import { ArrowRight, History, Layers, Play, Search, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { formatWib, formatWibTime } from '../../shared/format'
import type { HistoryEntry, HistoryStats } from '../../shared/mwApi'
import { ModuleShell } from '../components/ModuleShell'
import { mw } from '../lib/mw'
import { useAppStore } from '../lib/store'

const QUICK_ACCESS = [
  { id: 'video' as const, label: 'Video Scraper', icon: Play, blurb: 'Look up one video' },
  { id: 'bulk' as const, label: 'Bulk Scraper', icon: Layers, blurb: 'Many URLs at once' },
  { id: 'search' as const, label: 'Search Explorer', icon: Search, blurb: 'Find videos by keyword' },
  { id: 'muse-results' as const, label: 'Hasil Muse', icon: Sparkles, blurb: 'Blueprints from Muse' },
]

export function DashboardPage() {
  const setPage = useAppStore((s) => s.setPage)
  const serviceStatus = useAppStore((s) => s.serviceStatus)
  const appInfo = useAppStore((s) => s.appInfo)
  const museJobs = useAppStore((s) => s.museJobs)
  const [stats, setStats] = useState<HistoryStats | null>(null)
  const [recent, setRecent] = useState<HistoryEntry[]>([])

  useEffect(() => {
    let cancelled = false
    void Promise.all([mw().historyStats(), mw().historyList('', 5)])
      .then(([s, entries]) => {
        if (cancelled) return
        setStats(s)
        setRecent(entries)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  const cards = [
    { label: 'Videos processed', value: stats ? stats.videos.toLocaleString('en-US') : '—' },
    { label: 'Channels inspected', value: stats ? stats.channels.toLocaleString('en-US') : '—' },
    { label: 'Playlists inspected', value: stats ? stats.playlists.toLocaleString('en-US') : '—' },
    { label: 'History entries', value: stats ? stats.entries.toLocaleString('en-US') : '—' },
  ]
  // Latest finished blueprint (Phase 16): the dashboard points at it so
  // a fresh result is one click away instead of buried in the tab.
  const latestBlueprint = museJobs.find(
    (j) => j.kind === 'job' && j.status === 'done' && j.blueprint,
  )

  return (
    <ModuleShell title="Dashboard" description="Overview of recent scraping activity.">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((s) => (
          <div
            key={s.label}
            className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-edge dark:bg-panel"
          >
            <p className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{s.value}</p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{s.label}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Service status</h3>
          <div className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <span className="text-zinc-500 dark:text-zinc-400">YouTube proxy</span>
              <span className="font-medium text-zinc-900 dark:text-zinc-100">
                {serviceStatus.state === 'online'
                  ? `Online · ${serviceStatus.latencyMs ?? '?'} ms`
                  : serviceStatus.state === 'checking'
                    ? 'Checking…'
                    : 'Offline'}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-zinc-500 dark:text-zinc-400">Endpoint</span>
              <span className="truncate font-mono text-xs text-zinc-900 dark:text-zinc-100">
                ytapi.apps.mattw.io
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-zinc-500 dark:text-zinc-400">Last checked</span>
              <span className="text-zinc-900 dark:text-zinc-100">
                {formatWibTime(serviceStatus.checkedAt) ?? '—'}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-zinc-500 dark:text-zinc-400">App version</span>
              <span className="text-zinc-900 dark:text-zinc-100">
                {appInfo ? `${appInfo.version} · Electron ${appInfo.electron}` : '—'}
              </span>
            </div>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-zinc-400 dark:text-zinc-500">
            {serviceStatus.message}. Data comes from the author&apos;s proxy (Phase 1 decision:
            Option A, no personal API key).
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Quick access</h3>
          <div className="mt-3 space-y-2">
            {QUICK_ACCESS.map((q) => (
              <button
                key={q.id}
                type="button"
                onClick={() => setPage(q.id)}
                className="flex w-full items-center gap-3 rounded-lg border border-zinc-200 px-3 py-2.5 text-left transition-colors hover:border-cyan-400/50 hover:bg-cyan-400/5 dark:border-edge dark:hover:bg-white/5"
              >
                <q.icon className="h-4 w-4 text-cyan-600 dark:text-cyan-300" />
                <span className="flex-1">
                  <span className="block text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    {q.label}
                  </span>
                  <span className="block text-xs text-zinc-500 dark:text-zinc-400">{q.blurb}</span>
                </span>
                <ArrowRight className="h-4 w-4 text-zinc-400" />
              </button>
            ))}
          </div>
          {latestBlueprint ? (
            <button
              type="button"
              onClick={() => setPage('muse-results')}
              className="mt-3 flex w-full items-center gap-3 rounded-lg border border-cyan-400/30 bg-cyan-400/5 px-3 py-2.5 text-left transition-colors hover:bg-cyan-400/10"
            >
              <Sparkles className="h-4 w-4 shrink-0 text-cyan-500 dark:text-cyan-300" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  Blueprint terbaru: {latestBlueprint.title ?? latestBlueprint.videoId}
                </span>
                <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                  Selesai · buka di Hasil Muse
                </span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-zinc-400" />
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-6 rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-50">
          <History className="h-4 w-4 text-zinc-400" />
          Recent history
        </h3>
        {recent.length === 0 ? (
          <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
            No activity yet. Run a lookup and it will appear here.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-zinc-100 dark:divide-white/5">
            {recent.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate text-zinc-900 dark:text-zinc-100">
                  <span className="mr-2 rounded-full bg-cyan-400/10 px-2 py-0.5 text-[11px] font-medium text-cyan-700 dark:text-cyan-300">
                    {entry.kind}
                  </span>
                  {entry.title ?? entry.input}
                </span>
                <span className="shrink-0 text-xs text-zinc-400 dark:text-zinc-500">
                  {formatWib(entry.createdAt) ?? '—'}
                </span>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          onClick={() => setPage('history')}
          className="mt-3 text-sm text-cyan-600 hover:underline dark:text-cyan-300"
        >
          Open full history →
        </button>
      </div>
    </ModuleShell>
  )
}
