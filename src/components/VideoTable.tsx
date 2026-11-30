import { ExternalLink, FileSearch } from 'lucide-react'
import { formatWib } from '../../shared/format'
import type { VideoSummary } from '../../shared/mwApi'
import { CopyButton } from './CopyButton'
import { formatCount } from './Fields'
import { MuseSendButton } from './MuseSendButton'

function formatDate(iso: string | null): string {
  return formatWib(iso) ?? '—'
}

/**
 * Results table shared by Bulk and Search (mirrors the original's Videos table).
 * When onGetMetadata is given (Search Explorer), each row gets a button that
 * jumps to the Video module with that video prefilled. When museSend is also
 * given, each row additionally gets a "Kirim ke Muse" button (Phase 14).
 */
export function VideoTable({
  videos,
  onGetMetadata,
  museSend = false,
}: {
  videos: VideoSummary[]
  onGetMetadata?: (video: VideoSummary) => void
  museSend?: boolean
}) {
  if (videos.length === 0) {
    return <p className="text-sm text-zinc-500 dark:text-zinc-400">No videos returned.</p>
  }
  return (
    <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white dark:border-edge dark:bg-panel">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead>
          <tr className="border-b border-zinc-200 text-xs uppercase tracking-wide text-zinc-400 dark:border-edge dark:text-zinc-500">
            <th className="px-3 py-2.5 font-medium">Video</th>
            <th className="px-3 py-2.5 font-medium">Published</th>
            <th className="px-3 py-2.5 font-medium">Duration</th>
            <th className="px-3 py-2.5 text-right font-medium">Views</th>
            <th className="px-3 py-2.5 text-right font-medium">Likes</th>
            <th className="px-3 py-2.5 text-right font-medium">Comments</th>
            {onGetMetadata ? <th className="px-3 py-2.5 font-medium">Metadata</th> : null}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-white/5">
          {videos.map((v) => (
            <tr key={v.id} className="align-top">
              <td className="px-3 py-2.5">
                <div className="flex gap-3">
                  {v.thumbnails.medium || v.thumbnails.default ? (
                    <img
                      src={v.thumbnails.medium ?? v.thumbnails.default}
                      alt=""
                      loading="lazy"
                      className="h-[68px] w-[120px] shrink-0 rounded-md object-cover"
                    />
                  ) : (
                    <div className="flex h-[68px] w-[120px] shrink-0 items-center justify-center rounded-md bg-zinc-100 text-xs text-zinc-400 dark:bg-panel2">
                      No thumb
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-start gap-1">
                      <a
                        href={`https://youtu.be/${v.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="flex min-w-0 items-start gap-1 font-medium text-zinc-900 hover:text-violet-600 dark:text-zinc-100 dark:hover:text-violet-400"
                      >
                        <span className="line-clamp-2">{v.title ?? v.id}</span>
                        <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-400" />
                      </a>
                      <CopyButton text={v.title ?? v.id} />
                    </div>
                    <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">
                      {v.channelTitle ?? 'Unknown channel'}
                    </p>
                    <p className="flex items-center gap-1 font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
                      <span>{v.id}</span>
                      <CopyButton text={v.id} />
                    </p>
                  </div>
                </div>
              </td>
              <td className="whitespace-nowrap px-3 py-2.5 text-zinc-600 dark:text-zinc-300">
                {formatDate(v.publishedAt)}
              </td>
              <td className="whitespace-nowrap px-3 py-2.5 text-zinc-600 dark:text-zinc-300">
                {v.durationText ?? '—'}
              </td>
              <td className="whitespace-nowrap px-3 py-2.5 text-right text-zinc-900 dark:text-zinc-100">
                {v.viewsDisabled ? (
                  <span className="italic text-zinc-400">disabled</span>
                ) : (
                  formatCount(v.viewCount)
                )}
              </td>
              <td className="whitespace-nowrap px-3 py-2.5 text-right text-zinc-900 dark:text-zinc-100">
                {v.likesDisabled ? (
                  <span className="italic text-zinc-400">disabled</span>
                ) : (
                  formatCount(v.likeCount)
                )}
              </td>
              <td className="whitespace-nowrap px-3 py-2.5 text-right text-zinc-900 dark:text-zinc-100">
                {v.commentsDisabled ? (
                  <span className="italic text-zinc-400">disabled</span>
                ) : (
                  formatCount(v.commentCount)
                )}
              </td>
              {onGetMetadata ? (
                <td className="whitespace-nowrap px-3 py-2.5">
                  <div className="flex flex-col items-start gap-1.5">
                    <button
                      type="button"
                      onClick={() => onGetMetadata(v)}
                      title={`Get metadata for ${v.title ?? v.id}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-violet-500/30 bg-violet-500/10 px-2.5 py-1.5 text-xs font-medium text-violet-700 transition-colors hover:bg-violet-500/20 dark:text-violet-300"
                    >
                      <FileSearch className="h-3.5 w-3.5" />
                      Get metadata
                    </button>
                    {museSend ? (
                      <MuseSendButton summary={v} source="search-page" compact />
                    ) : null}
                  </div>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
