/**
 * Channel DNA feature extractor (dna-v1) — the "Channel DNA Analyzer" the
 * Evolution Tracker brief assumes. It did not exist before this module.
 *
 * Pure, deterministic, local: it turns a snapshot's stored video rows into
 * a feature profile. No network, no AI, no YouTube Analytics — every number
 * is countable from public metadata. Features are versioned: when the
 * extractor changes, bump DNA_VERSION and old snapshots keep their cached
 * v1 features (see `dna_snapshot_features`), flagged on compare.
 */
import { parseIsoDuration } from './input.js'
import { ytCategoryLookup } from './translators.js'
import type {
  DnaFeatureRow,
  DnaSnapshotVideo,
  VideoSummary,
} from './types.js'

export const DNA_VERSION = 'dna-v1'

/** The 500-video default and the user's chosen limit options. */
export const DNA_VIDEO_LIMITS = ['100', '250', '500', '1000', 'all'] as const

export function durationSeconds(iso: string | null | undefined): number | null {
  if (!iso) return null
  try {
    const d = parseIsoDuration(iso)
    return (
      d.years * 365 * 86400 +
      d.months * 30 * 86400 +
      d.days * 86400 +
      d.hours * 3600 +
      d.minutes * 60 +
      d.seconds
    )
  } catch {
    return null
  }
}

/** Duration buckets used for format detection. */
export function durationBucket(seconds: number | null): string {
  if (seconds === null) return 'unknown'
  if (seconds <= 60) return 'shorts'
  if (seconds < 240) return 'short'
  if (seconds < 1200) return 'medium'
  return 'long'
}

/** Best thumbnail: maxres first, then the highest available variant. */
export function bestThumbnail(thumbnails: {
  maxres?: string
  standard?: string
  high?: string
  medium?: string
  default?: string
}): { url: string | null; resolution: string | null; status: 'maxres' | 'fallback' | 'none' } {
  const order = [
    ['maxres', 'maxres'],
    ['standard', 'standard'],
    ['high', 'high'],
    ['medium', 'medium'],
    ['default', 'default'],
  ] as const
  for (const [key, resolution] of order) {
    const url = thumbnails[key]
    if (url) {
      return {
        url,
        resolution,
        status: key === 'maxres' ? 'maxres' : 'fallback',
      }
    }
  }
  return { url: null, resolution: null, status: 'none' }
}

// Small stopword lists (English + Indonesian), versioned with DNA_VERSION.
// Titles are the reliable keyword spine — tags are often missing — so the
// lists only remove filler that carries no topic signal.
const STOPWORDS_EN = new Set(
  'the a an and or of to in on for with by at from is are was were be been it its this that these those i you he she we they my your his her our their me him us them as but not no so if then than too very just how what when where why who which can could will would should do does did have has had about into over after before between through during under again once here there all any both each few more most other some such only own same now video channel'.split(
    ' ',
  ),
)
const STOPWORDS_ID = new Set(
  'yang dan di ke dari untuk dengan adalah ini itu saya kamu dia mereka kita kami tidak bukan ada akan sudah telah bisa dapat harus juga atau tetapi tapi karena jika kalau saat ketika dalam pada oleh sebagai lebih sangat hanya saja pun lah kah nya ku mu apa siapa dimana kapan mengapa bagaimana berapa jangan mari ayo yuk bro guys video channel'.split(
    ' ',
  ),
)

/** Title tokens: lowercase, Unicode letters/digits, stopwords + short tokens removed. */
export function tokenizeTitle(title: string | null): string[] {
  if (!title) return []
  return title
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 2 && !/^\d+$/.test(t))
    .filter((t) => !STOPWORDS_EN.has(t) && !STOPWORDS_ID.has(t))
}

/**
 * Reduce a title to its formula skeleton: quoted spans -> "…", parenthetical
 * spans -> "(…)", numbers -> '#', whitespace collapsed, lowercased for
 * grouping. Example: `Top 10 "Best" Lofi (2024)` -> `top # "…" lofi (…)`.
 */
