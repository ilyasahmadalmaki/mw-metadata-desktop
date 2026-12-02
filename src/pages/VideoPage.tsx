import { AlertTriangle, ExternalLink, Info, Video } from 'lucide-react'
import { useEffect, useState } from 'react'
import { formatWib } from '../../shared/format'
import type { SingleResult, VideoSummary } from '../../shared/mwApi'
import { CopyButton } from '../components/CopyButton'
import { EmptyState } from '../components/EmptyState'
import { ExportBar } from '../components/ExportBar'
import { Field, StatCard, formatCount } from '../components/Fields'
import { LocalizationsView } from '../components/Localizations'
import { ModuleShell } from '../components/ModuleShell'
import { MuseSendButton } from '../components/MuseSendButton'
import { PartStatusList } from '../components/PartStatusList'
import { RawJson } from '../components/RawJson'
import { TagChip } from '../components/TagChip'
import { UrlInput } from '../components/UrlInput'
import { mw } from '../lib/mw'
import { useAppStore } from '../lib/store'

type Tab = 'overview' | 'metadata' | 'thumbnails' | 'raw'
const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'metadata', label: 'Metadata' },
  { id: 'thumbnails', label: 'Thumbnails' },
  { id: 'raw', label: 'Raw JSON' },
]

function formatPublished(iso: string | null): string {
  return formatWib(iso) ?? '—'
}

