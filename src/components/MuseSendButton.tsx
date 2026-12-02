import { Check, Loader2, Send, Settings2, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import type {
  AppSettings,
  MuseSendResult,
  MuseSendSource,
  VideoSummary,
} from '../../shared/mwApi'
import { mw } from '../lib/mw'
import { useAppStore } from '../lib/store'

/** True when all four "Kirim ke Muse" settings are filled in. */
export function isMuseConfigured(settings: AppSettings | null | undefined): boolean {
  return Boolean(
    settings?.museTelegramBotToken?.trim() &&
      settings?.museTelegramChatId?.trim() &&
      settings?.museBellWorkerUrl?.trim() &&
      settings?.museBellKey?.trim(),
  )
}

const MISSING_HINT = 'Lengkapi pengaturan Telegram & Worker di Settings'

/**
 * "Kirim ke Muse" (Phase 14) — one shared button for the Video page and
 * the Search page's result rows. Sends the given video's metadata to Muse:
 * Worker bell first, Telegram document second. Shows an inline status:
 * green on full success, amber on partial (bell rang, Telegram failed),
 * red on error. The token/key never leave the main process.
 */
export function MuseSendButton({
  summary,
  source,
  compact = false,
}: {
  summary: VideoSummary
  source: MuseSendSource
  compact?: boolean
}) {
  const settings = useAppStore((s) => s.settings)
  const setPage = useAppStore((s) => s.setPage)
  const setMuseJobs = useAppStore((s) => s.setMuseJobs)
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<MuseSendResult | null>(null)

  const configured = isMuseConfigured(settings)

  const send = async () => {
    setSending(true)
    setResult(null)
    try {
      const res = await mw().museSend(summary, source)
      setResult(res)
      // Phase 15: refresh the local sent-jobs list so the Hasil Muse tab
      // shows the new job right away (its poller takes it from there).
      if (res.jobId) {
        void mw()
          .museListJobs()
          .then((jobs) => setMuseJobs(jobs))
          .catch(() => undefined)
      }
    } catch (err) {
      setResult({
        ok: false,
        jobId: '',
        worker: 'failed',
        telegram: 'skipped',
        error: err instanceof Error ? err.message : 'Send failed.',
      })
    } finally {
      setSending(false)
    }
  }

  const status = result
    ? result.ok
      ? {
          tone: 'text-emerald-600 dark:text-emerald-400',
          icon: <Check className="h-3.5 w-3.5 shrink-0" />,
          text: `Sent to Muse — job ${result.jobId}`,
        }
      : result.worker === 'sent'
        ? {
            tone: 'text-amber-600 dark:text-amber-400',
            icon: <TriangleAlert className="h-3.5 w-3.5 shrink-0" />,
            text: `Bell rang, Telegram failed — Muse still gets it via the bell. ${result.error ?? ''}`,
          }
        : {
            tone: 'text-red-600 dark:text-red-400',
            icon: <TriangleAlert className="h-3.5 w-3.5 shrink-0" />,
            text: result.error ?? 'Send failed.',
          }
    : null

  return (
    <div className={compact ? '' : 'mt-4'}>
      <button
        type="button"
        onClick={() => void send()}
        disabled={!configured || sending}
        title={configured ? 'Send this video to Muse' : MISSING_HINT}
        className={
          compact
            ? 'inline-flex items-center gap-1 rounded-lg border border-violet-500/30 bg-violet-500/10 px-2.5 py-1.5 text-xs font-medium text-violet-700 transition-colors hover:bg-violet-500/20 disabled:cursor-not-allowed disabled:opacity-50 dark:text-violet-300'
            : 'flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-3 text-sm font-medium text-white transition-colors hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50'
        }
      >
        {sending ? (
          <Loader2 className={compact ? 'h-3.5 w-3.5 animate-spin' : 'h-4 w-4 animate-spin'} />
        ) : (
          <Send className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
        )}
        {sending ? 'Sending…' : 'Kirim ke Muse'}
      </button>
      {!configured ? (
        <p className="mt-1.5 flex items-center gap-1 text-xs text-zinc-500 dark:text-zinc-400">
          <span>{MISSING_HINT}</span>
          <button
            type="button"
            onClick={() => setPage('settings')}
            className="inline-flex items-center gap-0.5 font-medium text-violet-600 hover:underline dark:text-violet-400"
          >
            <Settings2 className="h-3 w-3" />
            Settings
          </button>
        </p>
      ) : null}
      {status ? (
        <p
          className={`mt-1.5 flex items-start gap-1 text-xs ${status.tone} ${compact ? 'whitespace-normal' : ''}`}
        >
          <span className="mt-0.5">{status.icon}</span>
          <span>{status.text}</span>
        </p>
      ) : null}
    </div>
  )
}
