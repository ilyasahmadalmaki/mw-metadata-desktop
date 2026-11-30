/**
 * "Kirim ke Muse" (Phase 14) — build the job JSON from a VideoSummary and
 * send it to Muse: Worker bell first, Telegram bot second.
 *
 * Pure module: no Electron imports, no settings access — the caller (ipc.ts)
 * supplies the summary, the app version, and the four settings. `fetchFn`
 * is injectable so unit tests can mock the network without touching the
 * real Worker or Telegram.
 *
 * Order matters and is contractual:
 *   1. POST <workerUrl>/ring with the job JSON + `x-bell-key` header.
 *      If this fails, ABORT — nothing goes to Telegram.
 *   2. POST https://api.telegram.org/bot<TOKEN>/sendDocument with the job
 *      as a multipart `metadata-<videoId>.json` file + caption.
 *      If this fails after the bell rang, the result is a PARTIAL success:
 *      the job still reaches Muse through the bell.
 *
 * Secrets: the bot token only ever appears inside the Telegram request URL
 * (as the Bot API requires) and the bell key only as a request header.
 * Neither is ever written to a log, an export, or an error message — any
 * error text coming back from the Telegram step is scrubbed of the token
 * before it is returned.
 */
import { durationSeconds } from './dna.js'
import type { VideoSummary } from './types.js'
import type {
  MuseJob,
  MuseJobThumbnail,
  MuseSendResult,
  MuseSendSource,
} from '../../shared/mwApi.js'

export type { MuseJob, MuseSendResult, MuseSendSource }

/** Fixed YouTube sizes per thumbnail variant — the engine returns URLs only. */
const THUMBNAIL_SIZES: Record<string, { width: number; height: number }> = {
  default: { width: 120, height: 90 },
  medium: { width: 320, height: 180 },
  high: { width: 480, height: 360 },
  standard: { width: 640, height: 480 },
  maxres: { width: 1280, height: 720 },
}

/** Highest-resolution variant first, matching bestThumbnail's order. */
const THUMBNAIL_ORDER = ['maxres', 'standard', 'high', 'medium', 'default'] as const

/** Telegram captions are capped at 1024 characters by the Bot API. */
export const TELEGRAM_CAPTION_MAX = 1024

const WORKER_TIMEOUT_MS = 15000
const TELEGRAM_TIMEOUT_MS = 30000

export interface MuseSendSettings {
  botToken: string
  chatId: string
  workerUrl: string
  bellKey: string
}

/**
 * Build the exact job JSON for a video. Any field the engine did not return
 * (null / empty string / empty array) is omitted entirely — never null-filled.
 * `now` is injectable so tests can pin the jobId timestamp.
 */
export function buildMuseJob(
  summary: VideoSummary,
  options: { appVersion: string; source: MuseSendSource; now?: Date },
): MuseJob {
  const now = options.now ?? new Date()
  const stamp = now
    .toISOString()
    .replace(/[-:T.Z]/g, '')
    .slice(0, 14) // yyyymmddHHMMSS (UTC)
  const durationSecs = durationSeconds(summary.durationIso)

  const thumbnails: MuseJobThumbnail[] = []
  for (const key of THUMBNAIL_ORDER) {
    const url = summary.thumbnails[key]
    if (!url) continue
    const size = THUMBNAIL_SIZES[key]
    thumbnails.push({ url, width: size.width, height: size.height })
  }

  return {
    jobId: `muse-${summary.id}-${stamp}`,
    app: 'bringas-metadata',
    appVersion: options.appVersion,
    createdAt: now.toISOString(),
    source: options.source,
    video: {
      videoId: summary.id,
      url: `https://youtu.be/${summary.id}`,
      ...(summary.title ? { title: summary.title } : {}),
      ...(summary.description ? { description: summary.description } : {}),
      ...(summary.tags.length > 0 ? { tags: [...summary.tags] } : {}),
      ...(summary.categoryId ? { categoryId: summary.categoryId } : {}),
      ...(summary.categoryName ? { category: summary.categoryName } : {}),
      ...(summary.defaultLanguage
        ? { defaultLanguage: summary.defaultLanguage }
        : {}),
      ...(summary.defaultAudioLanguage
        ? { defaultAudioLanguage: summary.defaultAudioLanguage }
        : {}),
      ...(summary.publishedAt ? { publishedAt: summary.publishedAt } : {}),
      ...(summary.durationIso ? { duration: summary.durationIso } : {}),
      ...(durationSecs !== null ? { durationSeconds: durationSecs } : {}),
      ...(summary.viewCount ? { viewCount: summary.viewCount } : {}),
      ...(summary.likeCount ? { likeCount: summary.likeCount } : {}),
      ...(summary.commentCount ? { commentCount: summary.commentCount } : {}),
      ...(thumbnails.length > 0 ? { thumbnails } : {}),
      ...(summary.channelId ? { channelId: summary.channelId } : {}),
      ...(summary.channelTitle ? { channelTitle: summary.channelTitle } : {}),
      ...(summary.localizations.length > 0
        ? { localizations: summary.localizations }
        : {}),
    },
  }
}

