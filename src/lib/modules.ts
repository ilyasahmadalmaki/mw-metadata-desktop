import type { ModuleId } from '../../shared/mwApi'

export interface ModuleMeta {
  id: ModuleId
  label: string
  description: string
  /** Which phase delivers the working module. Shown honestly in empty states. */
  phase: string
}

export const MODULES: ModuleMeta[] = [
  { id: 'dashboard', label: 'Dashboard', description: 'Activity overview and quick access', phase: 'Phase 2' },
  { id: 'video', label: 'Video Scraper', description: 'Metadata for a single video', phase: 'Phase 3' },
  { id: 'channel', label: 'Channel Scraper', description: 'Metadata for a channel', phase: 'Phase 3' },
  { id: 'playlist', label: 'Playlist Scraper', description: 'Metadata for a playlist', phase: 'Phase 3' },
  { id: 'bulk', label: 'Bulk Scraper', description: 'Many URLs, playlists and channels at once', phase: 'Phase 3' },
  { id: 'search', label: 'Search Explorer', description: 'Find videos through YouTube search', phase: 'Phase 3' },
  { id: 'downloader', label: 'Downloader', description: 'Download videos and audio with yt-dlp', phase: 'Phase 12' },
  { id: 'muse-results', label: 'Hasil Muse', description: 'Blueprints from Muse — progress and results', phase: 'Phase 15' },
  { id: 'thumbnails', label: 'Thumbnail Explorer', description: 'Thumbnail variants, preview and download', phase: 'Phase 4' },
  { id: 'archive', label: 'Archive Explorer', description: 'Filmot and Wayback lookups for dead videos', phase: 'Phase 4' },
  { id: 'api', label: 'API Explorer', description: 'Inspect raw JSON responses', phase: 'Phase 4' },
  { id: 'history', label: 'History', description: 'Past lookups, stored locally', phase: 'Phase 4' },
  { id: 'dna', label: 'DNA Evolution Tracker', description: 'Snapshots, comparisons and evolution reports for a channel', phase: 'Phase 9' },
  { id: 'settings', label: 'Settings', description: 'Theme, export folder, service status', phase: 'Phase 2' },
]

export function moduleMeta(id: ModuleId): ModuleMeta {
  return MODULES.find((m) => m.id === id) ?? MODULES[0]
}
