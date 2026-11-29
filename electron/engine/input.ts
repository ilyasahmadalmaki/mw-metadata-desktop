/**
 * Port of the original `js/shared.js` — input parsing and small pure helpers.
 * No DOM, no jQuery, no network. Regexes and behavior kept identical to the
 * original, including its quirks (see notes on `isValidVideoId`).
 */
import type { InputType, ParsedInput } from './types.js'

const PATTERNS: { type: InputType; regexes: RegExp[] }[] = [
  {
    type: 'video_id',
    regexes: [
      /(?:http[s]?:\/\/)?(?:\w+\.)?youtube.com\/watch\?v=([\w_-]+)(?:[\/&].*)?/i,
      /(?:http[s]?:\/\/)?(?:\w+\.)?youtube.com\/(?:v|embed|shorts|video|watch|live)\/([\w_-]+)(?:[\/&].*)?/i,
      /(?:http[s]?:\/\/)?youtu.be\/([\w_-]+)(?:\?.*)?/i,
      /(?:http[s]?:\/\/)?filmot.com\/video\/([\w_-]+)(?:[?\/&].*)?/i,
      /(?:http[s]?:\/\/)?filmot.com\/sidebyside\/([\w_-]+)(?:[?\/&].*)?/i,
      /^([\w-]{11})$/i,
    ],
  },
  {
    type: 'playlist_id',
    regexes: [
      /(?:http[s]?:\/\/)?(?:\w+\.)?youtube.com\/playlist\?list=([\w_-]+)(?:&.*)?/i,
      /^((UU|UUSH|PL|FL|SP|OLAK)[A-Za-z0-9_-]+)$/i,
    ],
  },
  {
    type: 'channel_id',
    regexes: [
      /(?:http[s]?:\/\/)?(?:\w+\.)?youtube.com\/channel\/([\w_-]+)(?:\?.*)?/i,
      /(?:http[s]?:\/\/)?filmot.com\/channel\/([\w_-]+)(?:[?\/&].*)?/i,
      /^((UC|SC)[\w-]{22})$/i,
    ],
  },
  {
    type: 'channel_user',
    regexes: [/(?:http[s]?:\/\/)?(?:\w+\.)?youtube.com\/user\/([\w_-]+)(?:\?.*)?/i],
  },
  {
    type: 'channel_handle',
    regexes: [/(?:http[s]?:\/\/)?(?:\w+\.)?youtube.com\/@([^\/?]+)(?:\?.*)?/i],
  },
  {
    type: 'channel_custom',
    regexes: [
      /(?:http[s]?:\/\/)?(?:\w+\.)?youtube.com\/c\/([^\/?]+)(?:\?.*)?/i,
      /(?:http[s]?:\/\/)?(?:\w+\.)?youtube.com\/([^\/?]+)(?:\?.*)?/i,
    ],
  },
]

export function determineInput(value: string): ParsedInput {
  let decoded = value
  try {
    decoded = decodeURIComponent(value)
  } catch {
    decoded = value
  }
  const parsed: ParsedInput = { type: 'unknown', original: value }
  for (const { type, regexes } of PATTERNS) {
    for (const regex of regexes) {
      const result = regex.exec(decoded)
      if (result) {
        parsed.type = type
        parsed.value = result[1]
        return parsed
      }
    }
  }
  return parsed
}

/**
 * Faithful port of the original check. NOTE: the regex is intentionally NOT
 * anchored — like the original, it matches when the 11-char pattern appears
 * anywhere in the string. Do not "fix" this without changing behavior
 * deliberately.
 * https://wiki.archiveteam.org/index.php/YouTube/Technical_details
 */
export function isValidVideoId(videoId: unknown): boolean {
  return (
    videoId !== undefined &&
    videoId !== null &&
    /[A-Za-z0-9_-]{10}[AEIMQUYcgkosw048]/.test(String(videoId))
  )
}

export function isValidChannelId(channelId: unknown): boolean {
  return (
    channelId !== undefined &&
    channelId !== null &&
    /[A-Za-z0-9_-]{21}[AQgw]/.test(String(channelId))
  )
}

