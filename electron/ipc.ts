/**
 * Main-process IPC handlers + the small services Phase 2 needs:
 *  - app info
 *  - proxy service-status probe (Option A: author's proxy, no personal key)
 *  - settings persistence (JSON in the OS userData dir)
 *  - frameless window controls
 *
 * The renderer never sees Node, fs, or the network directly — everything
 * goes through the preload bridge (see preload.ts).
 */
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { waybackForVideo } from './engine/archive.js'
import { generateBlueprint } from './engine/blueprint.js'
import {
  cancelDownload,
  getVideoInfo,
  searchVideos,
  startDownload,
} from './engine/downloader.js'
import {
  downloadThumbnail,
  exportData,
  importDataFile,
  resolveExportDir,
  thumbnailVariants,
} from './engine/exporter.js'
import { clearHistory, deleteHistory, historyStats, listHistory, recordHistory } from './engine/history.js'
import {
  deleteDnaReport,
  deleteDnaSnapshot,
  deleteMuseJobThread,
  getDnaChannelLimit,
  getDnaReport,
  getDnaSnapshot,
  getDnaSnapshotVideos,
  getMuseJob,
  listDnaEvents,
  listDnaReports,
  listDnaSnapshots,
  listMuseJobs,
  listPendingMuseJobs,
  recordMuseJob,
  setMuseJobLocked,
  updateMuseJobResult,
} from './engine/history.js'
import { determineInput } from './engine/input.js'
import { lookupSingle, runBulk, runSearch } from './engine/services.js'
import { buildMuseContinuationJob, buildMuseJob, buildMuseRevisionJob, fetchMuseResult, sendMuseJob } from './engine/museSend.js'
import { compareDnaSnapshots, getDnaSnapshotProfile, takeDnaSnapshot } from './engine/snapshots.js'
import { callApi } from './engine/youtubeApi.js'
import type {
  ApiEndpoint,
  ApiExploreResult,
  BulkResult,
  ChannelBlueprint,
  DnaCompareResult,
  DnaEvent,
  DnaEvolutionReport,
  DnaFeatureProfile,
  DnaSnapshot,
  DnaSnapshotResult,
  DnaSnapshotVideo,
  DnaVideoLimit,
  DownloadOptions,
  DownloaderInfo,
  DownloaderSearchEntry,
  ExportPayload,
  ExportResult,
  ImportResult,
  MuseSendResult,
  MuseSendSource,
  MuseSentJob,
  SearchParams,
  SearchResult,
  SingleResult,
  ThumbnailSetResult,
  VideoSummary,
  WaybackCapture,
} from '../shared/mwApi.js'
import type { AppInfo, AppSettings, ServiceStatus } from '../shared/mwApi.js'
import { extractThumbnailBrief } from '../shared/blueprint.js'

/** Running bulk jobs by id, so the renderer can cancel them. */
const bulkJobs = new Map<string, AbortController>()
/** Running DNA snapshot jobs by id, so the renderer can cancel them. */
const dnaJobs = new Map<string, AbortController>()
/** The currently running search, if any (one search at a time, like the original). */
let searchJob: AbortController | null = null
/** Last API Explorer call, for a small 3 s guard that protects the proxy quota. */
let lastExploreAt = 0

const API_COST_UNITS: Record<ApiEndpoint, number> = {
  videos: 1,
  channels: 1,
  playlists: 1,
  playlistItems: 1,
  search: 100,
}

async function resolveVariants(videoId: string): Promise<ThumbnailSetResult> {
  const result = await lookupSingle(videoId)
  if (!result.found || result.kind !== 'video' || !result.item) {
    throw new Error(result.error?.message ?? 'Video not found.')
  }
  const snippet = (result.item.snippet ?? {}) as {
    thumbnails?: Record<string, { url?: string }>
  }
  const summary = result.summary as { id: string; title: string | null } | null
  return {
    videoId: summary?.id ?? videoId,
    title: summary?.title ?? null,
    variants: thumbnailVariants(videoId, snippet.thumbnails ?? {}),
  }
}

