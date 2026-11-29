import { AlertTriangle, Archive, ExternalLink, Film } from 'lucide-react'
import { useState } from 'react'
import type { WaybackCapture } from '../../shared/mwApi'
import { CopyButton } from '../components/CopyButton'
import { EmptyState } from '../components/EmptyState'
import { ModuleShell } from '../components/ModuleShell'
import { UrlInput } from '../components/UrlInput'
import { mw } from '../lib/mw'

function formatCaptureTime(timestamp: string): string {
  if (!/^\d{14}$/.test(timestamp)) return timestamp
  return `${timestamp.slice(0, 4)}-${timestamp.slice(4, 6)}-${timestamp.slice(6, 8)} ${timestamp.slice(8, 10)}:${timestamp.slice(10, 12)}:${timestamp.slice(12, 14)} UTC`
}

function CaptureList({ title, captures }: { title: string; captures: WaybackCapture[] }) {
  if (captures.length === 0) {
    return (
      <section className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">{title}</h3>
        <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
          No archived captures found for this one.
        </p>
      </section>
    )
  }
  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
      <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
        {title} ({captures.length})
      </h3>
      <ul className="mt-3 max-h-72 space-y-1.5 overflow-y-auto text-sm">
        {captures.map((c) => (
          <li key={`${c.timestamp}-${c.digest}`} className="flex items-center justify-between gap-3">
            <span className="font-mono text-xs text-zinc-600 dark:text-zinc-300">
              {formatCaptureTime(c.timestamp)}
            </span>
            <span className="truncate font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
              {c.original}
            </span>
            <span className="flex shrink-0 items-center gap-1">
              <CopyButton text={`https://web.archive.org/web/${c.timestamp}/${c.original}`} />
              <a
                href={`https://web.archive.org/web/${c.timestamp}/${c.original}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 px-1 py-1 text-xs text-violet-600 hover:underline dark:text-violet-400"
              >
                View
                <ExternalLink className="h-3 w-3" />
              </a>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function ArchivePage() {
  const [loading, setLoading] = useState(false)
  const [captures, setCaptures] = useState<WaybackCapture[] | null>(null)
  const [videoId, setVideoId] = useState('')
  const [error, setError] = useState<string | null>(null)

  const run = async (value: string) => {
    setLoading(true)
    setError(null)
    setCaptures(null)
    try {
      const res = await mw().waybackForVideo(value)
      setCaptures(res)
      // Keep the id for the Filmot link: derive it from the input.
      const match = /([\w-]{11})/.exec(value)
      setVideoId(match ? match[1] : value)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Archive lookup failed.')
    } finally {
      setLoading(false)
    }
  }

  const pageCaptures = (captures ?? []).filter((c) => c.kind === 'page')
  const thumbCaptures = (captures ?? []).filter((c) => c.kind === 'thumbnail')

  return (
    <ModuleShell
      title="Archive Explorer"
      description="Wayback Machine captures of a video's watch page and thumbnails. Filmot is not built in — see why below."
    >
      <UrlInput
        placeholder="https://youtu.be/dQw4w9WgXcQ"
        buttonLabel={loading ? 'Searching…' : 'Search Archive'}
        onSubmit={(value) => void run(value)}
      />

      {error ? (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-700 dark:text-red-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {!captures && !loading ? (
        <div className="mt-6">
          <EmptyState
            icon={Archive}
            title="No video checked yet"
            body="Paste a video URL or ID to list every Wayback Machine capture of its watch page and thumbnails."
            phase="Phase 4"
          />
        </div>
      ) : null}

      {loading ? (
        <p className="mt-6 text-sm text-zinc-500 dark:text-zinc-400">
          Querying the Wayback CDX index…
        </p>
      ) : null}

      {captures ? (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <CaptureList title="Watch page captures" captures={pageCaptures} />
          <CaptureList title="Thumbnail captures" captures={thumbCaptures} />
        </div>
      ) : null}

      <section className="mt-6 rounded-xl border border-amber-500/30 bg-amber-500/5 p-5">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-amber-700 dark:text-amber-300">
          <Film className="h-4 w-4" />
          Filmot — not available inside this app
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
          The original site calls Filmot with the author&apos;s key, and Filmot only
          answers requests from the author&apos;s own site. Shipping that key in a
          desktop app would leak it, so this build does not call Filmot at all.
          You can still check the video on Filmot&apos;s own site:
        </p>
        {videoId ? (
          <a
            href={`https://filmot.com/video/${videoId}`}
            target="_blank"
            rel="noreferrer"
            className="mt-2 inline-flex items-center gap-1.5 text-sm text-violet-600 hover:underline dark:text-violet-400"
          >
            Open this video on filmot.com
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        ) : (
          <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
            Search a video above and the Filmot link for it will appear here.
          </p>
        )}
      </section>
    </ModuleShell>
  )
}
