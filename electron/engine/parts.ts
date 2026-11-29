/**
 * The original `partMap` from `js/youtube-metadata.js` — which API parts each
 * page requests, and the display title of each part. The DOM-coupled
 * `postProcess` renderers live in the React pages now; the part lists and
 * titles are preserved here verbatim.
 */
import type { PartStatus } from './types.js'

/** Normal page — single video (10 parts). */
export const VIDEO_PARTS: { part: string; title: string }[] = [
  { part: 'snippet', title: 'Snippet' },
  { part: 'statistics', title: 'Statistics' },
  { part: 'recordingDetails', title: 'Geolocation' },
  { part: 'status', title: 'Status' },
  { part: 'liveStreamingDetails', title: 'Livestream Details' },
  { part: 'localizations', title: 'Localizations' },
  { part: 'contentDetails', title: 'Content Details' },
  { part: 'paidProductPlacementDetails', title: 'Paid Promotion Details' },
  { part: 'player', title: 'Player Embed' },
  { part: 'topicDetails', title: 'Topic Details' },
]

/** Normal page — single channel (7 parts). The original requests `id` first. */
export const CHANNEL_PARTS: { part: string; title: string }[] = [
  { part: 'snippet', title: 'Snippet' },
  { part: 'statistics', title: 'Statistics' },
  { part: 'brandingSettings', title: 'Branding Settings' },
  { part: 'contentDetails', title: 'Content Details' },
  { part: 'localizations', title: 'Localizations' },
  { part: 'status', title: 'Status' },
  { part: 'topicDetails', title: 'Topic Details' },
]

/** Normal page — single playlist (4 parts). */
export const PLAYLIST_PARTS: { part: string; title: string }[] = [
  { part: 'snippet', title: 'Snippet' },
  { part: 'status', title: 'Status' },
  { part: 'localizations', title: 'Localizations' },
  { part: 'contentDetails', title: 'Content Details' },
]

/** Bulk/Search videos — 9 parts (no `player`, exactly like the original). */
export const BULK_VIDEO_PARTS =
  'snippet,statistics,recordingDetails,status,liveStreamingDetails,localizations,contentDetails,topicDetails,paidProductPlacementDetails'

export const BULK_CHANNEL_PARTS =
  'snippet,statistics,brandingSettings,contentDetails,localizations,status,topicDetails'

export const BULK_PLAYLIST_PARTS = 'snippet,status,localizations,contentDetails'

export const VIDEO_PARTS_PARAM = VIDEO_PARTS.map((p) => p.part).join(',')
export const CHANNEL_PARTS_PARAM = `id,${CHANNEL_PARTS.map((p) => p.part).join(',')}`
export const PLAYLIST_PARTS_PARAM = PLAYLIST_PARTS.map((p) => p.part).join(',')

/**
 * Per-part found/missing status for one returned item — the desktop equivalent
 * of the original's per-part sections plus "The X does not have Y" notes.
 */
export function partStatusFor(
  parts: { part: string; title: string }[],
  item: Record<string, unknown> | null,
): PartStatus[] {
  return parts.map(({ part, title }) => ({
    part,
    title,
    found: item !== null && Object.prototype.hasOwnProperty.call(item, part),
  }))
}
