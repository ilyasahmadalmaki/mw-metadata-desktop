import { AlertTriangle, Check, Copy, Download, ExternalLink, FolderOpen, Image as ImageIcon } from 'lucide-react'
import { useState } from 'react'
import type { ThumbnailSetResult, ThumbnailVariant } from '../../shared/mwApi'
import { EmptyState } from '../components/EmptyState'
import { ModuleShell } from '../components/ModuleShell'
import { UrlInput } from '../components/UrlInput'
import { mw } from '../lib/mw'

function VariantCard({
  variant,
  videoId,
  onDownloaded,
}: {
  variant: ThumbnailVariant
  videoId: string
  onDownloaded: (path: string) => void
}) {
  const [missing, setMissing] = useState(false)
  const [copied, setCopied] = useState(false)
  const [saved, setSaved] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(variant.url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard denied.
    }
  }

  const download = async () => {
    try {
      const filePath = await mw().thumbnailDownload(videoId, variant.key)
      setSaved(true)
      onDownloaded(filePath)
    } catch {
      setMissing(true)
    }
  }

  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-3 dark:border-edge dark:bg-panel">
      {missing ? (
        <div className="flex h-[150px] items-center justify-center rounded-lg bg-zinc-100 text-xs text-zinc-400 dark:bg-panel2">
          Not available for this video
        </div>
      ) : (
        <img
          src={variant.url}
          alt={`${variant.label} thumbnail`}
          loading="lazy"
          onError={() => setMissing(true)}
          className="w-full rounded-lg object-cover"
        />
      )}
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{variant.label}</span>
        {variant.fromApi ? (
          <span className="rounded-full bg-violet-600/10 px-2 py-0.5 text-[11px] font-medium text-violet-700 dark:text-violet-300">
            API
          </span>
        ) : (
          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-500 dark:bg-panel2 dark:text-zinc-400">
            URL pattern
          </span>
        )}
      </div>
      <p className="mt-0.5 truncate font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
        {variant.url}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void download()}
          disabled={missing}
          className="flex h-8 items-center gap-1.5 rounded-lg bg-violet-600 px-2.5 text-xs font-medium text-white transition-colors hover:bg-violet-500 disabled:opacity-50"
        >
          {saved ? <Check className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
          {saved ? 'Saved' : 'Download'}
        </button>
        <button
          type="button"
          onClick={() => void copy()}
          className="flex h-8 items-center gap-1.5 rounded-lg border border-zinc-300 px-2.5 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:border-edge dark:text-zinc-300 dark:hover:bg-white/5"
        >
          <Copy className="h-3.5 w-3.5" />
          {copied ? 'Copied' : 'Copy URL'}
        </button>
        <a
          href={variant.url}
          target="_blank"
          rel="noreferrer"
          className="flex h-8 items-center gap-1.5 rounded-lg border border-zinc-300 px-2.5 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:border-edge dark:text-zinc-300 dark:hover:bg-white/5"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Open
        </a>
        <a
          href={`https://lens.google.com/uploadbyurl?url=${encodeURIComponent(variant.url)}`}
          target="_blank"
          rel="noreferrer"
          className="flex h-8 items-center gap-1.5 text-xs text-violet-600 hover:underline dark:text-violet-400"
        >
          Google Lens
        </a>
      </div>
    </div>
  )
}

export function ThumbnailsPage() {
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<ThumbnailSetResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [lastSaved, setLastSaved] = useState<string | null>(null)
  const [downloadingAll, setDownloadingAll] = useState(false)

  const run = async (value: string) => {
    setLoading(true)
    setError(null)
    setResult(null)
    setLastSaved(null)
    try {
      setResult(await mw().thumbnailVariants(value))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load thumbnails.')
    } finally {
      setLoading(false)
    }
  }

  const downloadAll = async () => {
    if (!result) return
    setDownloadingAll(true)
    try {
      const res = await mw().thumbnailDownloadAll(result.videoId)
      if (res.saved.length > 0) setLastSaved(res.saved[res.saved.length - 1])
      if (res.failed.length > 0) {
        setError(`Could not download: ${res.failed.join(', ')}`)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.')
    } finally {
      setDownloadingAll(false)
    }
  }

  return (
    <ModuleShell
      title="Thumbnail Explorer"
      description="Every thumbnail YouTube serves for a video — the API set plus the URL-pattern frames (0–3, hq1–hq3). Download any of them to your export folder."
    >
      <UrlInput
        placeholder="https://youtu.be/dQw4w9WgXcQ"
        buttonLabel={loading ? 'Loading…' : 'List Thumbnails'}
        onSubmit={(value) => void run(value)}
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
            icon={ImageIcon}
            title="No video loaded"
            body="Paste a video URL or ID to see all of its thumbnails, with download, copy, and Google Lens links for each one."
            phase="Phase 4"
          />
        </div>
      ) : null}

      {loading ? (
        <p className="mt-6 text-sm text-zinc-500 dark:text-zinc-400">Fetching the video…</p>
      ) : null}

      {result ? (
        <div className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
              {result.title ?? result.videoId}
              <span className="ml-2 font-mono text-xs font-normal text-zinc-400">
                {result.videoId} · {result.variants.length} variants
              </span>
            </h2>
            <button
              type="button"
              onClick={() => void downloadAll()}
              disabled={downloadingAll}
              className="flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-3 text-sm font-medium text-white transition-colors hover:bg-violet-500 disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              {downloadingAll ? 'Downloading…' : 'Download all'}
            </button>
          </div>

          {lastSaved ? (
            <p className="mt-2 flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              Last saved: <span className="font-mono">{lastSaved}</span>
              <button
                type="button"
                onClick={() => void mw().revealFile(lastSaved)}
                className="flex items-center gap-1 text-violet-600 hover:underline dark:text-violet-400"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                Show in folder
              </button>
            </p>
          ) : null}

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {result.variants.map((v) => (
              <VariantCard
                key={v.key}
                variant={v}
                videoId={result.videoId}
                onDownloaded={setLastSaved}
              />
            ))}
          </div>
        </div>
      ) : null}
    </ModuleShell>
  )
}
