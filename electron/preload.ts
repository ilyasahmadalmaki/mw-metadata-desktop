/**
 * Preload bridge — the ONLY code that touches both worlds.
 * Runs with contextIsolation on, nodeIntegration off, sandbox on.
 * Exposes a minimal, typed `window.mw` API via contextBridge and nothing else.
 * No Node APIs, no fs, no network, and no raw ipcRenderer reach the renderer.
 *
 * NOTE: this file is bundled to CommonJS by esbuild (see `build:electron`).
 * Electron loads preload scripts as CommonJS; an ESM preload fails silently
 * and leaves the app with no bridge, so do NOT compile it with tsc ESM output.
 */
import { contextBridge, ipcRenderer } from 'electron'
import type {
  ApiEndpoint,
  ApiExploreResult,
  AppInfo,
  AppSettings,
  BulkProgress,
  BulkResult,
  ChannelBlueprint,
  DnaSnapshot,
  DnaSnapshotResult,
  DnaSnapshotVideo,
  DnaVideoLimit,
  DnaCompareResult,
  DnaEvent,
  DnaEvolutionReport,
  DnaFeatureProfile,
  DownloadOptions,
  DownloadProgress,
  DownloaderInfo,
  DownloaderSearchEntry,
  ExportPayload,
  ExportResult,
  HistoryEntry,
  HistoryStats,
  ImportResult,
  MuseSendResult,
  MuseSendSource,
  MuseSentJob,
  MwApi,
  SearchParams,
  SearchResult,
  ServiceStatus,
  SingleResult,
  ThumbnailSetResult,
  VideoSummary,
  WaybackCapture,
} from '../shared/mwApi.js'

