/**
 * Engine services — the desktop equivalent of the original Normal, Bulk and
 * Search pages' data flow (`js/youtube-metadata.js`,
 * `js/youtube-metadata-bulk.js`, `js/youtube-metadata-search.js`), minus all
 * DOM/jQuery. Every network call goes through `youtubeApi.callApi` (author's
 * proxy, 600 ms pacing, 5 s timeout, batches of 50).
 *
 * Preserved original behaviors:
 *  - submit cooldowns: 3 s (Normal), 15 s (Bulk/Search) — enforced here so no
 *    caller can bypass them; violations return a `cooldown` error with
 *    `retryAfterMs`.
 *  - search caps at 5 pages x 50 results; `search.list` costs 100 quota/call.
 *  - bulk/search video calls request the 9-part set (no `player`).
 *  - unavailable videos = requested ids the API never returned.
 *  - aggregates: tags, geotags, links, upload frequency.
 */
import { determineInput, chunk, formatIsoDuration, idx } from './input.js'
import { ApiError, callApi, resolveUrl } from './youtubeApi.js'
import {
  BULK_CHANNEL_PARTS,
  BULK_PLAYLIST_PARTS,
  BULK_VIDEO_PARTS,
  CHANNEL_PARTS,
  CHANNEL_PARTS_PARAM,
  PLAYLIST_PARTS,
  PLAYLIST_PARTS_PARAM,
  VIDEO_PARTS,
  VIDEO_PARTS_PARAM,
  partStatusFor,
} from './parts.js'
import { bcp47Lookup, formatBcp47, iso3166Lookup, ytCategoryLookup } from './translators.js'
import type {
  Aggregates,
  BulkProgress,
  BulkResult,
  ChannelSummary,
  JsonRecord,
  LocalizationEntry,
  ParsedInput,
  PlaylistSummary,
  SearchParams,
  SearchResult,
  ServiceError,
  SingleResult,
  ThumbnailSet,
  VideoSummary,
} from './types.js'

const NORMAL_COOLDOWN_MS = 3000
const BULK_COOLDOWN_MS = 15000
const SEARCH_COOLDOWN_MS = 15000
const PAGE_SIZE = 50
const MAX_SEARCH_PAGES = 5

const lastSubmit: Record<'normal' | 'bulk' | 'search', number> = {
  normal: 0,
  bulk: 0,
  search: 0,
}

function checkCooldown(kind: 'normal' | 'bulk' | 'search', ms: number): void {
  const now = Date.now()
  const elapsed = now - lastSubmit[kind]
  if (elapsed < ms) {
    const retryAfterMs = ms - elapsed
    throw new ApiError(
      'cooldown',
      `Please wait ${Math.ceil(retryAfterMs / 1000)}s before submitting again (original submit cooldown).`,
      undefined,
      undefined,
      retryAfterMs,
    )
  }
  lastSubmit[kind] = now
}

function toServiceError(err: unknown): ServiceError {
  if (err instanceof ApiError) return err.toServiceError()
  if (err instanceof Error && err.name === 'AbortError') {
    return { code: 'cancelled', message: 'Cancelled.' }
  }
  return {
    code: 'unknown_error',
    message: err instanceof Error ? err.message : 'Unknown error.',
  }
}

