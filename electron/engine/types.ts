/**
 * Engine types — plain JSON-serializable shapes crossing the IPC bridge.
 * Mirrors the original MW Metadata data model (YouTube Data API v3 responses
 * plus the app's own per-part found/missing status and normalized summaries).
 */

export type InputType =
  | 'video_id'
  | 'playlist_id'
  | 'channel_id'
  | 'channel_user'
  | 'channel_handle'
  | 'channel_custom'
  | 'unknown'

export interface ParsedInput {
  type: InputType
  value?: string
  original: string
}

export interface PartStatus {
  part: string
  title: string
  found: boolean
}

export type ServiceErrorCode =
  | 'invalid_input'
  | 'not_found'
  | 'api_error'
  | 'quota_exceeded'
  | 'network_error'
  | 'timeout'
  | 'cooldown'
  | 'cancelled'
  | 'unknown_error'

export interface ServiceError {
  code: ServiceErrorCode
  message: string
  /** YouTube API reason, e.g. "quotaExceeded", when the API supplied one. */
  reason?: string
  /** ms until a cooldown retry is allowed (cooldown errors only). */
  retryAfterMs?: number
}

/** Loose JSON object — the raw API item, passed through untouched. */
export type JsonRecord = Record<string, unknown>

export interface ThumbnailSet {
  default?: string
  medium?: string
  high?: string
  standard?: string
  maxres?: string
}

/**
 * One entry of the `localizations` part: a language the title/description
 * was translated into. The original site lists only the language codes +
 * names; this build also carries the translated title and description, so
 * the UI can show them (and copy them) instead of hiding them in raw JSON.
 */
export interface LocalizationEntry {
  /** BCP 47 code as returned by the API, e.g. 'id', 'pt-BR'. */
  code: string
  /** Resolved name, e.g. 'Indonesian / Indonesia'; null when unresolvable. */
  languageName: string | null
  title: string | null
  description: string | null
}

export interface VideoSummary {
  id: string
  title: string | null
  channelId: string | null
  channelTitle: string | null
  publishedAt: string | null
  description: string | null
  durationIso: string | null
  durationText: string | null
  viewCount: string | null
  likeCount: string | null
  commentCount: string | null
  /** like/dislike ratio is not computable: YouTube removed dislikeCount 2021-12-13. */
  likesDisabled: boolean
  viewsDisabled: boolean
  commentsDisabled: boolean
  categoryId: string | null
  categoryName: string | null
  tags: string[]
  defaultLanguage: string | null
  defaultLanguageName: string | null
  defaultAudioLanguage: string | null
  defaultAudioLanguageName: string | null
  privacyStatus: string | null
  liveBroadcastContent: string | null
  thumbnails: ThumbnailSet
  /** Translated titles/descriptions, sorted by code; [] when the part is absent. */
  localizations: LocalizationEntry[]
}

export interface ChannelSummary {
  id: string
  title: string | null
  description: string | null
  customUrl: string | null
  publishedAt: string | null
  country: string | null
  countryName: string | null
  subscriberCount: string | null
  videoCount: string | null
  viewCount: string | null
  thumbnails: ThumbnailSet
  uploadsPlaylistId: string | null
  /** Translated titles/descriptions, sorted by code; [] when the part is absent. */
  localizations: LocalizationEntry[]
}

export interface PlaylistSummary {
  id: string
  title: string | null
  description: string | null
  channelId: string | null
  channelTitle: string | null
  publishedAt: string | null
  itemCount: number | null
  privacyStatus: string | null
  thumbnails: ThumbnailSet
  /** Translated titles/descriptions, sorted by code; [] when the part is absent. */
  localizations: LocalizationEntry[]
}

export interface SingleResult {
  input: string
  inputType: InputType
  resolvedId: string | null
  kind: 'video' | 'channel' | 'playlist' | null
  found: boolean
  item: JsonRecord | null
  summary: VideoSummary | ChannelSummary | PlaylistSummary | null
  partStatus: PartStatus[]
  /** Full raw API response, passed through untouched. */
  raw: unknown
  error?: ServiceError
}

export interface BulkProgress {
  jobId: string
  phase: string
  done: number
  total: number
  message: string
}

export interface Aggregates {
  tags: { tag: string; count: number }[]
  geotags: { videoId: string; title: string; latitude: number; longitude: number }[]
  links: { videoId: string; url: string }[]
  uploadFrequency: { month: string; count: number }[]
}

export interface BulkResult {
  jobId: string
  videos: JsonRecord[]
  videoSummaries: VideoSummary[]
  channels: JsonRecord[]
  playlists: JsonRecord[]
  unavailable: string[]
  aggregates: Aggregates
  cancelled: boolean
  error?: ServiceError
  /**
   * Sum of playlistItems pageInfo.totalResults across expanded playlists
   * (null when no playlist was expanded). Snapshots use it for honest
   * completeness ("500 of 4,120 videos").
   */
  playlistTotalResults?: number | null
}

/* ---------------- DNA Evolution Tracker (Phase 2) ---------------- */

/** Snapshot video-limit setting (user decision 2026-11-29): 'all' = full channel. */
export type DnaVideoLimit = '100' | '250' | '500' | '1000' | 'all'

