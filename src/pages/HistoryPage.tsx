import { AlertTriangle, History, Search, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { formatWib } from '../../shared/format'
import type { HistoryEntry } from '../../shared/mwApi'
import { CopyButton } from '../components/CopyButton'
import { EmptyState } from '../components/EmptyState'
import { ModuleShell } from '../components/ModuleShell'
import { mw } from '../lib/mw'
import { useAppStore } from '../lib/store'

const KIND_LABEL: Record<HistoryEntry['kind'], string> = {
  video: 'Video',
  channel: 'Channel',
  playlist: 'Playlist',
  bulk: 'Bulk job',
  search: 'Search',
}

const KIND_TARGET = {
  video: 'video' as const,
  channel: 'channel' as const,
  playlist: 'playlist' as const,
  bulk: 'bulk' as const,
  search: 'search' as const,
}

export function HistoryPage() {
  const [query, setQuery] = useState('')
  const [entries, setEntries] = useState<HistoryEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const setPage = useAppStore((s) => s.setPage)
  const setLookupPrefill = useAppStore((s) => s.setLookupPrefill)
  const setBulkPrefill = useAppStore((s) => s.setBulkPrefill)

  const load = async (q: string) => {
    try {
      setEntries(await mw().historyList(q, 200))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load history.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load('')
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => void load(query), 300)
    return () => window.clearTimeout(timer)
  }, [query])

  const reopen = (entry: HistoryEntry) => {
    if (entry.kind === 'bulk') {
      // Bulk rows store their first inputs in `input` (joined with " | ").
      setBulkPrefill(entry.input.split(' | ').join('\n'))
      setPage('bulk')
      return
    }
    if (entry.kind === 'search') {
      setPage('search')
      return
    }
    setLookupPrefill({ target: KIND_TARGET[entry.kind], input: entry.input })
    setPage(KIND_TARGET[entry.kind])
  }

  const remove = async (id: number) => {
    await mw().historyDelete(id)
    setEntries((prev) => prev.filter((e) => e.id !== id))
  }

  const clearAll = async () => {
    if (!confirmClear) {
      setConfirmClear(true)
      window.setTimeout(() => setConfirmClear(false), 3000)
      return
    }
    await mw().historyClear()
    setEntries([])
    setConfirmClear(false)
  }

  return (
    <ModuleShell
      title="History"
      description="Past lookups, stored locally in SQLite on this machine. Nothing leaves it."
    >
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search past lookups…"
            spellCheck={false}
            className="h-10 w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-3 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 dark:border-edge dark:bg-panel2 dark:text-zinc-100"
          />
        </div>
        <button
          type="button"
          onClick={() => void clearAll()}
          disabled={entries.length === 0}
          className="flex h-10 items-center gap-2 rounded-lg border border-red-500/30 px-3 text-sm font-medium text-red-600 transition-colors hover:bg-red-500/10 disabled:opacity-50 dark:text-red-400"
        >
          <Trash2 className="h-4 w-4" />
          {confirmClear ? 'Click again to confirm' : 'Clear all'}
        </button>
      </div>

      {error ? (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-700 dark:text-red-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {loading ? (
        <p className="mt-6 text-sm text-zinc-500 dark:text-zinc-400">Loading history…</p>
      ) : entries.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={History}
            title="No history yet"
            body={
              query
                ? 'Nothing matches that search.'
                : 'Lookups you run will appear here — searchable, reopenable, and deletable one by one or all at once.'
            }
            phase="Phase 4"
          />
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-zinc-100 rounded-xl border border-zinc-200 bg-white dark:divide-white/5 dark:border-edge dark:bg-panel">
          {entries.map((entry) => (
            <li key={entry.id} className="flex items-center gap-3 px-4 py-3">
              <span className="w-20 shrink-0 rounded-full bg-violet-600/10 px-2 py-0.5 text-center text-[11px] font-medium text-violet-700 dark:text-violet-300">
                {KIND_LABEL[entry.kind]}
              </span>
              <button
                type="button"
                onClick={() => reopen(entry)}
                className="min-w-0 flex-1 text-left"
              >
                <span className="block truncate text-sm font-medium text-zinc-900 hover:text-violet-600 dark:text-zinc-100 dark:hover:text-violet-400">
                  {entry.title ?? entry.input}
                </span>
                <span className="block truncate font-mono text-xs text-zinc-400 dark:text-zinc-500">
                  {entry.input}
                </span>
              </button>
              <span className="hidden shrink-0 text-xs text-zinc-400 sm:block dark:text-zinc-500">
                {formatWib(entry.createdAt) ?? '—'}
              </span>
              <CopyButton text={entry.input} />
              <button
                type="button"
                onClick={() => void remove(entry.id)}
                aria-label="Delete this entry"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-red-500/10 hover:text-red-500"
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </ModuleShell>
  )
}
