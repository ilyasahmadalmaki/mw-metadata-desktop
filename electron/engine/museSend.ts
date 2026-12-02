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
import { randomUUID } from 'node:crypto'
import { durationSeconds } from './dna.js'
import type { VideoSummary } from './types.js'
import type {
  MuseJob,
  MuseJobResult,
  MuseJobThumbnail,
  MusePreviousThumbnail,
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
 * `now` is injectable so tests can pin the jobId timestamp. `resultToken`
 * is the per-job capability Muse presents when writing the result back to
 * the bell (Phase 15); when omitted, a fresh UUID is generated — the
 * caller (ipc.ts) normally generates it so it can also be recorded with
 * the local sent-job row.
 */
export function buildMuseJob(
  summary: VideoSummary,
  options: { appVersion: string; source: MuseSendSource; now?: Date; resultToken?: string },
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
    resultToken: options.resultToken ?? randomUUID(),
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

/**
 * Build a revision job (Phase 15): a lightweight follow-up that points at
 * an already-sent job. The video block is minimal (id + URL + title) —
 * Muse reads the full parent job from the bell (GET /job/:parentJobId) for
 * context, plus the parent's previous blueprint (GET /result/:parentJobId).
 * The revision gets its own jobId and resultToken; its result is written
 * back under the REVISION jobId, and the app overwrites the parent's
 * displayed blueprint with it.
 */
export function buildMuseRevisionJob(
  parent: { jobId: string; videoId: string; title: string | null; channelTitle: string | null },
  note: string,
  options: { appVersion: string; now?: Date; resultToken?: string },
): MuseJob {
  const now = options.now ?? new Date()
  const stamp = now
    .toISOString()
    .replace(/[-:T.Z]/g, '')
    .slice(0, 14) // yyyymmddHHMMSS (UTC)
  return {
    jobId: `muse-${parent.videoId}-${stamp}`,
    app: 'bringas-metadata',
    appVersion: options.appVersion,
    createdAt: now.toISOString(),
    source: 'muse-results',
    resultToken: options.resultToken ?? randomUUID(),
    kind: 'revision',
    parentJobId: parent.jobId,
    revisionNote: note,
    video: {
      videoId: parent.videoId,
      url: `https://youtu.be/${parent.videoId}`,
      ...(parent.title ? { title: parent.title } : {}),
      ...(parent.channelTitle ? { channelTitle: parent.channelTitle } : {}),
    },
  }
}

const RESULT_TIMEOUT_MS = 8000

/**
 * Build a continuation job (Phase 16, recipe in Phase 17): a follow-up
 * for the NEXT video, sent only for a LOCKED blueprint. Same minimal
 * video block as a revision. Phase 17: the job also carries the locked
 * channel name (`lockedName`, so recipes use it everywhere instead of a
 * "[Nama Channel]" placeholder) and the thumbnail briefs of the
 * earlier recipes in this thread (`previousThumbnails`, so Muse keeps
 * the next thumbnail different from the source video's and from every
 * earlier video's). The note is the optional video theme — omitted
 * entirely when empty (standard recipe). Muse reads ONLY the parent job
 * + its locked blueprint from the bell — other blueprints are never in
 * scope — and writes the recipe back under this job's own jobId.
 * The app lists it under its parent.
 */
export function buildMuseContinuationJob(
  parent: { jobId: string; videoId: string; title: string | null; channelTitle: string | null },
  note: string,
  options: {
    appVersion: string
    now?: Date
    resultToken?: string
    lockedName?: string
    previousThumbnails?: MusePreviousThumbnail[]
  },
): MuseJob {
  const now = options.now ?? new Date()
  const stamp = now
    .toISOString()
    .replace(/[-:T.Z]/g, '')
    .slice(0, 14) // yyyymmddHHMMSS (UTC)
  const trimmedNote = note.trim()
  return {
    jobId: `muse-${parent.videoId}-${stamp}`,
    app: 'bringas-metadata',
    appVersion: options.appVersion,
    createdAt: now.toISOString(),
    source: 'muse-results',
    resultToken: options.resultToken ?? randomUUID(),
    kind: 'continuation',
    parentJobId: parent.jobId,
    ...(trimmedNote ? { continuationNote: trimmedNote } : {}),
    ...(options.lockedName?.trim() ? { lockedName: options.lockedName.trim() } : {}),
    ...(options.previousThumbnails && options.previousThumbnails.length > 0
      ? { previousThumbnails: options.previousThumbnails }
      : {}),
    video: {
      videoId: parent.videoId,
      url: `https://youtu.be/${parent.videoId}`,
      ...(parent.title ? { title: parent.title } : {}),
      ...(parent.channelTitle ? { channelTitle: parent.channelTitle } : {}),
    },
  }
}

/**
 * Fetch one job's result from the bell (Phase 15). Returns null when Muse
 * has not written a result yet (HTTP 404). Throws on any other HTTP error
 * or network failure — the poller treats a throw as "try again next
 * round", never as a job failure.
 */
export async function fetchMuseResult(
  workerUrl: string,
  jobId: string,
  fetchFn: typeof fetch = fetch,
): Promise<MuseJobResult | null> {
  const url = `${workerUrl.replace(/\/+$/, '')}/result/${encodeURIComponent(jobId)}`
  const res = await fetchFn(url, { signal: AbortSignal.timeout(RESULT_TIMEOUT_MS) })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`Bell answered HTTP ${res.status} for /result/${jobId}`)
  const body = (await res.json().catch(() => null)) as MuseJobResult | null
  if (!body || body.jobId !== jobId || !body.status) return null
  return body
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