function str(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function thumbnailsOf(item: JsonRecord): ThumbnailSet {
  const thumbs = (idx(['snippet', 'thumbnails'], item) ?? {}) as Record<string, { url?: string }>
  const pick = (key: string): string | undefined =>
    typeof thumbs[key]?.url === 'string' ? thumbs[key].url : undefined
  return {
    default: pick('default'),
    medium: pick('medium'),
    high: pick('high'),
    standard: pick('standard'),
    maxres: pick('maxres'),
  }
}

/**
 * Extract the `localizations` part into sorted entries. The API returns a
 * map keyed by BCP 47 code ({code: {title, description}}); entries with an
 * unresolvable language still keep their code (languageName null) so no
 * translation is silently dropped. A missing or malformed part yields [].
 */
export function buildLocalizations(item: JsonRecord): LocalizationEntry[] {
  const raw = idx(['localizations'], item)
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
  return Object.keys(raw as JsonRecord)
    .sort()
    .map((code) => {
      const entry = (raw as JsonRecord)[code]
      const rec =
        entry && typeof entry === 'object' && !Array.isArray(entry)
          ? (entry as JsonRecord)
          : {}
      const languageName = formatBcp47(bcp47Lookup(code))
      return {
        code,
        languageName: languageName || null,
        title: str(rec.title),
        description: str(rec.description),
      }
    })
}

export function buildVideoSummary(item: JsonRecord): VideoSummary {
  const snippet = (idx(['snippet'], item) ?? {}) as JsonRecord
  const statistics = (idx(['statistics'], item) ?? {}) as JsonRecord
  const contentDetails = (idx(['contentDetails'], item) ?? {}) as JsonRecord
  const status = (idx(['status'], item) ?? {}) as JsonRecord
  const categoryId = str(snippet.categoryId)
  const defaultLanguage = str(snippet.defaultLanguage)
  const defaultAudioLanguage = str(snippet.defaultAudioLanguage)
  const durationIso = str(contentDetails.duration)
  return {
    id: str(item.id) ?? '',
    title: str(snippet.title),
    channelId: str(snippet.channelId),
    channelTitle: str(snippet.channelTitle),
    publishedAt: str(snippet.publishedAt),
    description: str(snippet.description),
    durationIso,
    durationText: formatIsoDuration(durationIso),
    viewCount: str(statistics.viewCount) ?? null,
    likeCount: str(statistics.likeCount) ?? null,
    commentCount: str(statistics.commentCount) ?? null,
    likesDisabled: !Object.prototype.hasOwnProperty.call(statistics, 'likeCount'),
    viewsDisabled: !Object.prototype.hasOwnProperty.call(statistics, 'viewCount'),
    commentsDisabled: !Object.prototype.hasOwnProperty.call(statistics, 'commentCount'),
    categoryId,
    categoryName: ytCategoryLookup(categoryId),
    tags: Array.isArray(snippet.tags) ? (snippet.tags as string[]) : [],
    defaultLanguage,
    defaultLanguageName: defaultLanguage ? formatBcp47(bcp47Lookup(defaultLanguage)) || null : null,
    defaultAudioLanguage,
    defaultAudioLanguageName: defaultAudioLanguage
      ? formatBcp47(bcp47Lookup(defaultAudioLanguage)) || null
      : null,
    privacyStatus: str(status.privacyStatus),
    liveBroadcastContent: str(snippet.liveBroadcastContent),
    thumbnails: thumbnailsOf(item),
    localizations: buildLocalizations(item),
  }
}

export function buildChannelSummary(item: JsonRecord): ChannelSummary {
  const snippet = (idx(['snippet'], item) ?? {}) as JsonRecord
  const statistics = (idx(['statistics'], item) ?? {}) as JsonRecord
  const contentDetails = (idx(['contentDetails'], item) ?? {}) as JsonRecord
  const country = str(snippet.country)
  return {
    id: str(item.id) ?? '',
    title: str(snippet.title),
    description: str(snippet.description),
    customUrl: str(snippet.customUrl),
    publishedAt: str(snippet.publishedAt),
    country,
    countryName: iso3166Lookup(country)?.name ?? null,
    subscriberCount: str(statistics.subscriberCount) ?? null,
    videoCount: str(statistics.videoCount) ?? null,
    viewCount: str(statistics.viewCount) ?? null,
    thumbnails: thumbnailsOf(item),
    uploadsPlaylistId: str(idx(['relatedPlaylists', 'uploads'], contentDetails)),
    localizations: buildLocalizations(item),
  }
}

export function buildPlaylistSummary(item: JsonRecord): PlaylistSummary {
  const snippet = (idx(['snippet'], item) ?? {}) as JsonRecord
  const status = (idx(['status'], item) ?? {}) as JsonRecord
  const contentDetails = (idx(['contentDetails'], item) ?? {}) as JsonRecord
  return {
    id: str(item.id) ?? '',
    title: str(snippet.title),
    description: str(snippet.description),
    channelId: str(snippet.channelId),
    channelTitle: str(snippet.channelTitle),
    publishedAt: str(snippet.publishedAt),
    itemCount:
      typeof contentDetails.itemCount === 'number' ? contentDetails.itemCount : null,
    privacyStatus: str(status.privacyStatus),
    thumbnails: thumbnailsOf(item),
    localizations: buildLocalizations(item),
  }
}

export function buildAggregates(videos: JsonRecord[]): Aggregates {
  const tagCounts = new Map<string, number>()
  const geotags: Aggregates['geotags'] = []
  const links: Aggregates['links'] = []
  const monthCounts = new Map<string, number>()
  const urlPattern = /https?:\/\/[^\s"'<>]+/g

  for (const video of videos) {
    const summary = buildVideoSummary(video)
    for (const tag of summary.tags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1)
    }
    const location = idx(['recordingDetails', 'location'], video) as {
      latitude?: number
      longitude?: number
    } | null
    if (location && typeof location.latitude === 'number' && typeof location.longitude === 'number') {
      geotags.push({
        videoId: summary.id,
        title: summary.title ?? summary.id,
        latitude: location.latitude,
        longitude: location.longitude,
      })
    }
    if (summary.description) {
      const found = summary.description.match(urlPattern) ?? []
      for (const url of [...new Set(found)]) {
        links.push({ videoId: summary.id, url })
      }
    }
    if (summary.publishedAt) {
      const month = summary.publishedAt.slice(0, 7)
      monthCounts.set(month, (monthCounts.get(month) ?? 0) + 1)
    }
  }

  return {
    tags: [...tagCounts.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count),
    geotags,
    links,
    uploadFrequency: [...monthCounts.entries()]
      .map(([month, count]) => ({ month, count }))
      .sort((a, b) => a.month.localeCompare(b.month)),
  }
}

function emptyAggregates(): Aggregates {
  return { tags: [], geotags: [], links: [], uploadFrequency: [] }
}

/* ------------------------------------------------------------------ */
/* Normal (single) lookup                                              */
/* ------------------------------------------------------------------ */

async function resolveChannelId(parsed: ParsedInput, signal?: AbortSignal): Promise<string> {
  if (parsed.type === 'channel_id' && parsed.value) return parsed.value
  if (!parsed.value) throw new ApiError('invalid_input', 'Could not parse that input.')
  // channel_user / channel_handle / channel_custom all go through resolve_url,
  // exactly like the original Normal page.
  const resolved = await resolveUrl(`https://www.youtube.com/${parsed.type === 'channel_handle' ? '@' : ''}${parsed.value}`, signal)
  return resolved.channelId
}

export async function lookupSingle(
  input: string,
  signal?: AbortSignal,
): Promise<SingleResult> {
  try {
    checkCooldown('normal', NORMAL_COOLDOWN_MS)
  } catch (err) {
    return {
      input,
      inputType: 'unknown',
      resolvedId: null,
      kind: null,
      found: false,
      item: null,
      summary: null,
      partStatus: [],
      raw: null,
      error: toServiceError(err),
    }
  }

  const parsed = determineInput(input.trim())
  const base: Omit<SingleResult, 'kind' | 'found' | 'item' | 'summary' | 'partStatus' | 'raw' | 'error'> = {
    input,
    inputType: parsed.type,
    resolvedId: parsed.value ?? null,
  }

  try {
    if (parsed.type === 'video_id' && parsed.value) {
      const res = await callApi(
        'videos',
        { part: VIDEO_PARTS_PARAM, id: parsed.value },
        { signal },
      )
      const items = (res.items ?? []) as JsonRecord[]
      const item = items[0] ?? null
      if (!item) {
        return {
          ...base,
          kind: 'video',
          found: false,
          item: null,
          summary: null,
          partStatus: partStatusFor(VIDEO_PARTS, null),
          raw: res,
          error: {
            code: 'not_found',
            message: 'Your input looked like a video but nothing came back. It may be private, deleted, or the id is wrong.',
          },
        }
      }
      return {
        ...base,
        kind: 'video',
        found: true,
        item,
        summary: buildVideoSummary(item),
        partStatus: partStatusFor(VIDEO_PARTS, item),
        raw: res,
      }
    }

    if (parsed.type === 'playlist_id' && parsed.value) {
      const res = await callApi(
        'playlists',
        { part: PLAYLIST_PARTS_PARAM, id: parsed.value },
        { signal },
      )
      const items = (res.items ?? []) as JsonRecord[]
      const item = items[0] ?? null
      if (!item) {
        return {
          ...base,
          kind: 'playlist',
          found: false,
          item: null,
          summary: null,
          partStatus: partStatusFor(PLAYLIST_PARTS, null),
          raw: res,
          error: {
            code: 'not_found',
            message: 'Your input looked like a playlist but nothing came back. It may be private, deleted, or the id is wrong.',
          },
        }
      }
      return {
        ...base,
        kind: 'playlist',
        found: true,
        item,
        summary: buildPlaylistSummary(item),
        partStatus: partStatusFor(PLAYLIST_PARTS, item),
        raw: res,
      }
    }

    if (
      (parsed.type === 'channel_id' ||
        parsed.type === 'channel_user' ||
        parsed.type === 'channel_handle' ||
        parsed.type === 'channel_custom') &&
      parsed.value
    ) {
      const channelId = await resolveChannelId(parsed, signal)
      const res = await callApi(
        'channels',
        { part: CHANNEL_PARTS_PARAM, id: channelId },
        { signal },
      )
      const items = (res.items ?? []) as JsonRecord[]
      const item = items[0] ?? null
      if (!item) {
        return {
          ...base,
          resolvedId: channelId,
          kind: 'channel',
          found: false,
          item: null,
          summary: null,
          partStatus: partStatusFor(CHANNEL_PARTS, null),
          raw: res,
          error: {
            code: 'not_found',
            message: 'Your input looked like a channel but nothing came back.',
          },
        }
      }
      return {
        ...base,
        resolvedId: channelId,
        kind: 'channel',
        found: true,
        item,
        summary: buildChannelSummary(item),
        partStatus: partStatusFor(CHANNEL_PARTS, item),
        raw: res,
      }
    }

    return {
      ...base,
      kind: null,
      found: false,
      item: null,
      summary: null,
      partStatus: [],
      raw: null,
      error: {
        code: 'invalid_input',
        message: 'That does not look like a YouTube video, playlist, or channel URL or id.',
      },
    }
  } catch (err) {
    return { ...base, kind: null, found: false, item: null, summary: null, partStatus: [], raw: null, error: toServiceError(err) }
  }
}

/* ------------------------------------------------------------------ */
/* Bulk                                                                */
/* ------------------------------------------------------------------ */

export interface BulkOptions {
  includeCreatedPlaylists: boolean
  /**
   * Cap on the number of videos collected from playlists (newest first,
   * since playlistItems returns newest first). Undefined = no cap.
   * Added for DNA snapshots (the user chose 100/250/500/1000/All); the
   * Bulk page never sets it, so its behavior is unchanged.
   */
  maxVideos?: number
}

async function fetchChannelsBatched(
  channelIds: string[],
  signal: AbortSignal | undefined,
  onBatch: (channels: JsonRecord[]) => void,
): Promise<void> {
  for (const batch of chunk([...new Set(channelIds)], PAGE_SIZE)) {
    signal?.throwIfAborted()
    const res = await callApi(
      'channels',
      { part: BULK_CHANNEL_PARTS, id: batch.join(','), maxResults: PAGE_SIZE },
      { signal },
    )
    onBatch((res.items ?? []) as JsonRecord[])
  }
}

async function fetchPlaylistsBatched(
  playlistIds: string[],
  signal: AbortSignal | undefined,
  onBatch: (playlists: JsonRecord[]) => void,
): Promise<void> {
  for (const batch of chunk([...new Set(playlistIds)], PAGE_SIZE)) {
    signal?.throwIfAborted()
    let pageToken: string | undefined
    do {
      const res = await callApi(
        'playlists',
        { part: BULK_PLAYLIST_PARTS, id: batch.join(','), maxResults: PAGE_SIZE, pageToken },
        { signal },
      )
      onBatch((res.items ?? []) as JsonRecord[])
      pageToken = str(res.nextPageToken) ?? undefined
    } while (pageToken)
  }
}

async function fetchPlaylistVideoIds(
  playlistId: string,
  signal: AbortSignal | undefined,
  maxIds?: number,
): Promise<{ ids: string[]; totalResults: number | null }> {
  const ids: string[] = []
  let totalResults: number | null = null
  let pageToken: string | undefined
  do {
    signal?.throwIfAborted()
    const res = await callApi(
      'playlistItems',
      { part: 'snippet', playlistId, maxResults: PAGE_SIZE, pageToken },
      { signal },
    )
    if (totalResults === null) {
      const pageInfo = res.pageInfo as Record<string, unknown> | undefined
      const total = pageInfo?.totalResults
      totalResults = typeof total === 'number' ? total : null
    }
    for (const item of (res.items ?? []) as JsonRecord[]) {
      const videoId = str(idx(['snippet', 'resourceId', 'videoId'], item))
      if (videoId) ids.push(videoId)
    }
    // Cap: playlistItems returns newest first, so stopping here keeps the
    // latest `maxIds` videos and saves the remaining quota.
    if (maxIds !== undefined && ids.length >= maxIds) {
      return { ids: ids.slice(0, maxIds), totalResults }
    }
    pageToken = str(res.nextPageToken) ?? undefined
  } while (pageToken)
  return { ids, totalResults }
}

async function fetchCreatedPlaylistIds(
  channelId: string,
  signal: AbortSignal | undefined,
): Promise<string[]> {
  const ids: string[] = []
  let pageToken: string | undefined
  do {
    signal?.throwIfAborted()
    const res = await callApi(
      'playlists',
      { part: BULK_PLAYLIST_PARTS, channelId, maxResults: PAGE_SIZE, pageToken },
      { signal },
    )
    for (const item of (res.items ?? []) as JsonRecord[]) {
      if (str(item.id)) ids.push(str(item.id) as string)
    }
    pageToken = str(res.nextPageToken) ?? undefined
  } while (pageToken)
  return ids
}

async function fetchVideosBatched(
  videoIds: string[],
  signal: AbortSignal | undefined,
  onBatch: (videos: JsonRecord[]) => void,
): Promise<void> {
  for (const batch of chunk([...new Set(videoIds)], PAGE_SIZE)) {
    signal?.throwIfAborted()
    const res = await callApi(
      'videos',
      { part: BULK_VIDEO_PARTS, id: batch.join(','), maxResults: PAGE_SIZE },
      { signal },
    )
    onBatch((res.items ?? []) as JsonRecord[])
  }
}

export async function runBulk(
  jobId: string,
  lines: string[],
  options: BulkOptions,
  onProgress: (progress: BulkProgress) => void,
  signal?: AbortSignal,
): Promise<BulkResult> {
  const emit = (phase: string, done: number, total: number, message: string) =>
    onProgress({ jobId, phase, done, total, message })

  const videos: JsonRecord[] = []
  const channels: JsonRecord[] = []
  const playlists: JsonRecord[] = []
  const unavailable: string[] = []
  // Sum of playlistItems pageInfo.totalResults across expanded playlists
  // (null when no playlist was expanded). Snapshots use it for honest
  // completeness ("500 of 4,120 videos in the uploads playlist").
  let playlistTotalResults: number | null = null

  try {
    checkCooldown('bulk', BULK_COOLDOWN_MS)
  } catch (err) {
    return {
      jobId,
      videos,
      videoSummaries: [],
      channels,
      playlists,
      unavailable,
      aggregates: emptyAggregates(),
      cancelled: false,
      error: toServiceError(err),
    }
  }

  try {
    const inputs = [...new Set(lines.map((l) => l.trim()).filter((l) => l.length > 0))]
    const videoIds: string[] = []
    const playlistIds: string[] = []
    const channelIds: string[] = []
    const vanities: string[] = []

    emit('parse', 0, inputs.length, `Parsing ${inputs.length} input(s)…`)
    for (const line of inputs) {
      const parsed = determineInput(line)
      if (parsed.type === 'video_id' && parsed.value) videoIds.push(parsed.value)
      else if (parsed.type === 'playlist_id' && parsed.value) playlistIds.push(parsed.value)
      else if (parsed.type === 'channel_id' && parsed.value) channelIds.push(parsed.value)
      else if (
        (parsed.type === 'channel_user' ||
          parsed.type === 'channel_handle' ||
          parsed.type === 'channel_custom') &&
        parsed.value
      ) {
        vanities.push(line)
      } else {
        unavailable.push(line)
      }
    }

    // Resolve @handle / /user/ / /c/ inputs to channel ids (paced, one by one).
    for (let i = 0; i < vanities.length; i++) {
      signal?.throwIfAborted()
      emit('resolve', i, vanities.length, `Resolving channel ${i + 1} of ${vanities.length}…`)
      try {
        const parsed = determineInput(vanities[i])
        const channelId = await resolveChannelId(parsed, signal)
        channelIds.push(channelId)
      } catch {
        unavailable.push(vanities[i])
      }
    }

    // Channels -> metadata + uploads playlists (+ created playlists if asked).
    if (channelIds.length > 0) {
      emit('channels', 0, channelIds.length, `Fetching ${channelIds.length} channel(s)…`)
      let fetched = 0
      await fetchChannelsBatched(channelIds, signal, (batch) => {
        for (const channel of batch) {
          channels.push(channel)
          const summary = buildChannelSummary(channel)
          if (summary.uploadsPlaylistId && !playlistIds.includes(summary.uploadsPlaylistId)) {
            playlistIds.push(summary.uploadsPlaylistId)
          }
        }
        fetched += batch.length
        emit('channels', fetched, channelIds.length, `Fetched ${fetched} of ${channelIds.length} channel(s)…`)
      })
      if (options.includeCreatedPlaylists) {
        const uniqueChannels = [...new Set(channelIds)]
        for (let i = 0; i < uniqueChannels.length; i++) {
          signal?.throwIfAborted()
          emit('created-playlists', i, uniqueChannels.length, `Checking created playlists for channel ${i + 1} of ${uniqueChannels.length}…`)
          const created = await fetchCreatedPlaylistIds(uniqueChannels[i], signal)
          for (const id of created) {
            if (!playlistIds.includes(id)) playlistIds.push(id)
          }
        }
      }
    }

    // Playlists -> metadata + video ids via playlistItems.
    if (playlistIds.length > 0) {
      emit('playlists', 0, playlistIds.length, `Fetching ${playlistIds.length} playlist(s)…`)
      let fetched = 0
      await fetchPlaylistsBatched(playlistIds, signal, (batch) => {
        playlists.push(...batch)
        fetched += batch.length
        emit('playlists', fetched, playlistIds.length, `Fetched ${fetched} of ${playlistIds.length} playlist(s)…`)
      })
      const uniquePlaylists = [...new Set(playlistIds)]
      for (let i = 0; i < uniquePlaylists.length; i++) {
        signal?.throwIfAborted()
        emit('playlist-items', i, uniquePlaylists.length, `Reading videos in playlist ${i + 1} of ${uniquePlaylists.length}…`)
        // Global cap across playlists: stop collecting once maxVideos is met.
        const remaining =
          options.maxVideos === undefined
            ? undefined
            : Math.max(0, options.maxVideos - videoIds.length)
        if (remaining === 0) break
        const { ids, totalResults } = await fetchPlaylistVideoIds(
          uniquePlaylists[i],
          signal,
          remaining,
        )
        videoIds.push(...ids)
        if (totalResults !== null) {
          playlistTotalResults = (playlistTotalResults ?? 0) + totalResults
        }
      }
    }

    // Videos, in batches of 50.
    const uniqueVideoIds = [...new Set(videoIds)]
    if (uniqueVideoIds.length > 0) {
      emit('videos', 0, uniqueVideoIds.length, `Fetching ${uniqueVideoIds.length} video(s)…`)
      let fetched = 0
      await fetchVideosBatched(uniqueVideoIds, signal, (batch) => {
        videos.push(...batch)
        fetched += batch.length
        emit('videos', fetched, uniqueVideoIds.length, `Fetched ${fetched} of ${uniqueVideoIds.length} video(s)…`)
      })
      const returned = new Set(videos.map((v) => str(v.id)))
      for (const id of uniqueVideoIds) {
        if (!returned.has(id)) unavailable.push(id)
      }
    }

    emit('done', 1, 1, `Done — ${videos.length} video(s), ${channels.length} channel(s), ${playlists.length} playlist(s).`)
    return {
      jobId,
      videos,
      videoSummaries: videos.map(buildVideoSummary),
      channels,
      playlists,
      unavailable,
      aggregates: buildAggregates(videos),
      cancelled: false,
      playlistTotalResults,
    }
  } catch (err) {
    if (err instanceof Error && (err.name === 'AbortError' || signal?.aborted)) {
      return {
        jobId,
        videos,
        videoSummaries: videos.map(buildVideoSummary),
        channels,
        playlists,
        unavailable,
        aggregates: buildAggregates(videos),
        cancelled: true,
        playlistTotalResults,
      }
    }
    return {
      jobId,
      videos,
      videoSummaries: videos.map(buildVideoSummary),
      channels,
      playlists,
      unavailable,
      aggregates: buildAggregates(videos),
      cancelled: false,
      error: toServiceError(err),
    }
  }
}

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

const TIMEFRAME_MS: Record<string, number> = {
  hour: 60 * 60 * 1000,
  today: 24 * 60 * 60 * 1000,
  week: 7 * 24 * 60 * 60 * 1000,
  month: 30 * 24 * 60 * 60 * 1000,
  year: 365 * 24 * 60 * 60 * 1000,
}

export async function runSearch(
  params: SearchParams,
  onProgress: (progress: BulkProgress) => void,
  signal?: AbortSignal,
): Promise<SearchResult> {
  const jobId = `search-${Date.now()}`
  const emit = (phase: string, done: number, total: number, message: string) =>
    onProgress({ jobId, phase, done, total, message })

  const videos: JsonRecord[] = []
  try {
    checkCooldown('search', SEARCH_COOLDOWN_MS)
  } catch (err) {
    return {
      videos,
      videoSummaries: [],
      totalFound: 0,
      pagesUsed: 0,
      aggregates: emptyAggregates(),
      cancelled: false,
      error: toServiceError(err),
    }
  }

  try {
    const query: Record<string, string | number | undefined> = {
      part: 'id',
      maxResults: PAGE_SIZE,
      type: 'video',
      q: params.q,
      safeSearch: params.safeSearch,
      order: params.order,
      videoDuration: params.videoDuration,
    }
    if (params.timeframe !== 'any') {
      let dateFrom: Date
      let dateTo: Date
      if (params.timeframe === 'custom' && params.dateFrom && params.dateTo) {
        dateFrom = new Date(params.dateFrom)
        dateTo = new Date(params.dateTo)
      } else {
        dateTo = new Date()
        dateFrom = new Date(dateTo.getTime() - (TIMEFRAME_MS[params.timeframe] ?? 0))
      }
      query.publishedAfter = dateFrom.toISOString()
      query.publishedBefore = dateTo.toISOString()
    }
    if (params.relevanceLanguage && params.relevanceLanguage !== 'any') {
      query.relevanceLanguage = params.relevanceLanguage
    }
    if (params.live) query.eventType = 'live'
    if (params.cc) query.videoLicense = 'creativecommon'
    if (params.hq) query.videoDefinition = 'high'
    if (params.dimension3d) query.videoDimension = '3d'
    if (params.paidProduct) query.videoPaidProductPlacement = 'true'

    const maxPages = Math.min(MAX_SEARCH_PAGES, Math.max(1, params.maxPages))
    const videoIds: string[] = []
    let pageToken: string | undefined
    let pagesUsed = 0
    let totalFound = 0
    for (let page = 0; page < maxPages; page++) {
      signal?.throwIfAborted()
      emit('search', page, maxPages, `Searching page ${page + 1} of ${maxPages}…`)
      const res = await callApi('search', { ...query, pageToken }, { signal })
      pagesUsed = page + 1
      const pageInfo = res.pageInfo as { totalResults?: number } | undefined
      if (typeof pageInfo?.totalResults === 'number') totalFound = pageInfo.totalResults
      for (const item of (res.items ?? []) as JsonRecord[]) {
        const videoId = str(idx(['id', 'videoId'], item))
        if (videoId) videoIds.push(videoId)
      }
      pageToken = str(res.nextPageToken) ?? undefined
      if (!pageToken) break
    }

    const uniqueIds = [...new Set(videoIds)]
    if (uniqueIds.length > 0) {
      emit('videos', 0, uniqueIds.length, `Fetching ${uniqueIds.length} video(s)…`)
      let fetched = 0
      await fetchVideosBatched(uniqueIds, signal, (batch) => {
        videos.push(...batch)
        fetched += batch.length
        emit('videos', fetched, uniqueIds.length, `Fetched ${fetched} of ${uniqueIds.length} video(s)…`)
      })
    }

    emit('done', 1, 1, `Done — ${videos.length} video(s) from ${pagesUsed} search page(s).`)
    return {
      videos,
      videoSummaries: videos.map(buildVideoSummary),
      totalFound,
      pagesUsed,
      aggregates: buildAggregates(videos),
      cancelled: false,
    }
  } catch (err) {
    if (err instanceof Error && (err.name === 'AbortError' || signal?.aborted)) {
      return {
        videos,
        videoSummaries: videos.map(buildVideoSummary),
        totalFound: 0,
        pagesUsed: 0,
        aggregates: buildAggregates(videos),
        cancelled: true,
      }
    }
    return {
      videos,
      videoSummaries: videos.map(buildVideoSummary),
      totalFound: 0,
      pagesUsed: 0,
      aggregates: buildAggregates(videos),
      cancelled: false,
      error: toServiceError(err),
    }
  }
}
