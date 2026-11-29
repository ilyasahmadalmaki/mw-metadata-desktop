/**
 * Shared IPC contract between Electron main, the preload bridge, and the
 * React renderer. Single source of truth — both tsconfigs include this file.
 *
 * Phase 2 surface: app info, proxy service status, settings, window controls.
 * Phase 3 surface: metadata lookups (video/channel/playlist), bulk jobs with
 * progress + cancel, and search.
 */
import type {
  BulkProgress,
  BulkResult,
  ChannelBlueprint,
  DnaCompareResult,
  DnaEvent,
  DnaEvolutionReport,
  DnaSnapshot,
  DnaSnapshotResult,
  DnaSnapshotVideo,
  DnaVideoLimit,
  SearchParams,
  SearchResult,
  SingleResult,
} from '../electron/engine/types.js'
import type { DnaFeatureProfile } from '../electron/engine/dna.js'
import type {
  DownloadOptions,
  DownloadProgress,
  DownloaderInfo,
  DownloaderSearchEntry,
} from '../electron/engine/downloader.js'
import type { ExportPayload, ExportResult, ImportResult } from '../electron/engine/exporter.js'
import type { HistoryEntry, HistoryStats } from '../electron/engine/history.js'
import type { WaybackCapture } from '../electron/engine/archive.js'
import type { ThumbnailVariant } from '../electron/engine/exporter.js'

export type {
  Aggregates,
  BulkProgress,
  BulkResult,
  ChannelBlueprint,
  ChannelSummary,
  DnaCompareResult,
  DnaEvent,
  DnaEvolutionReport,
  DnaFindingClass,
  DnaReportSection,
  DnaSnapshot,
  DnaSnapshotResult,
  DnaSnapshotVideo,
  DnaVideoLimit,
  JsonRecord,
  LocalizationEntry,
  PartStatus,
  PlaylistSummary,
  SearchParams,
  SearchResult,
  ServiceError,
  SingleResult,
  ThumbnailSet,
  VideoSummary,
} from '../electron/engine/types.js'
export type { DnaFeatureProfile } from '../electron/engine/dna.js'
export type {
  DownloadOptions,
  DownloadOutputFormat,
  DownloadProgress,
  DownloadStatus,
  DownloaderFormat,
  DownloaderInfo,
  DownloaderSearchEntry,
} from '../electron/engine/downloader.js'
export type { HistoryEntry, HistoryKind, HistoryStats } from '../electron/engine/history.js'
export type {
  ExportPayload,
  ExportResult,
  ImportResult,
  ThumbnailVariant,
} from '../electron/engine/exporter.js'
export type { WaybackCapture } from '../electron/engine/archive.js'

export type ApiEndpoint = 'videos' | 'channels' | 'playlists' | 'playlistItems' | 'search'

export interface ApiExploreResult {
  endpoint: ApiEndpoint
  costUnits: number
  raw: unknown
}

export interface ThumbnailSetResult {
  videoId: string
  title: string | null
  variants: ThumbnailVariant[]
}

export type ThemeMode = 'dark' | 'light'

export type ServiceState = 'online' | 'offline' | 'checking' | 'error'

export interface ServiceStatus {
  state: ServiceState
  /** Round-trip time of the probe in ms, null when the probe never completed. */
  latencyMs: number | null
  /** ISO timestamp of the check, null when never checked. */
  checkedAt: string | null
  message: string
}

export interface AppInfo {
  name: string
  version: string
  electron: string
  chrome: string
  node: string
  platform: string
  userDataPath: string
  documentsPath: string
}

export interface AppSettings {
  theme: ThemeMode
  /** Export directory. Empty string = app default (Documents/MW Metadata Desktop). */
  exportDir: string
  /** Bulk concurrency, 1-5. Enforced by the Phase 3 pipeline. */
  bulkConcurrency: number
  /** Read-only in the UI for now (Phase 1 decision: Option A, author's proxy). */
  proxyBaseUrl: string
}

export type ModuleId =
  | 'dashboard'
  | 'video'
  | 'channel'
  | 'playlist'
  | 'bulk'
  | 'search'
  | 'thumbnails'
  | 'archive'
  | 'api'
  | 'history'
  | 'dna'
  | 'downloader'
  | 'settings'