export function parseQuery(queryString: string): Record<string, string> {
  const query: Record<string, string> = {}
  const pairs = (queryString[0] === '?' ? queryString.slice(1) : queryString).split('&')
  for (const pair of pairs) {
    const [key, value] = pair.split('=')
    query[decodeURIComponent(key)] = decodeURIComponent(value || '')
  }
  return query
}

export interface ParsedDuration {
  years: number
  months: number
  days: number
  hours: number
  minutes: number
  seconds: number
  milliseconds: number
}

/** Parse an ISO 8601 duration (e.g. PT1H2M3S, P1DT4H) into its fields. */
export function parseIsoDuration(iso: string): ParsedDuration {
  const out: ParsedDuration = {
    years: 0,
    months: 0,
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
    milliseconds: 0,
  }
  const match =
    /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(
      iso,
    )
  if (!match) return out
  out.years = Number(match[1] ?? 0)
  out.months = Number(match[2] ?? 0)
  out.days = Number(match[4] ?? 0) + Number(match[3] ?? 0) * 7
  out.hours = Number(match[5] ?? 0)
  out.minutes = Number(match[6] ?? 0)
  const seconds = Number(match[7] ?? 0)
  out.seconds = Math.floor(seconds)
  out.milliseconds = Math.round((seconds - out.seconds) * 1000)
  return out
}

/**
 * Port of `shared.formatDuration` (which took a moment duration). Same output
 * shape: "1h 2m 3s", parts omitted when zero, "0s" when empty.
 */
export function formatDuration(duration: ParsedDuration, includeMs = false, ignoreTime = false): string {
  const format = [
    duration.years > 0 ? duration.years + ' years' : '',
    duration.months > 0 ? duration.months + ' months' : '',
    duration.days > 0 ? duration.days + ' days' : '',
    !ignoreTime && duration.hours > 0 ? duration.hours + 'h' : '',
    !ignoreTime && duration.minutes > 0 ? duration.minutes + 'm' : '',
    !ignoreTime && duration.seconds > 0 ? duration.seconds + 's' : '',
    includeMs && duration.milliseconds > 0 ? duration.milliseconds + 'ms' : '',
  ]
    .join(' ')
    .replace(/ +/g, ' ')
    .trim()
  return format === '' ? '0s' : format
}

/** Port of `shared.formatDuration` applied directly to an ISO 8601 string. */
export function formatIsoDuration(iso: string | null | undefined): string | null {
  if (!iso) return null
  return formatDuration(parseIsoDuration(iso))
}

export function sortObject<T>(unordered: T, sortArrays = false): T {
  if (!unordered || typeof unordered !== 'object') {
    return unordered
  }
  if (Array.isArray(unordered)) {
    const newArr = unordered.map((item) => sortObject(item, sortArrays)) as T
    if (sortArrays) {
      ;(newArr as unknown[]).sort()
    }
    return newArr
  }
  const ordered: Record<string, unknown> = {}
  for (const key of Object.keys(unordered as Record<string, unknown>).sort()) {
    ordered[key] = sortObject((unordered as Record<string, unknown>)[key], sortArrays)
  }
  return ordered as T
}

export function safeFileName(fileName: string): string {
  return fileName.replace(/[<>:"/\\|?*]+/g, '')
}

/** Port of `shared.idx` — safely read a nested property path, else null. */
export function idx(path: string[], obj: unknown): unknown {
  let current: unknown = obj
  for (const key of path) {
    if (current && typeof current === 'object' && key in (current as Record<string, unknown>)) {
      current = (current as Record<string, unknown>)[key]
    } else {
      return null
    }
  }
  return current ?? null
}

/** Port of the like-ratio helper (`normalize` in youtube-metadata.js). */
export function normalizeRatio(a: number, b: number): { a: number; b: number } {
  let normalizedA = a
  let normalizedB = b
  if (a > 0 && b > 0) {
    const gcd = (p: number, q: number): number => (q === 0 ? p : gcd(q, p % q))
    const gcdValue = gcd(a, b)
    normalizedA = a / gcdValue
    normalizedB = b / gcdValue
  }
  return { a: normalizedA, b: normalizedB }
}

/** Split an array into chunks of `size` (original batches of 50 IDs). */
export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size))
  }
  return out
}
