/**
 * Import/export — the desktop equivalent of the original's ZIP export/import.
 *
 * Export mirrors the original Bulk ZIP layout: `videos.json`, `channels.json`,
 * `playlists.json`, `unavailable.json`, plus one CSV per non-empty table, and
 * a `.zip` holding the same files. Everything lands in the configured export
 * directory (Settings → Export directory, default `Documents/MW Metadata Desktop`).
 *
 * Import reads a previously exported `.zip` / `.json` / `.txt` / `.csv` and
 * returns the video/playlist/channel inputs it contains, for the Bulk page.
 */
import { app } from 'electron'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import JSZip from 'jszip'
import { safeFileName } from './input.js'
import type { JsonRecord } from './types.js'

export interface ExportPayload {
  /** File-name stem, e.g. "video-dQw4w9WgXcQ" or "bulk-2026-11-29". */
  label: string
  videos: JsonRecord[]
  channels: JsonRecord[]
  playlists: JsonRecord[]
  unavailable: string[]
  /** Extra single-item file (e.g. the raw Normal-page response). */
  raw?: { name: string; data: unknown }
}

export interface ExportResult {
  dir: string
  zipPath: string | null
  files: string[]
}

function csvEscape(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function videosCsv(videos: JsonRecord[]): string {
  const header = ['id', 'title', 'channelTitle', 'publishedAt', 'duration', 'viewCount', 'likeCount', 'commentCount', 'categoryId', 'tags', 'url']
  const rows = videos.map((v) => {
    const snippet = (v.snippet ?? {}) as JsonRecord
    const statistics = (v.statistics ?? {}) as JsonRecord
    const contentDetails = (v.contentDetails ?? {}) as JsonRecord
    const id = String(v.id ?? '')
    return [
      id,
      snippet.title,
      snippet.channelTitle,
      snippet.publishedAt,
      contentDetails.duration,
      statistics.viewCount,
      statistics.likeCount,
      statistics.commentCount,
      snippet.categoryId,
      Array.isArray(snippet.tags) ? (snippet.tags as string[]).join('; ') : '',
      `https://youtu.be/${id}`,
    ]
      .map(csvEscape)
      .join(',')
  })
  return [header.join(','), ...rows].join('\n')
}

function channelsCsv(channels: JsonRecord[]): string {
  const header = ['id', 'title', 'customUrl', 'publishedAt', 'subscriberCount', 'videoCount', 'viewCount', 'url']
  const rows = channels.map((c) => {
    const snippet = (c.snippet ?? {}) as JsonRecord
    const statistics = (c.statistics ?? {}) as JsonRecord
    const id = String(c.id ?? '')
    return [
      id,
      snippet.title,
      snippet.customUrl,
      snippet.publishedAt,
      statistics.subscriberCount,
      statistics.videoCount,
      statistics.viewCount,
      `https://www.youtube.com/channel/${id}`,
    ]
      .map(csvEscape)
      .join(',')
  })
  return [header.join(','), ...rows].join('\n')
}

function playlistsCsv(playlists: JsonRecord[]): string {
  const header = ['id', 'title', 'channelTitle', 'publishedAt', 'itemCount', 'url']
  const rows = playlists.map((p) => {
    const snippet = (p.snippet ?? {}) as JsonRecord
    const contentDetails = (p.contentDetails ?? {}) as JsonRecord
    const id = String(p.id ?? '')
    return [
      id,
      snippet.title,
      snippet.channelTitle,
      snippet.publishedAt,
      contentDetails.itemCount,
      `https://www.youtube.com/playlist?list=${id}`,
    ]
      .map(csvEscape)
      .join(',')
  })
  return [header.join(','), ...rows].join('\n')
}

export function defaultExportDir(): string {
  return path.join(app.getPath('documents'), 'MW Metadata Desktop')
}

export function resolveExportDir(configured: string): string {
  return configured.trim() ? configured.trim() : defaultExportDir()
}

export async function exportData(
  payload: ExportPayload,
  exportDir: string,
): Promise<ExportResult> {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const folderName = safeFileName(`${payload.label}-${stamp}`)
  const dir = path.join(exportDir, folderName)
  await mkdir(dir, { recursive: true })

  const files: string[] = []
  const writeJson = async (name: string, data: unknown) => {
    const filePath = path.join(dir, name)
    await writeFile(filePath, JSON.stringify(data, null, 2), 'utf-8')
    files.push(filePath)
  }
  const writeText = async (name: string, text: string) => {
    const filePath = path.join(dir, name)
    await writeFile(filePath, text, 'utf-8')
    files.push(filePath)
  }

  await writeJson('videos.json', payload.videos)
  await writeJson('channels.json', payload.channels)
  await writeJson('playlists.json', payload.playlists)
  await writeJson('unavailable.json', payload.unavailable)
  if (payload.videos.length > 0) await writeText('videos.csv', videosCsv(payload.videos))
  if (payload.channels.length > 0) await writeText('channels.csv', channelsCsv(payload.channels))
  if (payload.playlists.length > 0) await writeText('playlists.csv', playlistsCsv(payload.playlists))
  if (payload.raw) await writeJson(payload.raw.name, payload.raw.data)

  // ZIP with the same layout as the folder (mirrors the original's ZIP export).
  const zip = new JSZip()
  for (const filePath of files) {
    zip.file(path.basename(filePath), await readFile(filePath))
  }
  const zipPath = path.join(exportDir, `${folderName}.zip`)
  await writeFile(zipPath, await zip.generateAsync({ type: 'nodebuffer' }))

  return { dir, zipPath, files }
}

export interface ImportResult {
  fileName: string
  lines: string[]
  count: number
}

function extractIds(data: unknown, lines: string[]): void {
  if (typeof data === 'string') {
    if (data.trim()) lines.push(data.trim())
    return
  }
  if (Array.isArray(data)) {
    for (const item of data) extractIds(item, lines)
    return
  }
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>
    if (typeof obj.id === 'string' && obj.id.trim()) {
      const kind = typeof obj.kind === 'string' ? obj.kind : ''
      if (kind === 'channel' || String(obj.id).startsWith('UC')) {
        lines.push(`https://www.youtube.com/channel/${obj.id}`)
      } else if (String(obj.id).startsWith('PL') || String(obj.id).startsWith('UU') || kind === 'playlist') {
        lines.push(`https://www.youtube.com/playlist?list=${obj.id}`)
      } else {
        lines.push(`https://youtu.be/${obj.id}`)
      }
      return
    }
    for (const key of ['videos', 'channels', 'playlists']) {
      if (Array.isArray(obj[key])) extractIds(obj[key], lines)
    }
    if (typeof obj.url === 'string' && obj.url.trim()) lines.push(obj.url.trim())
    if (typeof obj.input === 'string' && obj.input.trim()) lines.push(obj.input.trim())
  }
}

