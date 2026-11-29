/**
 * Port of the original `js/youtube-api-v3.js` — the YouTube Data API v3 client.
 *
 * Differences from the browser original, all deliberate and documented:
 *  - `fetch` replaces jQuery `$.ajax` (same GET, same params, same 5 s timeout).
 *  - `quotaUser` (`tempId`) persists in `userData/engine-state.json` instead of
 *    `localStorage` — same 40-char random value, same purpose (per-user quota
 *    bucketing on the author's proxy).
 *  - A 600 ms pace between calls (`apiNextPageMs` in the original bulk/search
 *    code) is enforced globally so paged sequences never hammer the proxy.
 *  - Errors are thrown as `ApiError` with the YouTube `reason` preserved
 *    (the original surfaced these via `.fail()` handlers, incl. `quotaExceeded`).
 */
import { app } from 'electron'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { ServiceError } from './types.js'

export const PROXY_BASE_URL = 'https://ytapi.apps.mattw.io/v3/'
export const PROXY_RESOLVE_URL = 'https://ytapi.apps.mattw.io/v1/resolve_url'
const API_KEY = 'foo1'
const CALL_TIMEOUT_MS = 5000
const PACE_MS = 600

export class ApiError extends Error {
  code: ServiceError['code']
  reason?: string
  status?: number
  retryAfterMs?: number

  constructor(
    code: ServiceError['code'],
    message: string,
    reason?: string,
    status?: number,
    retryAfterMs?: number,
  ) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.reason = reason
    this.status = status
    this.retryAfterMs = retryAfterMs
  }

  toServiceError(): ServiceError {
    return {
      code: this.code,
      message: this.message,
      reason: this.reason,
      retryAfterMs: this.retryAfterMs,
    }
  }
}

function makeRandomId(length: number): string {
  const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  let result = ''
  for (let i = 0; i < length; i++) {
    result += characters.charAt(Math.floor(Math.random() * characters.length))
  }
  return result
}

function engineStatePath(): string {
  return path.join(app.getPath('userData'), 'engine-state.json')
}

let quotaUserCache: string | null = null

/** The persistent per-install quota user id (original: `tempId` in localStorage). */
export async function getQuotaUser(): Promise<string> {
  if (quotaUserCache) return quotaUserCache
  try {
    const raw = await readFile(engineStatePath(), 'utf-8')
    const parsed = JSON.parse(raw) as { quotaUser?: string }
    if (parsed.quotaUser) {
      quotaUserCache = parsed.quotaUser
      return quotaUserCache
    }
  } catch {
    // No state file yet — create one below.
  }
  quotaUserCache = makeRandomId(40)
  await mkdir(path.dirname(engineStatePath()), { recursive: true })
  await writeFile(engineStatePath(), JSON.stringify({ quotaUser: quotaUserCache }), 'utf-8')
  return quotaUserCache
}

let lastCallAt = 0

/** Wait until at least PACE_MS have passed since the previous API call. */
export async function pace(): Promise<void> {
  const elapsed = Date.now() - lastCallAt
  if (elapsed < PACE_MS) {
    await new Promise((resolve) => setTimeout(resolve, PACE_MS - elapsed))
  }
  lastCallAt = Date.now()
}

export interface ApiCallOptions {
  signal?: AbortSignal
}

/**
 * One API call through the author's proxy: GET baseUrl + endpoint with
 * `key` + `quotaUser` merged into the query, exactly like the original.
 */
export async function callApi(
  endpoint: string,
  params: Record<string, string | number | undefined>,
  options: ApiCallOptions = {},
): Promise<Record<string, unknown>> {
  await pace()
  const quotaUser = await getQuotaUser()
  const query = new URLSearchParams()
  query.set('key', API_KEY)
  query.set('quotaUser', quotaUser)
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) query.set(key, String(value))
  }
  const url = `${PROXY_BASE_URL}${endpoint}?${query.toString()}`
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), CALL_TIMEOUT_MS)
  const combined = options.signal
    ? AbortSignal.any([options.signal, controller.signal])
    : controller.signal
  try {
    const res = await fetch(url, { signal: combined })
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null
    if (!res.ok || !body) {
      throw apiErrorFromBody(res.status, body)
    }
    if (body.error) {
      throw apiErrorFromBody(res.status, body)
    }
    return body
  } catch (err) {
    if (err instanceof ApiError) throw err
    if (err instanceof Error && err.name === 'AbortError') {
      if (options.signal?.aborted) {
        throw new ApiError('cancelled', 'Request was cancelled.')
      }
      throw new ApiError('timeout', `YouTube API call timed out after ${CALL_TIMEOUT_MS} ms.`)
    }
    throw new ApiError(
      'network_error',
      err instanceof Error ? `Network error: ${err.message}` : 'Network error.',
    )
  } finally {
    clearTimeout(timeout)
  }
}

/**
 * Map a YouTube error body (or a failed HTTP status) to an ApiError.
 * Exported for the test suite — `callApi` is the only production caller.
 */
export function apiErrorFromBody(status: number, body: Record<string, unknown> | null): ApiError {
  const error = (body?.error ?? null) as
    | { message?: string; errors?: { reason?: string; message?: string }[] }
    | null
  const reason = error?.errors?.[0]?.reason
  const message = error?.message ?? error?.errors?.[0]?.message ?? `YouTube API error (HTTP ${status}).`
  if (reason === 'quotaExceeded') {
    return new ApiError(
      'quota_exceeded',
      'YouTube API quota exceeded for today. Try again tomorrow or switch to your own API key later.',
      reason,
      status,
    )
  }
  return new ApiError('api_error', message, reason, status)
}

export interface ResolveUrlResult {
  channelId: string
  isVanityUrl?: boolean
}

/**
 * Resolve a @handle / /c/ / /user/ URL to a channel id via the author's
 * resolve endpoint (original: `GET ytapi.apps.mattw.io/v1/resolve_url?url=…`).
 */
export async function resolveUrl(url: string, signal?: AbortSignal): Promise<ResolveUrlResult> {
  await pace()
  const query = new URLSearchParams({ url })
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), CALL_TIMEOUT_MS)
  const combined = signal
    ? AbortSignal.any([signal, controller.signal])
    : controller.signal
  try {
    const res = await fetch(`${PROXY_RESOLVE_URL}?${query.toString()}`, { signal: combined })
    const body = (await res.json().catch(() => null)) as ResolveUrlResult | null
    if (!res.ok || !body?.channelId) {
      throw new ApiError(
        'not_found',
        'Could not resolve that channel URL to a channel id.',
        undefined,
        res.status,
      )
    }
    return body
  } catch (err) {
    if (err instanceof ApiError) throw err
    if (err instanceof Error && err.name === 'AbortError') {
      if (signal?.aborted) throw new ApiError('cancelled', 'Request was cancelled.')
      throw new ApiError('timeout', `Channel resolve timed out after ${CALL_TIMEOUT_MS} ms.`)
    }
    throw new ApiError(
      'network_error',
      err instanceof Error ? `Network error: ${err.message}` : 'Network error.',
    )
  } finally {
    clearTimeout(timeout)
  }
}