export function titleTemplate(title: string | null): string {
  if (!title) return ''
  return title
    .replace(/"[^"]*"/g, '"…"')
    .replace(/'[^']*'/g, "'…'")
    .replace(/\([^)]*\)/g, '(…)')
    .replace(/\[[^\]]*\]/g, '[…]')
    .replace(/\d+(?:[.,]\d+)*/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

function countBy<T>(items: T[], key: (item: T) => string | null): Map<string, number> {
  const out = new Map<string, number>()
  for (const item of items) {
    const k = key(item)
    if (k === null || k === '') continue
    out.set(k, (out.get(k) ?? 0) + 1)
  }
  return out
}

function topEntries(map: Map<string, number>, limit: number): { key: string; count: number }[] {
  return [...map.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
    .slice(0, limit)
}

export interface DnaFeatureProfile {
  dnaVersion: string
  videosAnalyzed: number
  /** Top 50 keywords (title tokens + whole tags), by count. */
  keywords: { key: string; count: number }[]
  /** Video share per category id, with the resolved display name. */
  categories: { key: string; name: string; count: number; share: number }[]
  /** Title formula skeletons, by count. */
  titleTemplates: { key: string; count: number; share: number; example: string }[]
  titleFlags: {
    questions: number
    allCapsWords: number
    emoji: number
    shortTitles: number
    longTitles: number
  }
  descriptionPatterns: {
    medianLengthChars: number | null
    withLinks: number
    withTimestamps: number
    withHashtags: number
    withCta: number
  }
  durationBuckets: { key: string; count: number; share: number }[]
  durationMedianSeconds: number | null
  cadence: {
    videosPerWeek: number | null
    medianGapDays: number | null
    weekday: number[]
  }
  performance: {
    medianViews: number | null
    medianLikes: number | null
    medianComments: number | null
    recentMedianViews: number | null
    recentVideos: number
  }
}

const CTA_RE =
  /subscribe|berlangganan|follow|ikuti|link in bio|cek link|check out|watch (more|next)|tonton/i
const TIMESTAMP_RE = /\b\d{1,2}:\d{2}\b/
const EMOJI_RE = /\p{Extended_Pictographic}/u
const ALLCAPS_RE = /\b[A-Z]{2,}\b/

/**
 * Extract the dna-v1 feature profile from a snapshot's video rows.
 * `snapshotTakenAt` (ISO) anchors the "recent 90 days" performance subset.
 */
export function extractFeatures(
  videos: DnaSnapshotVideo[],
  snapshotTakenAt: string,
): DnaFeatureProfile {
  const n = videos.length
  const share = (count: number) => (n === 0 ? 0 : count / n)

  // Keywords: title tokens + whole tags.
  const keywordCounts = new Map<string, number>()
  for (const v of videos) {
    for (const token of tokenizeTitle(v.title)) {
      keywordCounts.set(token, (keywordCounts.get(token) ?? 0) + 1)
    }
    for (const tag of v.tags) {
      const t = tag.trim().toLowerCase()
      if (t.length >= 2) keywordCounts.set(t, (keywordCounts.get(t) ?? 0) + 1)
    }
  }

  // Categories.
  const categoryCounts = countBy(videos, (v) => v.categoryId)
  const categories = topEntries(categoryCounts, 32).map(({ key, count }) => ({
    key,
    name: ytCategoryLookup(key) ?? `Category ${key}`,
    count,
    share: share(count),
  }))

  // Title templates (keep the first original title as the display example).
  const templateCounts = new Map<string, number>()
  const templateExamples = new Map<string, string>()
  for (const v of videos) {
    const template = titleTemplate(v.title)
    if (!template) continue
    templateCounts.set(template, (templateCounts.get(template) ?? 0) + 1)
    if (!templateExamples.has(template) && v.title) templateExamples.set(template, v.title)
  }
  const titleTemplates = topEntries(templateCounts, 50).map(({ key, count }) => ({
    key,
    count,
    share: share(count),
    example: templateExamples.get(key) ?? key,
  }))

  // Title flags.
  let questions = 0
  let allCapsWords = 0
  let emoji = 0
  let shortTitles = 0
  let longTitles = 0
  for (const v of videos) {
    const t = v.title ?? ''
    if (t.includes('?')) questions++
    if (ALLCAPS_RE.test(t)) allCapsWords++
    if (EMOJI_RE.test(t)) emoji++
    if (t.length > 0 && t.length < 40) shortTitles++
    if (t.length > 70) longTitles++
  }

  // Description patterns.
  const descLengths: number[] = []
  let withLinks = 0
  let withTimestamps = 0
  let withHashtags = 0
  let withCta = 0
  for (const v of videos) {
    const d = v.description ?? ''
    descLengths.push(d.length)
    if (/https?:\/\//.test(d)) withLinks++
    if (TIMESTAMP_RE.test(d)) withTimestamps++
    if (/#\w/.test(d)) withHashtags++
    const firstLine = d.split('\n')[0] ?? ''
    if (CTA_RE.test(firstLine) || CTA_RE.test(d.slice(0, 200))) withCta++
  }

  // Duration buckets + median.
  const durations: number[] = []
  for (const v of videos) {
    if (v.durationSeconds !== null) durations.push(v.durationSeconds)
  }
  const bucketCounts = countBy(videos, (v) => durationBucket(v.durationSeconds))
  const durationBuckets = ['shorts', 'short', 'medium', 'long', 'unknown']
    .map((key) => ({ key, count: bucketCounts.get(key) ?? 0 }))
    .filter((b) => b.count > 0)
    .map(({ key, count }) => ({ key, count, share: share(count) }))

  // Cadence: videos/week over the covered window, median gap, weekday histogram.
  const dates = videos
    .map((v) => (v.publishedAt ? Date.parse(v.publishedAt) : NaN))
    .filter((t) => Number.isFinite(t))
    .sort((a, b) => a - b)
  let videosPerWeek: number | null = null
  let medianGapDays: number | null = null
  const weekday = [0, 0, 0, 0, 0, 0, 0]
  for (const t of dates) weekday[new Date(t).getUTCDay()]++
  if (dates.length >= 2) {
    const spanDays = (dates[dates.length - 1] - dates[0]) / 86400000
    if (spanDays >= 1) videosPerWeek = dates.length / (spanDays / 7)
    const gaps: number[] = []
    for (let i = 1; i < dates.length; i++) {
      gaps.push((dates[i] - dates[i - 1]) / 86400000)
    }
    medianGapDays = median(gaps)
  }

  // Performance: medians overall + recent 90 days before the snapshot.
  const num = (s: string | null): number | null => {
    if (s === null) return null
    const v = Number(s)
    return Number.isFinite(v) ? v : null
  }
  const views = videos.map((v) => num(v.viewCount)).filter((v): v is number => v !== null)
  const likes = videos.map((v) => num(v.likeCount)).filter((v): v is number => v !== null)
  const comments = videos.map((v) => num(v.commentCount)).filter((v): v is number => v !== null)
  const takenMs = Date.parse(snapshotTakenAt)
  const recentViews = videos
    .filter((v) => {
      if (!v.publishedAt || !Number.isFinite(takenMs)) return false
      const t = Date.parse(v.publishedAt)
      return Number.isFinite(t) && takenMs - t <= 90 * 86400000 && takenMs - t >= 0
    })
    .map((v) => num(v.viewCount))
    .filter((v): v is number => v !== null)

  return {
    dnaVersion: DNA_VERSION,
    videosAnalyzed: n,
    keywords: topEntries(keywordCounts, 50),
    categories,
    titleTemplates,
    titleFlags: { questions, allCapsWords, emoji, shortTitles, longTitles },
    descriptionPatterns: {
      medianLengthChars: median(descLengths),
      withLinks,
      withTimestamps,
      withHashtags,
      withCta,
    },
    durationBuckets,
    durationMedianSeconds: median(durations),
    cadence: { videosPerWeek, medianGapDays, weekday },
    performance: {
      medianViews: median(views),
      medianLikes: median(likes),
      medianComments: median(comments),
      recentMedianViews: median(recentViews),
      recentVideos: recentViews.length,
    },
  }
}

/** Flatten a profile into cache rows for `dna_snapshot_features`. */
export function flattenFeatures(profile: DnaFeatureProfile): DnaFeatureRow[] {
  const rows: DnaFeatureRow[] = []
  const num = (kind: string, key: string, valueNum: number | null, valueJson?: unknown) => {
    rows.push({
      kind,
      key,
      valueNum,
      valueJson: valueJson === undefined ? null : JSON.stringify(valueJson),
    })
  }
  for (const k of profile.keywords) num('keyword', k.key, k.count)
  for (const c of profile.categories) num('category', c.key, c.count, { share: c.share, name: c.name })
  for (const t of profile.titleTemplates) {
    num('title_template', t.key, t.count, { share: t.share, example: t.example })
  }
  num('title_flag', 'questions', profile.titleFlags.questions)
  num('title_flag', 'all_caps_words', profile.titleFlags.allCapsWords)
  num('title_flag', 'emoji', profile.titleFlags.emoji)
  num('title_flag', 'short_titles', profile.titleFlags.shortTitles)
  num('title_flag', 'long_titles', profile.titleFlags.longTitles)
  num('description', 'median_length_chars', profile.descriptionPatterns.medianLengthChars)
  num('description', 'with_links', profile.descriptionPatterns.withLinks)
  num('description', 'with_timestamps', profile.descriptionPatterns.withTimestamps)
  num('description', 'with_hashtags', profile.descriptionPatterns.withHashtags)
  num('description', 'with_cta', profile.descriptionPatterns.withCta)
  for (const b of profile.durationBuckets) {
    num('duration_bucket', b.key, b.count, { share: b.share })
  }
  num('stat', 'duration_median_seconds', profile.durationMedianSeconds)
  num('cadence', 'videos_per_week', profile.cadence.videosPerWeek)
  num('cadence', 'median_gap_days', profile.cadence.medianGapDays)
  profile.cadence.weekday.forEach((count, day) => {
    num('cadence', `weekday_${day}`, count)
  })
  num('stat', 'median_views', profile.performance.medianViews)
  num('stat', 'median_likes', profile.performance.medianLikes)
  num('stat', 'median_comments', profile.performance.medianComments)
  num('stat', 'recent_median_views', profile.performance.recentMedianViews)
  num('stat', 'recent_videos', profile.performance.recentVideos)
  num('stat', 'videos_analyzed', profile.videosAnalyzed)
  return rows
}

/** Rebuild a profile from cached `dna_snapshot_features` rows. */
export function profileFromRows(
  rows: DnaFeatureRow[],
  videosAnalyzed: number,
  dnaVersion: string,
): DnaFeatureProfile {
  const byKind = (kind: string) => rows.filter((r) => r.kind === kind)
  const numOf = (kind: string, key: string): number | null => {
    const row = rows.find((r) => r.kind === kind && r.key === key)
    return row?.valueNum ?? null
  }
  const jsonOf = (kind: string, key: string): Record<string, unknown> => {
    const row = rows.find((r) => r.kind === kind && r.key === key)
    try {
      return row?.valueJson ? (JSON.parse(row.valueJson) as Record<string, unknown>) : {}
    } catch {
      return {}
    }
  }
  const byCountDesc = <T extends { count: number }>(items: T[]): T[] =>
    [...items].sort((a, b) => b.count - a.count)

  const keywords = byCountDesc(
    byKind('keyword').map((r) => ({ key: r.key, count: r.valueNum ?? 0 })),
  )
  const shareOf = (kind: string, key: string, count: number): number => {
    const s = jsonOf(kind, key).share
    return typeof s === 'number' ? s : videosAnalyzed === 0 ? 0 : count / videosAnalyzed
  }
  const categories = byCountDesc(
    byKind('category').map((r) => {
      const json = jsonOf('category', r.key)
      return {
        key: r.key,
        name: typeof json.name === 'string' ? json.name : `Category ${r.key}`,
        count: r.valueNum ?? 0,
        share: shareOf('category', r.key, r.valueNum ?? 0),
      }
    }),
  )
  const titleTemplates = byCountDesc(
    byKind('title_template').map((r) => {
      const json = jsonOf('title_template', r.key)
      return {
        key: r.key,
        count: r.valueNum ?? 0,
        share: shareOf('title_template', r.key, r.valueNum ?? 0),
        example: typeof json.example === 'string' ? json.example : r.key,
      }
    }),
  )
  const bucketOrder = ['shorts', 'short', 'medium', 'long', 'unknown']
  const durationBuckets = byKind('duration_bucket')
    .map((r) => ({
      key: r.key,
      count: r.valueNum ?? 0,
      share: shareOf('duration_bucket', r.key, r.valueNum ?? 0),
    }))
    .sort((a, b) => bucketOrder.indexOf(a.key) - bucketOrder.indexOf(b.key))
  const weekday = [0, 1, 2, 3, 4, 5, 6].map((day) => numOf('cadence', `weekday_${day}`) ?? 0)

  return {
    dnaVersion,
    videosAnalyzed: numOf('stat', 'videos_analyzed') ?? videosAnalyzed,
    keywords,
    categories,
    titleTemplates,
    titleFlags: {
      questions: numOf('title_flag', 'questions') ?? 0,
      allCapsWords: numOf('title_flag', 'all_caps_words') ?? 0,
      emoji: numOf('title_flag', 'emoji') ?? 0,
      shortTitles: numOf('title_flag', 'short_titles') ?? 0,
      longTitles: numOf('title_flag', 'long_titles') ?? 0,
    },
    descriptionPatterns: {
      medianLengthChars: numOf('description', 'median_length_chars'),
      withLinks: numOf('description', 'with_links') ?? 0,
      withTimestamps: numOf('description', 'with_timestamps') ?? 0,
      withHashtags: numOf('description', 'with_hashtags') ?? 0,
      withCta: numOf('description', 'with_cta') ?? 0,
    },
    durationBuckets,
    durationMedianSeconds: numOf('stat', 'duration_median_seconds'),
    cadence: {
      videosPerWeek: numOf('cadence', 'videos_per_week'),
      medianGapDays: numOf('cadence', 'median_gap_days'),
      weekday,
    },
    performance: {
      medianViews: numOf('stat', 'median_views'),
      medianLikes: numOf('stat', 'median_likes'),
      medianComments: numOf('stat', 'median_comments'),
      recentMedianViews: numOf('stat', 'recent_median_views'),
      recentVideos: numOf('stat', 'recent_videos') ?? 0,
    },
  }
}

/** Build a stored video row from a VideoSummary (the snapshot's compact store). */
export function snapshotVideoFromSummary(v: VideoSummary): DnaSnapshotVideo {
  const thumb = bestThumbnail(v.thumbnails)
  return {
    videoId: v.id,
    title: v.title,
    publishedAt: v.publishedAt,
    durationSeconds: durationSeconds(v.durationIso),
    viewCount: v.viewCount,
    likeCount: v.likeCount,
    commentCount: v.commentCount,
    categoryId: v.categoryId,
    tags: v.tags ?? [],
    description: v.description,
    thumbnailUrl: thumb.url,
    thumbnailResolution: thumb.resolution,
    thumbnailStatus: thumb.status,
  }
}