export const PROXY_BASE_URL = 'https://ytapi.apps.mattw.io/v3/'
const PROXY_PROBE_VIDEO_ID = 'dQw4w9WgXcQ'
const PROBE_TIMEOUT_MS = 8000

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  exportDir: '',
  bulkConcurrency: 2,
  proxyBaseUrl: PROXY_BASE_URL,
  museTelegramBotToken: '',
  museTelegramChatId: '',
  museBellWorkerUrl: '',
  museBellKey: '',
}

function settingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json')
}

async function loadSettings(): Promise<AppSettings> {
  try {
    const raw = await readFile(settingsPath(), 'utf-8')
    const parsed = JSON.parse(raw) as Partial<AppSettings>
    return { ...DEFAULT_SETTINGS, ...parsed, proxyBaseUrl: PROXY_BASE_URL }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

async function saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const current = await loadSettings()
  const next: AppSettings = { ...current }
  if (patch.theme === 'dark' || patch.theme === 'light') {
    next.theme = patch.theme
  }
  if (typeof patch.exportDir === 'string') {
    next.exportDir = patch.exportDir
  }
  if (typeof patch.bulkConcurrency === 'number' && Number.isFinite(patch.bulkConcurrency)) {
    next.bulkConcurrency = Math.min(5, Math.max(1, Math.round(patch.bulkConcurrency)))
  }
  // "Kirim ke Muse" (Phase 14): plain strings, trimmed. The token and bell
  // key live only in settings.json on this machine — never in logs/exports.
  if (typeof patch.museTelegramBotToken === 'string') {
    next.museTelegramBotToken = patch.museTelegramBotToken.trim()
  }
  if (typeof patch.museTelegramChatId === 'string') {
    next.museTelegramChatId = patch.museTelegramChatId.trim()
  }
  if (typeof patch.museBellWorkerUrl === 'string') {
    next.museBellWorkerUrl = patch.museBellWorkerUrl.trim().replace(/\/+$/, '')
  }
  if (typeof patch.museBellKey === 'string') {
    next.museBellKey = patch.museBellKey.trim()
  }
  // proxyBaseUrl is intentionally not user-editable in Phase 2 (Option A decision).
  next.proxyBaseUrl = PROXY_BASE_URL
  await mkdir(path.dirname(settingsPath()), { recursive: true })
  await writeFile(settingsPath(), JSON.stringify(next, null, 2), 'utf-8')
  return next
}

/** Probe the author's proxy with a real videos.list call. No key of our own. */
async function checkServiceStatus(): Promise<ServiceStatus> {
  const started = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
  try {
    const url =
      `${PROXY_BASE_URL}videos?part=id&id=${PROXY_PROBE_VIDEO_ID}` +
      `&key=foo1&quotaUser=mw-desktop-health`
    const res = await fetch(url, { signal: controller.signal })
    const latencyMs = Date.now() - started
    if (!res.ok) {
      return {
        state: 'offline',
        latencyMs,
        checkedAt: new Date().toISOString(),
        message: `Proxy answered HTTP ${res.status}`,
      }
    }
    const body = (await res.json()) as { items?: unknown[] }
    if (Array.isArray(body.items) && body.items.length > 0) {
      return {
        state: 'online',
        latencyMs,
        checkedAt: new Date().toISOString(),
        message: `Proxy OK (${latencyMs} ms)`,
      }
    }
    return {
      state: 'error',
      latencyMs,
      checkedAt: new Date().toISOString(),
      message: 'Proxy answered but returned no video data',
    }
  } catch (err) {
    const latencyMs = Date.now() - started
    const reason = err instanceof Error ? err.name : 'unknown error'
    return {
      state: 'offline',
      latencyMs,
      checkedAt: new Date().toISOString(),
      message: reason === 'AbortError' ? 'Proxy probe timed out' : `Proxy unreachable (${reason})`,
    }
  } finally {
    clearTimeout(timer)
  }
}

function getAppInfo(): AppInfo {
  return {
    name: 'BRINGAS METADATA',
    version: app.getVersion(),
    electron: process.versions.electron ?? '',
    chrome: process.versions.chrome ?? '',
    node: process.versions.node ?? '',
    platform: process.platform,
    userDataPath: app.getPath('userData'),
    documentsPath: app.getPath('documents'),
  }
}

export function registerIpc(win: BrowserWindow): void {
  ipcMain.handle('mw:ping', () => 'pong')

  ipcMain.handle('mw:get-info', () => getAppInfo())

  ipcMain.handle('mw:check-service-status', () => checkServiceStatus())

  ipcMain.handle('mw:get-settings', () => loadSettings())

  ipcMain.handle('mw:save-settings', (_event, patch: Partial<AppSettings>) => saveSettings(patch))

  ipcMain.handle('mw:window-minimize', () => {
    win.minimize()
  })

  ipcMain.handle('mw:window-toggle-maximize', () => {
    if (win.isMaximized()) {
      win.unmaximize()
    } else {
      win.maximize()
    }
  })

  ipcMain.handle('mw:window-is-maximized', () => win.isMaximized())

  ipcMain.handle('mw:window-close', () => {
    win.close()
  })

  ipcMain.handle('mw:metadata-lookup', async (_event, input: string): Promise<SingleResult> => {
    const result = await lookupSingle(input)
    // History must never break a lookup — record fire-and-forget.
    if (result.kind) {
      const summary = result.summary as { title?: string | null } | null
      void recordHistory({
        kind: result.kind,
        input,
        title: summary?.title ?? null,
        meta: { found: result.found },
      })
    }
    return result
  })

  ipcMain.handle(
    'mw:metadata-bulk',
    (
      _event,
      jobId: string,
      lines: string[],
      options: { includeCreatedPlaylists: boolean },
    ): Promise<BulkResult> => {
      const controller = new AbortController()
      bulkJobs.set(jobId, controller)
      return runBulk(
        jobId,
        lines,
        options,
        (progress) => {
          win.webContents.send('mw:bulk-progress', progress)
        },
        controller.signal,
      )
        .then((result) => {
          void recordHistory({
            kind: 'bulk',
            input: lines.filter((l) => l.trim()).slice(0, 3).join(' | '),
            title: `${result.videoSummaries.length} video(s)`,
            meta: {
              videos: result.videoSummaries.length,
              channels: result.channels.length,
              playlists: result.playlists.length,
              unavailable: result.unavailable.length,
              cancelled: result.cancelled,
            },
          })
          return result
        })
        .finally(() => {
          bulkJobs.delete(jobId)
        })
    },
  )

  ipcMain.handle('mw:metadata-bulk-cancel', (_event, jobId: string) => {
    const controller = bulkJobs.get(jobId)
    if (!controller) return false
    controller.abort()
    bulkJobs.delete(jobId)
    return true
  })

  /* ---------------- DNA Evolution Tracker (Phase 2, Stage 7a) ---------------- */
  ipcMain.handle(
    'mw:dna-take-snapshot',
    async (
      _event,
      jobId: string,
      channelInput: string,
      videoLimit: DnaVideoLimit,
    ): Promise<DnaSnapshotResult> => {
      const controller = new AbortController()
      dnaJobs.set(jobId, controller)
      try {
        return await takeDnaSnapshot(
          jobId,
          channelInput,
          videoLimit,
          (progress) => {
            win.webContents.send('mw:bulk-progress', progress)
          },
          controller.signal,
        )
      } finally {
        dnaJobs.delete(jobId)
      }
    },
  )

  ipcMain.handle('mw:dna-take-snapshot-cancel', (_event, jobId: string) => {
    const controller = dnaJobs.get(jobId)
    if (!controller) return false
    controller.abort()
    dnaJobs.delete(jobId)
    return true
  })

  ipcMain.handle('mw:dna-list-snapshots', (_event, channelId: string): Promise<DnaSnapshot[]> => {
    return listDnaSnapshots(channelId)
  })

  ipcMain.handle(
    'mw:dna-get-snapshot',
    async (
      _event,
      id: number,
    ): Promise<{ snapshot: DnaSnapshot; videos: DnaSnapshotVideo[] } | null> => {
      const snapshot = await getDnaSnapshot(id)
      if (!snapshot) return null
      const videos = await getDnaSnapshotVideos(id)
      return { snapshot, videos }
    },
  )

  ipcMain.handle('mw:dna-delete-snapshot', (_event, id: number): Promise<boolean> => {
    return deleteDnaSnapshot(id)
  })

  ipcMain.handle('mw:dna-channel-limit', (_event, channelId: string): Promise<DnaVideoLimit> => {
    return getDnaChannelLimit(channelId)
  })

  ipcMain.handle(
    'mw:dna-compare',
    (_event, snapshotAId: number, snapshotBId: number): Promise<DnaCompareResult> => {
      return compareDnaSnapshots(snapshotAId, snapshotBId)
    },
  )

  ipcMain.handle(
    'mw:dna-list-reports',
    (_event, channelId: string): Promise<DnaEvolutionReport[]> => {
      return listDnaReports(channelId)
    },
  )

  ipcMain.handle('mw:dna-get-report', (_event, id: number): Promise<DnaEvolutionReport | null> => {
    return getDnaReport(id)
  })

  ipcMain.handle('mw:dna-delete-report', (_event, id: number): Promise<boolean> => {
    return deleteDnaReport(id)
  })

  ipcMain.handle(
    'mw:dna-snapshot-profile',
    (_event, snapshotId: number): Promise<DnaFeatureProfile | null> => {
      return getDnaSnapshotProfile(snapshotId)
    },
  )

  ipcMain.handle('mw:dna-list-events', (_event, channelId: string): Promise<DnaEvent[]> => {
    return listDnaEvents(channelId)
  })

  ipcMain.handle(
    'mw:dna-blueprint',
    async (_event, reportId: number): Promise<ChannelBlueprint | null> => {
      const report = await getDnaReport(reportId)
      return report ? generateBlueprint(report) : null
    },
  )

  /* ---------------- YouTube Downloader (Phase 12) ---------------- */
  ipcMain.handle(
    'mw:download-info',
    (_event, url: string): Promise<DownloaderInfo> => getVideoInfo(url),
  )

  ipcMain.handle(
    'mw:download-search',
    (_event, query: string): Promise<DownloaderSearchEntry[]> => searchVideos(query, 5),
  )

  ipcMain.handle(
    'mw:download-start',
    (_event, jobId: string, url: string, options: DownloadOptions): Promise<string> =>
      startDownload({
        jobId,
        url,
        options,
        onProgress: (progress) => {
          win.webContents.send('mw:download-progress', progress)
        },
      }),
  )

  ipcMain.handle('mw:download-cancel', (_event, jobId: string): Promise<boolean> => {
    return Promise.resolve(cancelDownload(jobId))
  })

  ipcMain.handle('mw:metadata-search', (_event, params: SearchParams): Promise<SearchResult> => {
    // One search at a time: a new search cancels the previous one.
    if (searchJob) searchJob.abort()
    const controller = new AbortController()
    searchJob = controller
    return runSearch(params, (progress) => {
      win.webContents.send('mw:bulk-progress', progress)
    }, controller.signal)
      .then((result) => {
        void recordHistory({
          kind: 'search',
          input: params.q,
          title: `${result.videoSummaries.length} video(s)`,
          meta: {
            videos: result.videoSummaries.length,
            channels: 0,
            playlists: 0,
            totalFound: result.totalFound,
            pagesUsed: result.pagesUsed,
            cancelled: result.cancelled,
          },
        })
        return result
      })
      .finally(() => {
        if (searchJob === controller) searchJob = null
      })
  })

  ipcMain.handle('mw:metadata-search-cancel', () => {
    if (!searchJob) return false
    searchJob.abort()
    searchJob = null
    return true
  })

  ipcMain.handle('mw:history-list', (_event, query = '', limit = 200) =>
    listHistory(query, limit),
  )
  ipcMain.handle('mw:history-delete', (_event, id: number) => deleteHistory(id))
  ipcMain.handle('mw:history-clear', () => clearHistory())
  ipcMain.handle('mw:history-stats', () => historyStats())

  ipcMain.handle('mw:export-data', async (_event, payload: ExportPayload): Promise<ExportResult> => {
    const settings = await loadSettings()
    return exportData(payload, resolveExportDir(settings.exportDir))
  })

  ipcMain.handle('mw:import-data', async (): Promise<ImportResult | null> => {
    const picked = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [
        { name: 'BRINGAS METADATA exports', extensions: ['zip', 'json', 'txt', 'csv'] },
        { name: 'All files', extensions: ['*'] },
      ],
    })
    if (picked.canceled || picked.filePaths.length === 0) return null
    return importDataFile(picked.filePaths[0])
  })

  ipcMain.handle('mw:reveal-file', (_event, filePath: string) => {
    shell.showItemInFolder(filePath)
  })

  ipcMain.handle(
    'mw:api-explore',
    async (_event, endpoint: ApiEndpoint, params: Record<string, string>): Promise<ApiExploreResult> => {
      if (!(endpoint in API_COST_UNITS)) {
        throw new Error(`Unknown endpoint: ${endpoint}`)
      }
      const now = Date.now()
      if (now - lastExploreAt < 3000) {
        throw new Error('Please wait a few seconds between API Explorer calls.')
      }
      lastExploreAt = now
      const raw = await callApi(endpoint, params)
      return { endpoint, costUnits: API_COST_UNITS[endpoint], raw }
    },
  )

  ipcMain.handle('mw:wayback-for-video', (_event, input: string): Promise<WaybackCapture[]> => {
    const parsed = determineInput(input.trim())
    if (parsed.type !== 'video_id' || !parsed.value) {
      throw new Error('Enter a YouTube video URL or ID to look up its archive captures.')
    }
    return waybackForVideo(parsed.value)
  })

  ipcMain.handle('mw:thumbnail-variants', (_event, input: string) => {
    const parsed = determineInput(input.trim())
    if (parsed.type !== 'video_id' || !parsed.value) {
      throw new Error('Enter a YouTube video URL or ID to list its thumbnails.')
    }
    return resolveVariants(parsed.value)
  })

  ipcMain.handle('mw:thumbnail-download', async (_event, input: string, variantKey: string) => {
    const parsed = determineInput(input.trim())
    if (parsed.type !== 'video_id' || !parsed.value) {
      throw new Error('Enter a YouTube video URL or ID first.')
    }
    const videoId = parsed.value
    const { variants } = await resolveVariants(videoId)
    const variant = variants.find((v) => v.key === variantKey)
    if (!variant) throw new Error(`Unknown thumbnail variant: ${variantKey}`)
    const settings = await loadSettings()
    const exportDir = resolveExportDir(settings.exportDir)
    return downloadThumbnail(variant.url, exportDir, `${videoId}-${variantKey}.jpg`)
  })

  ipcMain.handle(
    'mw:thumbnail-download-all',
    async (_event, input: string): Promise<{ saved: string[]; failed: string[] }> => {
      const parsed = determineInput(input.trim())
      if (parsed.type !== 'video_id' || !parsed.value) {
        throw new Error('Enter a YouTube video URL or ID first.')
      }
      const videoId = parsed.value
      const { variants } = await resolveVariants(videoId)
      const settings = await loadSettings()
      const exportDir = resolveExportDir(settings.exportDir)
      const saved: string[] = []
      const failed: string[] = []
      for (const variant of variants) {
        try {
          saved.push(
            await downloadThumbnail(variant.url, exportDir, `${videoId}-${variant.key}.jpg`),
          )
        } catch {
          failed.push(variant.key)
        }
      }
      return { saved, failed }
    },
  )

  /* ---------------- "Kirim ke Muse" (Phase 14 + 15) ---------------- */
  ipcMain.handle(
    'mw:muse-send',
    async (_event, summary: VideoSummary, source: MuseSendSource): Promise<MuseSendResult> => {
      const settings = await loadSettings()
      const now = new Date().toISOString()
      const job = buildMuseJob(summary, {
        appVersion: app.getVersion(),
        source,
        resultToken: randomUUID(),
      })
      const result = await sendMuseJob(job, {
        botToken: settings.museTelegramBotToken?.trim() ?? '',
        chatId: settings.museTelegramChatId?.trim() ?? '',
        workerUrl: settings.museBellWorkerUrl?.trim() ?? '',
        bellKey: settings.museBellKey?.trim() ?? '',
      })
      // Phase 15: record the send locally so the Hasil Muse tab can follow
      // it. The bell ringing is what matters — a Telegram failure still
      // leaves the job pending (Muse reads it from the bell). A bell
      // failure records as failed: no result will ever come for it.
      try {
        await recordMuseJob({
          jobId: job.jobId,
          videoId: summary.id,
          title: summary.title ?? null,
          channelTitle: summary.channelTitle ?? null,
          source,
          kind: 'job',
          parentJobId: null,
          revisionNote: null,
          status: result.worker === 'sent' ? 'pending' : 'failed',
          blueprint: null,
          error: result.worker === 'sent' ? null : (result.error ?? 'Send failed.'),
          locked: false,
          lockedName: null,
          settingsConfirmed: false,
          createdAt: now,
          updatedAt: now,
        })
      } catch {
        // The local record must never break the send's own result.
      }
      return result
    },
  )

  ipcMain.handle('mw:muse-list-jobs', async (): Promise<MuseSentJob[]> => {
    return listMuseJobs()
  })

  ipcMain.handle('mw:muse-poll-results', async (): Promise<MuseSentJob[]> => {
    const settings = await loadSettings()
    const workerUrl = settings.museBellWorkerUrl?.trim() ?? ''
    if (!workerUrl) return listMuseJobs()
    const pending = await listPendingMuseJobs()
    for (const job of pending) {
      try {
        const found = await fetchMuseResult(workerUrl, job.jobId)
        if (!found) continue
        await updateMuseJobResult(job.jobId, {
          status: found.status,
          blueprint: found.blueprint,
          error: found.error,
          updatedAt: found.updatedAt,
        })
      } catch {
        // Best-effort per job: a failed fetch just retries next round.
      }
    }
    return listMuseJobs()
  })

  ipcMain.handle(
    'mw:muse-send-revision',
    async (_event, parentJobId: string, note: string): Promise<MuseSendResult> => {
      const parent = await getMuseJob(parentJobId)
      if (!parent || parent.kind !== 'job') {
        return {
          ok: false,
          jobId: '',
          worker: 'failed',
          telegram: 'skipped',
          error: 'The original job was not found — it may have been sent before this version.',
        }
      }
      const settings = await loadSettings()
      const now = new Date().toISOString()
      const job = buildMuseRevisionJob(parent, note.trim(), {
        appVersion: app.getVersion(),
        resultToken: randomUUID(),
      })
      const result = await sendMuseJob(job, {
        botToken: settings.museTelegramBotToken?.trim() ?? '',
        chatId: settings.museTelegramChatId?.trim() ?? '',
        workerUrl: settings.museBellWorkerUrl?.trim() ?? '',
        bellKey: settings.museBellKey?.trim() ?? '',
      })
      try {
        await recordMuseJob({
          jobId: job.jobId,
          videoId: parent.videoId,
          title: parent.title,
          channelTitle: parent.channelTitle,
          source: 'muse-results',
          kind: 'revision',
          parentJobId: parent.jobId,
          revisionNote: note.trim(),
          status: result.worker === 'sent' ? 'pending' : 'failed',
          blueprint: null,
          error: result.worker === 'sent' ? null : (result.error ?? 'Send failed.'),
          locked: false,
          lockedName: null,
          settingsConfirmed: false,
          createdAt: now,
          updatedAt: now,
        })
      } catch {
        // See mw:muse-send: the local record never breaks the send result.
      }
      return result
    },
  )

  ipcMain.handle('mw:muse-delete-job', async (_event, jobId: string): Promise<boolean> => {
    return deleteMuseJobThread(jobId)
  })

  ipcMain.handle(
    'mw:muse-set-locked',
    async (
      _event,
      jobId: string,
      locked: boolean,
      lockedName?: string | null,
      settingsConfirmed?: boolean,
    ): Promise<boolean> => {
      // Phase 17: locking runs the checklist — a name AND the Studio
      // settings tick are both required. Throw (rather than return
      // false) so the renderer can show the exact reason.
      if (locked && (!lockedName?.trim() || !settingsConfirmed)) {
        throw new Error(
          'Pilih nama channel dan konfirmasi setting YT Studio dulu sebelum mengunci.',
        )
      }
      return setMuseJobLocked(jobId, locked, lockedName, settingsConfirmed)
    },
  )

  ipcMain.handle(
    'mw:muse-send-continuation',
    async (_event, parentJobId: string, note: string): Promise<MuseSendResult> => {
      const parent = await getMuseJob(parentJobId)
      if (!parent || parent.kind !== 'job') {
        return {
          ok: false,
          jobId: '',
          worker: 'failed',
          telegram: 'skipped',
          error: 'The original job was not found — it may have been sent before this version.',
        }
      }
      if (!parent.locked) {
        return {
          ok: false,
          jobId: '',
          worker: 'failed',
          telegram: 'skipped',
          error: 'Lock the blueprint first — continuations only run on a locked blueprint.',
        }
      }
      // Phase 17: threads locked before v0.17.0 have no locked name —
      // recipes need one. One-time fix: unlock, run the checklist,
      // lock again.
      if (!parent.lockedName) {
        return {
          ok: false,
          jobId: '',
          worker: 'failed',
          telegram: 'skipped',
          error:
            'Blueprint ini dikunci sebelum ada ceklis nama — buka kunci, pilih nama channel + konfirmasi setting, lalu kunci lagi.',
        }
      }
      const settings = await loadSettings()
      const now = new Date().toISOString()
      // Phase 17: earlier recipes' thumbnail briefs travel in the job
      // so Muse keeps the next thumbnail different. Recipes are
      // numbered from 1 in created order; a recipe without a Thumbnail
      // section (pre-Phase 17) simply has no brief to carry.
      const previousThumbnails = (await listMuseJobs())
        .filter((j) => j.kind === 'continuation' && j.parentJobId === parent.jobId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map((j, i) => ({
          videoNo: i + 1,
          brief: j.blueprint ? extractThumbnailBrief(j.blueprint) : null,
        }))
        .filter((t): t is { videoNo: number; brief: string } => t.brief !== null)
      const job = buildMuseContinuationJob(parent, note.trim(), {
        appVersion: app.getVersion(),
        resultToken: randomUUID(),
        lockedName: parent.lockedName,
        previousThumbnails,
      })
      const result = await sendMuseJob(job, {
        botToken: settings.museTelegramBotToken?.trim() ?? '',
        chatId: settings.museTelegramChatId?.trim() ?? '',
        workerUrl: settings.museBellWorkerUrl?.trim() ?? '',
        bellKey: settings.museBellKey?.trim() ?? '',
      })
      try {
        await recordMuseJob({
          jobId: job.jobId,
          videoId: parent.videoId,
          title: parent.title,
          channelTitle: parent.channelTitle,
          source: 'muse-results',
          kind: 'continuation',
          parentJobId: parent.jobId,
          revisionNote: note.trim(),
          status: result.worker === 'sent' ? 'pending' : 'failed',
          blueprint: null,
          error: result.worker === 'sent' ? null : (result.error ?? 'Send failed.'),
          locked: false,
          lockedName: null,
          settingsConfirmed: false,
          createdAt: now,
          updatedAt: now,
        })
      } catch {
        // See mw:muse-send: the local record never breaks the send result.
      }
      return result
    },
  )

  win.on('maximize', () => {
    win.webContents.send('mw:maximize-changed', true)
  })
  win.on('unmaximize', () => {
    win.webContents.send('mw:maximize-changed', false)
  })
}