export async function importDataFile(filePath: string): Promise<ImportResult> {
  const fileName = path.basename(filePath)
  const ext = path.extname(filePath).toLowerCase()
  const lines: string[] = []

  if (ext === '.zip') {
    const zip = await JSZip.loadAsync(await readFile(filePath))
    for (const name of ['videos.json', 'channels.json', 'playlists.json', 'unavailable.json']) {
      const entry = zip.file(name)
      if (!entry) continue
      try {
        extractIds(JSON.parse(await entry.async('string')), lines)
      } catch {
        // A malformed table in the zip is skipped, not fatal.
      }
    }
  } else if (ext === '.json') {
    extractIds(JSON.parse(await readFile(filePath, 'utf-8')), lines)
  } else {
    // .txt / .csv / anything else: one input per line.
    const text = await readFile(filePath, 'utf-8')
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim().replace(/^"|"$/g, '')
      if (trimmed) lines.push(trimmed)
    }
  }

  const unique = [...new Set(lines)]
  return { fileName, lines: unique, count: unique.length }
}

/* ------------------------------------------------------------------ */
/* Thumbnails                                                          */
/* ------------------------------------------------------------------ */

export interface ThumbnailVariant {
  key: string
  label: string
  url: string
  fromApi: boolean
}

/** All thumbnail variants for a video: the API's set plus the URL-pattern set
 *  the original linked (`img.youtube.com/vi/{id}/{0,hq1,hq2,hq3}.jpg`). */
export function thumbnailVariants(
  videoId: string,
  apiThumbs: Record<string, { url?: string }>,
): ThumbnailVariant[] {
  const variants: ThumbnailVariant[] = []
  const seen = new Set<string>()
  const push = (key: string, label: string, url: string | undefined, fromApi: boolean) => {
    if (!url || seen.has(url)) return
    seen.add(url)
    variants.push({ key, label, url, fromApi })
  }
  push('maxres', 'Max resolution (1280×720)', apiThumbs.maxres?.url, true)
  push('standard', 'Standard (640×480)', apiThumbs.standard?.url, true)
  push('high', 'High (480×360)', apiThumbs.high?.url, true)
  push('medium', 'Medium (320×180)', apiThumbs.medium?.url, true)
  push('default', 'Default (120×90)', apiThumbs.default?.url, true)
  const base = `https://img.youtube.com/vi/${videoId}`
  push('0', 'Frame 0 (start)', `${base}/0.jpg`, false)
  push('1', 'Frame 1', `${base}/1.jpg`, false)
  push('2', 'Frame 2', `${base}/2.jpg`, false)
  push('3', 'Frame 3 (end)', `${base}/3.jpg`, false)
  push('hq1', 'HQ frame 1', `${base}/hq1.jpg`, false)
  push('hq2', 'HQ frame 2', `${base}/hq2.jpg`, false)
  push('hq3', 'HQ frame 3', `${base}/hq3.jpg`, false)
  return variants
}

export async function downloadThumbnail(
  url: string,
  exportDir: string,
  fileName: string,
): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw new Error(`Thumbnail download failed (HTTP ${res.status}).`)
  const dir = path.join(exportDir, 'thumbnails')
  await mkdir(dir, { recursive: true })
  const filePath = path.join(dir, safeFileName(fileName))
  await writeFile(filePath, Buffer.from(await res.arrayBuffer()))
  return filePath
}