const api: MwApi = {
  ping: () => ipcRenderer.invoke('mw:ping') as Promise<string>,
  getInfo: () => ipcRenderer.invoke('mw:get-info') as Promise<AppInfo>,
  checkServiceStatus: () =>
    ipcRenderer.invoke('mw:check-service-status') as Promise<ServiceStatus>,
  getSettings: () => ipcRenderer.invoke('mw:get-settings') as Promise<AppSettings>,
  saveSettings: (patch: Partial<AppSettings>) =>
    ipcRenderer.invoke('mw:save-settings', patch) as Promise<AppSettings>,
  windowMinimize: () => ipcRenderer.invoke('mw:window-minimize') as Promise<void>,
  windowToggleMaximize: () =>
    ipcRenderer.invoke('mw:window-toggle-maximize') as Promise<void>,
  windowIsMaximized: () =>
    ipcRenderer.invoke('mw:window-is-maximized') as Promise<boolean>,
  windowClose: () => ipcRenderer.invoke('mw:window-close') as Promise<void>,
  onMaximizeChanged: (cb: (maximized: boolean) => void) => {
    const handler = (_event: unknown, maximized: boolean) => cb(maximized)
    ipcRenderer.on('mw:maximize-changed', handler)
    return () => {
      ipcRenderer.removeListener('mw:maximize-changed', handler)
    }
  },
  metadataLookup: (input: string) =>
    ipcRenderer.invoke('mw:metadata-lookup', input) as Promise<SingleResult>,
  metadataBulk: (
    jobId: string,
    lines: string[],
    options: { includeCreatedPlaylists: boolean },
  ) =>
    ipcRenderer.invoke('mw:metadata-bulk', jobId, lines, options) as Promise<BulkResult>,
  metadataBulkCancel: (jobId: string) =>
    ipcRenderer.invoke('mw:metadata-bulk-cancel', jobId) as Promise<boolean>,
  metadataSearch: (params: SearchParams) =>
    ipcRenderer.invoke('mw:metadata-search', params) as Promise<SearchResult>,
  metadataSearchCancel: () =>
    ipcRenderer.invoke('mw:metadata-search-cancel') as Promise<boolean>,
  onBulkProgress: (cb: (progress: BulkProgress) => void) => {
    const handler = (_event: unknown, progress: BulkProgress) => cb(progress)
    ipcRenderer.on('mw:bulk-progress', handler)
    return () => {
      ipcRenderer.removeListener('mw:bulk-progress', handler)
    }
  },
  historyList: (query = '', limit = 200) =>
    ipcRenderer.invoke('mw:history-list', query, limit) as Promise<HistoryEntry[]>,
  historyDelete: (id: number) => ipcRenderer.invoke('mw:history-delete', id) as Promise<boolean>,
  historyClear: () => ipcRenderer.invoke('mw:history-clear') as Promise<boolean>,
  historyStats: () => ipcRenderer.invoke('mw:history-stats') as Promise<HistoryStats>,
  exportData: (payload: ExportPayload) =>
    ipcRenderer.invoke('mw:export-data', payload) as Promise<ExportResult>,
  importData: () => ipcRenderer.invoke('mw:import-data') as Promise<ImportResult | null>,
  revealFile: (filePath: string) =>
    ipcRenderer.invoke('mw:reveal-file', filePath) as Promise<void>,
  apiExplore: (endpoint: ApiEndpoint, params: Record<string, string>) =>
    ipcRenderer.invoke('mw:api-explore', endpoint, params) as Promise<ApiExploreResult>,
  waybackForVideo: (videoId: string) =>
    ipcRenderer.invoke('mw:wayback-for-video', videoId) as Promise<WaybackCapture[]>,
  thumbnailVariants: (videoId: string) =>
    ipcRenderer.invoke('mw:thumbnail-variants', videoId) as Promise<ThumbnailSetResult>,
  thumbnailDownload: (videoId: string, variantKey: string) =>
    ipcRenderer.invoke('mw:thumbnail-download', videoId, variantKey) as Promise<string>,
  thumbnailDownloadAll: (videoId: string) =>
    ipcRenderer.invoke('mw:thumbnail-download-all', videoId) as Promise<{
      saved: string[]
      failed: string[]
    }>,
  museSend: (summary: VideoSummary, source: MuseSendSource) =>
    ipcRenderer.invoke('mw:muse-send', summary, source) as Promise<MuseSendResult>,
  museListJobs: () => ipcRenderer.invoke('mw:muse-list-jobs') as Promise<MuseSentJob[]>,
  musePollResults: () =>
    ipcRenderer.invoke('mw:muse-poll-results') as Promise<MuseSentJob[]>,
  museSendRevision: (parentJobId: string, note: string) =>
    ipcRenderer.invoke('mw:muse-send-revision', parentJobId, note) as Promise<MuseSendResult>,
  museDeleteJob: (jobId: string) =>
    ipcRenderer.invoke('mw:muse-delete-job', jobId) as Promise<boolean>,
  museSetLocked: (jobId: string, locked: boolean, lockedName?: string | null, settingsConfirmed?: boolean) =>
    ipcRenderer.invoke('mw:muse-set-locked', jobId, locked, lockedName, settingsConfirmed) as Promise<boolean>,
  museSendContinuation: (parentJobId: string, note: string) =>
    ipcRenderer.invoke('mw:muse-send-continuation', parentJobId, note) as Promise<MuseSendResult>,
  dnaTakeSnapshot: (jobId: string, channelInput: string, videoLimit: DnaVideoLimit) =>
    ipcRenderer.invoke(
      'mw:dna-take-snapshot',
      jobId,
      channelInput,
      videoLimit,
    ) as Promise<DnaSnapshotResult>,
  dnaTakeSnapshotCancel: (jobId: string) =>
    ipcRenderer.invoke('mw:dna-take-snapshot-cancel', jobId) as Promise<boolean>,
  dnaListSnapshots: (channelId: string) =>
    ipcRenderer.invoke('mw:dna-list-snapshots', channelId) as Promise<DnaSnapshot[]>,
  dnaGetSnapshot: (id: number) =>
    ipcRenderer.invoke('mw:dna-get-snapshot', id) as Promise<{
      snapshot: DnaSnapshot
      videos: DnaSnapshotVideo[]
    } | null>,
  dnaDeleteSnapshot: (id: number) =>
    ipcRenderer.invoke('mw:dna-delete-snapshot', id) as Promise<boolean>,
  dnaChannelLimit: (channelId: string) =>
    ipcRenderer.invoke('mw:dna-channel-limit', channelId) as Promise<DnaVideoLimit>,
  dnaCompare: (snapshotAId: number, snapshotBId: number) =>
    ipcRenderer.invoke('mw:dna-compare', snapshotAId, snapshotBId) as Promise<DnaCompareResult>,
  dnaListReports: (channelId: string) =>
    ipcRenderer.invoke('mw:dna-list-reports', channelId) as Promise<DnaEvolutionReport[]>,
  dnaGetReport: (id: number) =>
    ipcRenderer.invoke('mw:dna-get-report', id) as Promise<DnaEvolutionReport | null>,
  dnaDeleteReport: (id: number) =>
    ipcRenderer.invoke('mw:dna-delete-report', id) as Promise<boolean>,
  dnaSnapshotProfile: (snapshotId: number) =>
    ipcRenderer.invoke('mw:dna-snapshot-profile', snapshotId) as Promise<DnaFeatureProfile | null>,
  dnaListEvents: (channelId: string) =>
    ipcRenderer.invoke('mw:dna-list-events', channelId) as Promise<DnaEvent[]>,
  dnaBlueprint: (reportId: number) =>
    ipcRenderer.invoke('mw:dna-blueprint', reportId) as Promise<ChannelBlueprint | null>,
  downloadInfo: (url: string) =>
    ipcRenderer.invoke('mw:download-info', url) as Promise<DownloaderInfo>,
  downloadSearch: (query: string) =>
    ipcRenderer.invoke('mw:download-search', query) as Promise<DownloaderSearchEntry[]>,
  downloadStart: (jobId: string, url: string, options: DownloadOptions) =>
    ipcRenderer.invoke('mw:download-start', jobId, url, options) as Promise<string>,
  downloadCancel: (jobId: string) =>
    ipcRenderer.invoke('mw:download-cancel', jobId) as Promise<boolean>,
  onDownloadProgress: (cb: (progress: DownloadProgress) => void) => {
    const handler = (_event: unknown, progress: DownloadProgress) => cb(progress)
    ipcRenderer.on('mw:download-progress', handler)
    return () => {
      ipcRenderer.removeListener('mw:download-progress', handler)
    }
  },
}

contextBridge.exposeInMainWorld('mw', api)