export function VideoPage() {
  const [tab, setTab] = useState<Tab>('overview')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<SingleResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [initialInput, setInitialInput] = useState('')
  const lookupPrefill = useAppStore((s) => s.lookupPrefill)
  const setLookupPrefill = useAppStore((s) => s.setLookupPrefill)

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

  const summary = (result?.kind === 'video' ? result.summary : null) as VideoSummary | null
  const thumb = summary?.thumbnails.maxres ?? summary?.thumbnails.high ?? summary?.thumbnails.medium

  // Reopen from History: prefill the input and run the lookup when a
  // prefill arrives. This must depend on lookupPrefill (not run once on
  // mount): with Phase 15 keep-alive the page stays mounted, so a prefill
  // set while it is hidden would otherwise never fire.
  useEffect(() => {
    const prefill = lookupPrefill
    if (prefill?.target === 'video') {
      setLookupPrefill(null)
      setInitialInput(prefill.input)
      void runLookup(prefill.input)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookupPrefill])

  return (
    <ModuleShell
      title="Video Scraper"
      description="Paste a YouTube URL or video ID to inspect its metadata."
    >
      <UrlInput
        placeholder="https://youtu.be/dQw4w9WgXcQ"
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
            icon={Video}
            title="No video loaded"
            body="Title, channel, statistics, tags, thumbnails and raw JSON will appear here. Unavailable fields are shown as missing — never as zero."
            phase="Phase 3"
          />
        </div>
      ) : null}

      {loading ? (
        <p className="mt-6 text-sm text-zinc-500 dark:text-zinc-400">
          Fetching from the proxy — video, statistics, and all 10 parts…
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
                  <a
                    href={`https://youtu.be/${summary.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0"
                  >
                    <img
                      src={thumb}
                      alt={summary.title ?? ''}
                      className="w-full rounded-xl object-cover md:w-[420px]"
                    />
                  </a>
                ) : null}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-1">
                    <a
                      href={`https://youtu.be/${summary.id}`}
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
                    Published by{' '}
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
                  <p className="mt-1 flex items-center gap-1 text-sm text-zinc-500 dark:text-zinc-400">
                    <span>Published on {formatPublished(summary.publishedAt)}</span>
                    <CopyButton text={formatPublished(summary.publishedAt)} />
                  </p>
                  <p className="mt-1 flex items-center gap-1 font-mono text-xs text-zinc-400 dark:text-zinc-500">
                    <span>Video id: {summary.id}</span>
                    <CopyButton text={summary.id} />
                  </p>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatCard label="Views" value={summary.viewsDisabled ? 'Disabled' : formatCount(summary.viewCount)} sub={summary.viewsDisabled ? 'View counts disabled' : undefined} copyText={summary.viewsDisabled ? null : summary.viewCount} />
                <StatCard label="Likes" value={summary.likesDisabled ? 'Disabled' : formatCount(summary.likeCount)} sub={summary.likesDisabled ? 'Likes disabled' : undefined} copyText={summary.likesDisabled ? null : summary.likeCount} />
                <StatCard label="Comments" value={summary.commentsDisabled ? 'Disabled' : formatCount(summary.commentCount)} sub={summary.commentsDisabled ? 'Comments disabled' : undefined} copyText={summary.commentsDisabled ? null : summary.commentCount} />
                <StatCard label="Duration" value={summary.durationText ?? '—'} sub={summary.durationIso ?? undefined} copyText={summary.durationIso} />
              </div>

              <div className="mt-5 rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
                <Field label="Category" value={summary.categoryName ? `${summary.categoryName} (id ${summary.categoryId})` : null} />
                <Field label="Default language" value={summary.defaultLanguageName ? `${summary.defaultLanguage} — ${summary.defaultLanguageName}` : null} />
                <Field label="Audio language" value={summary.defaultAudioLanguageName ? `${summary.defaultAudioLanguage} — ${summary.defaultAudioLanguageName}` : null} />
                <Field label="Privacy" value={summary.privacyStatus} />
                <Field label="Live content" value={summary.liveBroadcastContent} />
                <div className="pt-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-medium uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
                      Tags ({summary.tags.length})
                    </span>
                    <CopyButton text={summary.tags.join(', ')} label="Copy all tags" />
                  </div>
                  {summary.tags.length === 0 ? (
                    <p className="mt-1 text-sm italic text-zinc-400">There were no tags.</p>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {summary.tags.map((tag) => (
                        <TagChip key={tag} tag={tag} />
                      ))}
                    </div>
                  )}
                </div>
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

              <p className="mt-4 flex items-start gap-2 text-xs text-zinc-400 dark:text-zinc-500">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                YouTube no longer provides dislike counts (since 2021-12-13), so no like ratio
                is shown — the original noted the same and linked returnyoutubedislike.com.
              </p>
            </div>
          ) : null}

          {tab === 'metadata' ? (
            <div className="mt-5">
              <PartStatusList parts={result.partStatus} />
              <p className="mt-3 text-xs text-zinc-400 dark:text-zinc-500">
                10 parts requested, exactly like the original Normal page. A missing part means
                YouTube did not return it for this video — not that the value is zero.
              </p>
            </div>
          ) : null}

          {tab === 'thumbnails' ? (
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {(
                [
                  ['maxres', summary.thumbnails.maxres],
                  ['high', summary.thumbnails.high],
                  ['standard', summary.thumbnails.standard],
                  ['medium', summary.thumbnails.medium],
                  ['default', summary.thumbnails.default],
                ] as const
              ).map(([label, url]) =>
                url ? (
                  <div
                    key={label}
                    className="rounded-xl border border-zinc-200 bg-white p-3 dark:border-edge dark:bg-panel"
                  >
                    <img src={url} alt={`${label} thumbnail`} className="w-full rounded-lg" />
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-zinc-500 dark:text-zinc-400">
                        {label}
                      </span>
                      <span className="flex items-center gap-1 text-xs">
                        <CopyButton text={url} />
                        <a
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="px-1.5 py-1 text-violet-600 hover:underline dark:text-violet-400"
                        >
                          Open
                        </a>
                        <a
                          href={`https://lens.google.com/uploadbyurl?url=${encodeURIComponent(url)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="px-1.5 py-1 text-violet-600 hover:underline dark:text-violet-400"
                        >
                          Google Lens
                        </a>
                      </span>
                    </div>
                  </div>
                ) : null,
              )}
            </div>
          ) : null}

          {tab === 'raw' ? (
            <div className="mt-5">
              <RawJson data={result.raw} />
            </div>
          ) : null}

          {result.item ? (
            <div className="flex flex-wrap items-start gap-x-3">
              <ExportBar
                payload={{
                  label: `video-${summary.id}`,
                  videos: [result.item],
                  channels: [],
                  playlists: [],
                  unavailable: [],
                  raw: { name: 'video.json', data: result.raw },
                }}
              />
              <MuseSendButton summary={summary} source="video-page" />
            </div>
          ) : null}
        </div>
      ) : null}
    </ModuleShell>
  )
}