export interface DnaSnapshotCompleteness {
  capped: boolean
  capValue: DnaVideoLimit
  playlistTotalResults: number | null
  videosRequested: number
  videosAnalyzed: number
  videosUnavailable: number
}

export interface DnaSnapshot {
  id: number
  channelId: string
  channelTitle: string | null
  takenAt: string
  videoCount: number | null
  videosAnalyzed: number
  videosRequested: number
  videosUnavailable: number
  subscriberCount: string | null
  viewCount: string | null
  completeness: DnaSnapshotCompleteness
  dnaVersion: string
  source: string
  notes: string | null
}

/** One compact video row stored per snapshot (no raw API JSON — see audit §2.2). */
export interface DnaSnapshotVideo {
  videoId: string
  title: string | null
  publishedAt: string | null
  durationSeconds: number | null
  viewCount: string | null
  likeCount: string | null
  commentCount: string | null
  categoryId: string | null
  tags: string[]
  description: string | null
  /** Best available thumbnail URL (maxres first, then highest available). */
  thumbnailUrl: string | null
  /** Which variant the URL is: 'maxres' | 'standard' | 'high' | 'medium' | 'default'. */
  thumbnailResolution: string | null
  /** 'maxres' when the URL is maxres, 'fallback' when a lower variant, 'none' when absent. */
  thumbnailStatus: 'maxres' | 'fallback' | 'none'
}

/** One cached feature row (rebuildable from the video rows; see audit §2.3). */
export interface DnaFeatureRow {
  kind: string
  key: string
  valueNum: number | null
  valueJson: string | null
}

export interface DnaSnapshotResult {
  snapshot: DnaSnapshot | null
  videosAnalyzed: number
  error?: ServiceError
}

/* ---------------- DNA compare engine (Phase 2, Stage 7b) ---------------- */

export type DnaFindingClass = 'OBSERVED' | 'INFERRED' | 'RECOMMENDED'

export interface DnaFinding {
  id: string
  class: DnaFindingClass
  title: string
  detail: string
  /** 0..1 — normalized size of the change behind this finding. */
  magnitude: number
  evidence: string[]
  confidence: 'high' | 'medium' | 'low'
  limitations: string[]
  sampleSize: number
  sourceSnapshotIds: [number, number]
}

export interface DnaReportSection {
  key: string
  title: string
  findings: DnaFinding[]
  /** Set when the section has no data to report — never invented content. */
  note?: string
}

export interface DnaBlueprintInput {
  channel_id: string
  compared_snapshots: [string, string]
  positioning_now: string
  niche_shift: { from: string; to: string; evidence: string[] }
  proven_patterns: string[]
  emerging_patterns: string[]
  declining_patterns: string[]
  opportunities: string[]
  recommendation: 'follow' | 'differentiate' | 'avoid'
  recommendation_reason: string
}

export interface DnaEvolutionReport {
  id: number | null
  channelId: string
  snapshotAId: number
  snapshotBId: number
  createdAt: string
  dnaVersion: string
  /** 'single' with 2 snapshots: B differs from A; consistency needs 3+. */
  intervalLabel: 'single'
  trendNote: string
  summary: string
  sections: DnaReportSection[]
  blueprintInput: DnaBlueprintInput
  limitations: string[]
}

export interface DnaEvent {
  id: number | null
  channelId: string
  snapshotId: number
  eventType: string
  magnitude: number
  detail: Record<string, unknown>
  createdAt: string
}

/* ---------------- Blueprint Generator (Phase 3, Stage 11a) ---------------- */

/** One concrete step in the channel blueprint wizard. */
export interface BlueprintStep {
  id: string
  title: string
  detail: string
  /** Plain-language evidence for why this step matters. */
  why: string
  timebox: 'This week' | 'Next 2 weeks' | 'Ongoing'
  source: 'opportunity' | 'action' | 'emerging' | 'declining'
}

export interface ChannelBlueprint {
  channelId: string
  reportId: number | null
  generatedAt: string
  comparedSnapshots: [string, string]
  positioningNow: string
  nicheShift: { from: string; to: string; evidence: string[] }
  recommendation: 'follow' | 'differentiate' | 'avoid'
  recommendationReason: string
  provenPatterns: string[]
  emergingPatterns: string[]
  decliningPatterns: string[]
  opportunities: string[]
  steps: BlueprintStep[]
  /** The exportable strategy document (Markdown). */
  markdown: string
  limitations: string[]
}

export interface DnaCompareResult {
  report: DnaEvolutionReport | null
  savedId: number | null
  alreadyExisted: boolean
  error?: ServiceError
}

export interface SearchParams {
  q: string
  order: 'date' | 'rating' | 'relevance' | 'title' | 'videoCount' | 'viewCount'
  safeSearch: 'moderate' | 'none' | 'strict'
  videoDuration: 'any' | 'long' | 'medium' | 'short'
  timeframe: 'any' | 'hour' | 'today' | 'week' | 'month' | 'year' | 'custom'
  dateFrom?: string
  dateTo?: string
  relevanceLanguage: string
  live: boolean
  cc: boolean
  hq: boolean
  dimension3d: boolean
  paidProduct: boolean
  maxPages: number
}

export interface SearchResult {
  videos: JsonRecord[]
  videoSummaries: VideoSummary[]
  totalFound: number
  pagesUsed: number
  aggregates: Aggregates
  cancelled: boolean
  error?: ServiceError
}