/** Caption for the Telegram document: title + URL + jobId, capped at 1024 chars. */
export function buildTelegramCaption(job: MuseJob): string {
  const caption = `${job.video.title ?? job.video.videoId}\n${job.video.url}\njobId: ${job.jobId}`
  return caption.slice(0, TELEGRAM_CAPTION_MAX)
}

function scrubToken(text: string, token: string): string {
  return token ? text.split(token).join('[token]') : text
}

async function ringBell(
  job: MuseJob,
  settings: MuseSendSettings,
  fetchFn: typeof fetch,
): Promise<boolean> {
  const url = `${settings.workerUrl.replace(/\/+$/, '')}/ring`
  const res = await fetchFn(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-bell-key': settings.bellKey,
    },
    body: JSON.stringify(job),
    signal: AbortSignal.timeout(WORKER_TIMEOUT_MS),
  })
  if (!res.ok) return false
  const body = (await res.json().catch(() => null)) as {
    ok?: boolean
    jobId?: string
  } | null
  return body?.ok === true && body?.jobId === job.jobId
}

async function sendTelegram(
  job: MuseJob,
  settings: MuseSendSettings,
  fetchFn: typeof fetch,
): Promise<{ sent: boolean; detail: string }> {
  const jsonText = JSON.stringify(job, null, 2)
  const form = new FormData()
  form.append('chat_id', settings.chatId)
  form.append(
    'document',
    new Blob([jsonText], { type: 'application/json' }),
    `metadata-${job.video.videoId}.json`,
  )
  form.append('caption', buildTelegramCaption(job))
  try {
    const res = await fetchFn(
      `https://api.telegram.org/bot${settings.botToken}/sendDocument`,
      {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
      },
    )
    if (!res.ok) {
      return { sent: false, detail: `Telegram answered HTTP ${res.status}` }
    }
    const body = (await res.json().catch(() => null)) as {
      ok?: boolean
      description?: string
    } | null
    if (body?.ok !== true) {
      return {
        sent: false,
        detail: body?.description
          ? `Telegram refused: ${body.description}`
          : 'Telegram refused the document',
      }
    }
    return { sent: true, detail: '' }
  } catch (err) {
    const reason = err instanceof Error ? err.name : 'unknown error'
    return {
      sent: false,
      detail:
        reason === 'TimeoutError' || reason === 'AbortError'
          ? 'Telegram send timed out'
          : `Telegram send failed (${reason})`,
    }
  }
}

/**
 * Send one job: Worker bell first, Telegram second. Aborts before Telegram
 * when the bell fails; a Telegram failure after a successful ring is a
 * partial success (the job still reaches Muse via the bell).
 */
export async function sendMuseJob(
  job: MuseJob,
  settings: MuseSendSettings,
  fetchFn: typeof fetch = fetch,
): Promise<MuseSendResult> {
  if (!settings.botToken || !settings.chatId || !settings.workerUrl || !settings.bellKey) {
    return {
      ok: false,
      jobId: job.jobId,
      worker: 'failed',
      telegram: 'skipped',
      error:
        'Fill in the Telegram bot token, chat ID, Worker URL and bell key in Settings first.',
    }
  }

  let bellOk = false
  try {
    bellOk = await ringBell(job, settings, fetchFn)
  } catch {
    bellOk = false
  }
  if (!bellOk) {
    return {
      ok: false,
      jobId: job.jobId,
      worker: 'failed',
      telegram: 'skipped',
      error:
        'Could not ring the Muse bell (Worker). Check the Worker URL and bell key in Settings — nothing was sent to Telegram.',
    }
  }

  const telegram = await sendTelegram(job, settings, fetchFn)
  if (!telegram.sent) {
    return {
      ok: false,
      jobId: job.jobId,
      worker: 'sent',
      telegram: 'failed',
      error: `${scrubToken(telegram.detail, settings.botToken)} — the job is still queued via the Worker bell, so Muse will still pick it up.`,
    }
  }
  return { ok: true, jobId: job.jobId, worker: 'sent', telegram: 'sent' }
}
