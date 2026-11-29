/**
 * Archive Explorer — Wayback Machine captures via the CDX API, called
 * directly from the main process (no CORS proxy needed on desktop).
 *
 * Filmot is deliberately NOT called from this app: the original's Filmot
 * calls are hostname-gated to `localhost` and `mattw.io` and carry the
 * author's hard-coded key, which must not ship. The Archive page says so
 * plainly and links out to filmot.com instead.
 */
export interface WaybackCapture {
  timestamp: string
  original: string
  statuscode: string
  mimetype: string
  digest: string
  kind: 'page' | 'thumbnail'
}

const CDX_BASE = 'https://web.archive.org/cdx/search/cdx'

async function cdxQuery(
  url: string,
  params: Record<string, string>,
  signal?: AbortSignal,
): Promise<WaybackCapture[]> {
  const query = new URLSearchParams({
    url,
    output: 'json',
    fl: 'timestamp,original,statuscode,mimetype,digest',
    filter: 'statuscode:200',
    collapse: 'digest',
    limit: '200',
    ...params,
  })
  const res = await fetch(`${CDX_BASE}?${query.toString()}`, {
    signal: signal ?? AbortSignal.timeout(20000),
  })
  if (!res.ok) {
    throw new Error(`Wayback CDX request failed (HTTP ${res.status}).`)
  }
  const body = (await res.json()) as string[][]
  if (!Array.isArray(body) || body.length < 2) return []
  return body.slice(1).map((row) => ({
    timestamp: row[0] ?? '',
    original: row[1] ?? '',
    statuscode: row[2] ?? '',
    mimetype: row[3] ?? '',
    digest: row[4] ?? '',
    kind: 'page',
  }))
}

/** Captures of the watch page and of the video's thumbnails on web.archive.org.
 *
 * Thumbnail captures are queried by exact URL (one CDX call per known
 * variant filename): a prefix query over `i.ytimg.com/vi/<id>/*` returns
 * nothing from CDX, while the exact-URL form returns real captures. */
export async function waybackForVideo(
  videoId: string,
  signal?: AbortSignal,
): Promise<WaybackCapture[]> {
  const pageCaptures = await cdxQuery(`https://www.youtube.com/watch?v=${videoId}`, {}, signal)
  const thumbFiles = [
    'hqdefault.jpg',
    'mqdefault.jpg',
    'default.jpg',
    'sddefault.jpg',
    'maxresdefault.jpg',
    '0.jpg',
    '1.jpg',
    '2.jpg',
    '3.jpg',
    'hq1.jpg',
    'hq2.jpg',
    'hq3.jpg',
  ]
  const thumbResults = await Promise.allSettled(
    thumbFiles.map((file) =>
      cdxQuery(`i.ytimg.com/vi/${videoId}/${file}`, { limit: '100' }, signal),
    ),
  )
  const thumbCaptures: WaybackCapture[] = []
  for (const settled of thumbResults) {
    if (settled.status === 'fulfilled') {
      for (const capture of settled.value) {
        thumbCaptures.push({ ...capture, kind: 'thumbnail' as const })
      }
    }
    // A single failed variant must not hide the others.
  }
  return [...pageCaptures, ...thumbCaptures]
}

/** Human-readable capture time, e.g. 20240102123456 -> "2024-01-02 12:34:56 UTC". */
export function formatCaptureTime(timestamp: string): string {
  if (!/^\d{14}$/.test(timestamp)) return timestamp
  const y = timestamp.slice(0, 4)
  const mo = timestamp.slice(4, 6)
  const d = timestamp.slice(6, 8)
  const h = timestamp.slice(8, 10)
  const mi = timestamp.slice(10, 12)
  const s = timestamp.slice(12, 14)
  return `${y}-${mo}-${d} ${h}:${mi}:${s} UTC`
}

export function waybackUrl(capture: WaybackCapture): string {
  return `https://web.archive.org/web/${capture.timestamp}/${capture.original}`
}
