import { Camera, Trash2 } from 'lucide-react'
import type { DnaEvent, DnaSnapshot } from '../../shared/mwApi'
import { formatWib } from '../../shared/format'
import { formatCount } from './Fields'

/**
 * Vertical snapshot timeline for one channel: newest first, with a
 * checkbox for the compare picker, completeness + DNA version badges,
 * and the detected shift events attached to each snapshot.
 */
export function SnapshotTimeline({
  snapshots,
  selected,
  onToggleSelect,
  onDelete,
  events,
  deletingId,
  confirmDeleteId,
}: {
  snapshots: DnaSnapshot[]
  selected: number[]
  onToggleSelect: (id: number) => void
  onDelete: (id: number) => void
  events: DnaEvent[]
  deletingId: number | null
  /** Two-click delete: the first click arms, the second deletes. */
  confirmDeleteId: number | null
}) {
  if (snapshots.length === 0) {
    return (
      <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
        No snapshots yet — take the first snapshot to start tracking this channel.
      </p>
    )
  }
  return (
    <ol className="mt-3 space-y-3">
      {snapshots.map((s) => {
        const snapEvents = events.filter((e) => e.snapshotId === s.id)
        const checked = selected.includes(s.id)
        return (
          <li
            key={s.id}
            className="flex gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-edge dark:bg-panel"
          >
            <input
              type="checkbox"
              aria-label={`Select snapshot from ${formatWib(s.takenAt) ?? s.takenAt}`}
              checked={checked}
              onChange={() => onToggleSelect(s.id)}
              className="mt-1 h-4 w-4 shrink-0 accent-violet-600"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  {formatWib(s.takenAt) ?? s.takenAt}
                </span>
                <span className="rounded-full border border-zinc-200 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-zinc-500 dark:border-white/10 dark:text-zinc-400">
                  {s.dnaVersion}
                </span>
                {s.completeness.capped ? (
                  <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-amber-700 dark:text-amber-300">
                    Capped at {s.completeness.capValue}
                  </span>
                ) : (
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                    Full playlist
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                {s.videosAnalyzed} video(s) analyzed
                {s.completeness.playlistTotalResults !== null
                  ? ` of ${s.completeness.playlistTotalResults.toLocaleString('en-US')} in the uploads playlist`
                  : ''}
                {' · '}
                {formatCount(s.subscriberCount)} subscribers
                {s.videosUnavailable > 0 ? ` · ${s.videosUnavailable} unavailable` : ''}
              </p>
              {snapEvents.length > 0 ? (
                <ul className="mt-2 space-y-1">
                  {snapEvents.slice(0, 3).map((e) => (
                    <li
                      key={e.id ?? `${e.eventType}-${e.snapshotId}`}
                      className="flex items-start gap-1.5 text-xs text-zinc-600 dark:text-zinc-300"
                    >
                      <Camera className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-500" />
                      <span>{String((e.detail as { title?: unknown }).title ?? e.eventType)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onDelete(s.id)}
              disabled={deletingId === s.id}
              aria-label={
                confirmDeleteId === s.id
                  ? `Click again to delete the snapshot from ${formatWib(s.takenAt) ?? s.takenAt}`
                  : `Delete snapshot from ${formatWib(s.takenAt) ?? s.takenAt}`
              }
              title={
                confirmDeleteId === s.id
                  ? 'Click again to confirm — this also deletes its reports'
                  : 'Delete this snapshot (and its reports)'
              }
              className={`shrink-0 rounded px-2 py-1.5 text-xs font-medium transition-colors ${
                confirmDeleteId === s.id
                  ? 'bg-red-600 text-white'
                  : 'text-zinc-400 hover:bg-zinc-100 hover:text-red-600 dark:hover:bg-white/5 dark:hover:text-red-400'
              }`}
            >
              {confirmDeleteId === s.id ? (
                'Sure?'
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
            </button>
          </li>
        )
      })}
    </ol>
  )
}