export interface MwApi {
  ping(): Promise<string>
  getInfo(): Promise<AppInfo>
  checkServiceStatus(): Promise<ServiceStatus>
  getSettings(): Promise<AppSettings>
  saveSettings(patch: Partial<AppSettings>): Promise<AppSettings>
  windowMinimize(): Promise<void>
  windowToggleMaximize(): Promise<void>
  windowIsMaximized(): Promise<boolean>
  windowClose(): Promise<void>
  /** Subscribe to maximize/restore changes. Returns an unsubscribe function. */
  onMaximizeChanged(cb: (maximized: boolean) => void): () => void
  /** Single video / channel / playlist lookup (Normal page). */
  metadataLookup(input: string): Promise<SingleResult>
  /** Bulk job. Progress arrives via onBulkProgress; result resolves at the end. */
  metadataBulk(
    jobId: string,
    lines: string[],
    options: { includeCreatedPlaylists: boolean },
  ): Promise<BulkResult>
  /** Cancel a running bulk job. Returns true when a job was cancelled. */
  metadataBulkCancel(jobId: string): Promise<boolean>
  /** Search (max 5 pages x 50). Progress arrives via onBulkProgress. */
  metadataSearch(params: SearchParams): Promise<SearchResult>
  /** Cancel the running search, if any. */
  metadataSearchCancel(): Promise<boolean>
  /** Subscribe to bulk/search progress events. Returns an unsubscribe function. */
  onBulkProgress(cb: (progress: BulkProgress) => void): () => void
  /** DNA Evolution Tracker (Phase 2): take a snapshot of a channel. Progress arrives via onBulkProgress; result resolves at the end. */
  dnaTakeSnapshot(
    jobId: string,
    channelInput: string,
    videoLimit: DnaVideoLimit,
  ): Promise<DnaSnapshotResult>
  /** Cancel a running snapshot. Returns true when a job was cancelled. */
  dnaTakeSnapshotCancel(jobId: string): Promise<boolean>
  /** Snapshots for one channel, newest first. */
  dnaListSnapshots(channelId: string): Promise<DnaSnapshot[]>
  /** One snapshot with its stored video rows, or null. */
  dnaGetSnapshot(
    id: number,
  ): Promise<{ snapshot: DnaSnapshot; videos: DnaSnapshotVideo[] } | null>
  /** Delete a snapshot and everything tied to it. */
  dnaDeleteSnapshot(id: number): Promise<boolean>
  /** The channel's saved snapshot video limit ('500' when never set). */
  dnaChannelLimit(channelId: string): Promise<DnaVideoLimit>
  /** Compare two snapshots of one channel and store the evolution report. Deterministic: comparing the same pair again returns the stored report. */
  dnaCompare(snapshotAId: number, snapshotBId: number): Promise<DnaCompareResult>
  /** Stored evolution reports for one channel, newest first. */
  dnaListReports(channelId: string): Promise<DnaEvolutionReport[]>
  /** One stored report, or null. */
  dnaGetReport(id: number): Promise<DnaEvolutionReport | null>
  /** Delete a stored report (its events stay, attached to the snapshot). */
  dnaDeleteReport(id: number): Promise<boolean>
  /** One snapshot's feature profile for the tracker dashboard, or null. */
  dnaSnapshotProfile(snapshotId: number): Promise<DnaFeatureProfile | null>
  /** Detected shift events for one channel, newest first. */
  dnaListEvents(channelId: string): Promise<DnaEvent[]>
  /** Channel Blueprint for a stored evolution report (wizard steps + Markdown doc), or null. Generated on demand — never stored. */
  dnaBlueprint(reportId: number): Promise<ChannelBlueprint | null>
  /** YouTube Downloader (Phase 12): fetch a video's info + format list (no download). */
  downloadInfo(url: string): Promise<DownloaderInfo>
  /** YouTube Downloader: in-app search via yt-dlp (no API quota). */
  downloadSearch(query: string): Promise<DownloaderSearchEntry[]>
  /** YouTube Downloader: start a download job. Progress arrives via onDownloadProgress; resolves with the saved file path. */
  downloadStart(jobId: string, url: string, options: DownloadOptions): Promise<string>
  /** YouTube Downloader: cancel a running download job. Returns true when a job was running. */
  downloadCancel(jobId: string): Promise<boolean>
  /** Subscribe to download progress events. Returns an unsubscribe function. */
  onDownloadProgress(cb: (progress: DownloadProgress) => void): () => void
  /** History (SQLite): list, delete one entry, clear all, counts. */
  historyList(query?: string, limit?: number): Promise<HistoryEntry[]>
  historyDelete(id: number): Promise<boolean>
  historyClear(): Promise<boolean>
  historyStats(): Promise<HistoryStats>
  /** Export the given data as JSON/CSV files + a ZIP in the export directory. */
  exportData(payload: ExportPayload): Promise<ExportResult>
  /** Pick a previously exported file and return the inputs it contains. */
  importData(): Promise<ImportResult | null>
  /** Reveal a file in the OS file manager. */
  revealFile(filePath: string): Promise<void>
  /** Raw API call through the proxy (whitelisted endpoints only). */
  apiExplore(endpoint: ApiEndpoint, params: Record<string, string>): Promise<ApiExploreResult>
  /** Wayback Machine captures for a video's watch page and thumbnails. */
  waybackForVideo(videoId: string): Promise<WaybackCapture[]>
  /** All thumbnail variants for a video (API set + URL-pattern set). */
  thumbnailVariants(videoId: string): Promise<ThumbnailSetResult>
  /** Download one thumbnail variant into the export directory. Returns the saved path. */
  thumbnailDownload(videoId: string, variantKey: string): Promise<string>
  /** Download every variant. Returns saved paths and failed keys. */
  thumbnailDownloadAll(videoId: string): Promise<{ saved: string[]; failed: string[] }>
}

declare global {
  interface Window {
    mw: MwApi
  }
}
