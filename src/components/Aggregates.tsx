import { ExternalLink } from 'lucide-react'
import type { Aggregates } from '../../shared/mwApi'
import { CopyButton } from './CopyButton'
import { TagChip } from './TagChip'

/** The original's Tags / Geotags / Links / Upload Frequency tables. */
export function AggregatesView({ aggregates }: { aggregates: Aggregates }) {
  const maxMonth = Math.max(0, ...aggregates.uploadFrequency.map((m) => m.count))
  const allTagsText = aggregates.tags.map((t) => t.tag).join(', ')
  const frequencyText = aggregates.uploadFrequency.map((m) => `${m.month}: ${m.count}`).join('\n')
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
            Tags ({aggregates.tags.length})
          </h3>
          <CopyButton text={allTagsText} label="Copy all tags" />
        </div>
        {aggregates.tags.length === 0 ? (
          <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">No tags on these videos.</p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {aggregates.tags.slice(0, 60).map((t) => (
              <TagChip key={t.tag} tag={t.tag} count={t.count} />
            ))}
          </div>
        )}
      </section>

      <section className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
            Upload frequency ({aggregates.uploadFrequency.length} months)
          </h3>
          <CopyButton text={frequencyText} label="Copy" />
        </div>
        {aggregates.uploadFrequency.length === 0 ? (
          <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">No publish dates.</p>
        ) : (
          <div className="mt-3 space-y-1.5">
            {aggregates.uploadFrequency.map((m) => (
              <div key={m.month} className="flex items-center gap-3 text-xs">
                <span className="w-16 shrink-0 font-mono text-zinc-500 dark:text-zinc-400">
                  {m.month}
                </span>
                <div className="h-4 flex-1 overflow-hidden rounded bg-zinc-100 dark:bg-panel2">
                  <div
                    className="h-full rounded bg-violet-500"
                    style={{ width: `${maxMonth > 0 ? (m.count / maxMonth) * 100 : 0}%` }}
                  />
                </div>
                <span className="w-8 text-right font-medium text-zinc-900 dark:text-zinc-100">
                  {m.count}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
          Geotags ({aggregates.geotags.length})
        </h3>
        {aggregates.geotags.length === 0 ? (
          <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
            No videos carry recording locations.
          </p>
        ) : (
          <ul className="mt-2 space-y-1.5 text-sm">
            {aggregates.geotags.map((g) => (
              <li key={g.videoId}>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${g.latitude},${g.longitude}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1.5 text-violet-600 hover:underline dark:text-violet-400"
                >
                  {g.title}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <span className="flex items-center gap-1 font-mono text-xs text-zinc-400">
                  <span>
                    {g.latitude}, {g.longitude}
                  </span>
                  <CopyButton text={`${g.latitude}, ${g.longitude}`} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
          Links in descriptions ({aggregates.links.length})
        </h3>
        {aggregates.links.length === 0 ? (
          <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">No links found.</p>
        ) : (
          <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto text-sm">
            {aggregates.links.slice(0, 100).map((l, i) => (
              <li key={`${l.videoId}-${i}`} className="flex items-start gap-1">
                <a
                  href={l.url}
                  target="_blank"
                  rel="noreferrer"
                  className="min-w-0 flex-1 break-all text-violet-600 hover:underline dark:text-violet-400"
                >
                  {l.url}
                </a>
                <CopyButton text={l.url} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
