/**
 * History store — real SQLite via sql.js (pure WebAssembly, no native build,
 * so the same code runs in dev and in the packaged Windows app).
 *
 * The database file lives in the OS userData dir (`history.sqlite`). sql.js
 * keeps the DB in memory and this module persists it to disk after every
 * write. The wasm binary is copied next to the compiled output by
 * `scripts/copy-sql-wasm.mjs` (dev) and shipped via `extraResources`
 * (packaged app); `locateWasm()` checks both locations.
 */
import { app } from 'electron'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import initSqlJs, { type Database } from 'sql.js'
import type { MuseSentJob } from '../../shared/mwApi.js'
import type {
  DnaEvent,
  DnaEvolutionReport,
  DnaFeatureRow,
  DnaSnapshot,
  DnaSnapshotCompleteness,
  DnaSnapshotVideo,
  DnaVideoLimit,
} from './types.js'

export type HistoryKind = 'video' | 'channel' | 'playlist' | 'bulk' | 'search'

export interface HistoryEntry {
  id: number
  kind: HistoryKind
  input: string
  title: string | null
  createdAt: string
  meta: Record<string, unknown>
}

export interface HistoryStats {
  videos: number
  channels: number
  playlists: number
  entries: number
}

function dbPath(): string {
  return path.join(app.getPath('userData'), 'history.sqlite')
}

// The engine compiles to ESM, where `__dirname` does not exist — derive the
// module directory from the file URL instead.
const moduleDir = path.dirname(fileURLToPath(import.meta.url))

function locateWasm(): string {
  const candidates = [
    path.join(process.resourcesPath, 'sql-wasm.wasm'),
    path.join(moduleDir, '..', '..', 'sql-wasm.wasm'),
    path.join(app.getAppPath(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  // Fall back to the dev-build location even if the file is missing — sql.js
  // will throw a clear error naming the path.
  return candidates[1]
}

let dbPromise: Promise<Database> | null = null

async function getDb(): Promise<Database> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const wasmPath = locateWasm()
      const SQL = await initSqlJs({ locateFile: () => wasmPath })
      let db: Database
      try {
        const existing = await readFile(dbPath())
        db = new SQL.Database(new Uint8Array(existing))
      } catch {
        db = new SQL.Database()
      }
      db.run(`
        CREATE TABLE IF NOT EXISTS history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          kind TEXT NOT NULL,
          input TEXT NOT NULL,
          title TEXT,
          created_at TEXT NOT NULL,
          meta_json TEXT NOT NULL DEFAULT '{}'
        );
        CREATE INDEX IF NOT EXISTS idx_history_created ON history(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_history_kind ON history(kind);
        -- DNA Evolution Tracker (Phase 2, Stage 7a). Additive migration:
        -- the history table above is untouched. Snapshots are immutable
        -- rows; a new capture is always a new row, never an UPDATE.
        CREATE TABLE IF NOT EXISTS dna_channel_settings (
          channel_id TEXT PRIMARY KEY,
          video_limit TEXT NOT NULL DEFAULT '500',
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS dna_snapshots (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          channel_id TEXT NOT NULL,
          channel_title TEXT,
          taken_at TEXT NOT NULL,
          video_count INTEGER,
          videos_analyzed INTEGER NOT NULL,
          videos_requested INTEGER NOT NULL,
          videos_unavailable INTEGER NOT NULL DEFAULT 0,
          subscriber_count TEXT,
          view_count TEXT,
          completeness_json TEXT NOT NULL DEFAULT '{}',
          dna_version TEXT NOT NULL,
          source TEXT NOT NULL DEFAULT 'bulk',
          notes TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_dna_snapshots_channel ON dna_snapshots(channel_id, taken_at DESC);
        CREATE TABLE IF NOT EXISTS dna_snapshot_videos (
          snapshot_id INTEGER NOT NULL REFERENCES dna_snapshots(id),
          video_id TEXT NOT NULL,
          title TEXT,
          published_at TEXT,
          duration_s INTEGER,
          view_count TEXT,
          like_count TEXT,
          comment_count TEXT,
          category_id TEXT,
          tags_json TEXT,
          description TEXT,
          thumbnail_url TEXT,
          thumbnail_resolution TEXT,
          thumbnail_status TEXT NOT NULL DEFAULT 'none',
          PRIMARY KEY (snapshot_id, video_id)
        );
        CREATE INDEX IF NOT EXISTS idx_dna_snap_videos_pub ON dna_snapshot_videos(snapshot_id, published_at DESC);
        CREATE TABLE IF NOT EXISTS dna_snapshot_features (
          snapshot_id INTEGER NOT NULL REFERENCES dna_snapshots(id),
          dna_version TEXT NOT NULL,
          kind TEXT NOT NULL,
          key TEXT NOT NULL,
          value_num REAL,
          value_json TEXT,
          PRIMARY KEY (snapshot_id, dna_version, kind, key)
        );
        CREATE TABLE IF NOT EXISTS dna_evolution_reports (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          channel_id TEXT NOT NULL,
          snapshot_a_id INTEGER NOT NULL REFERENCES dna_snapshots(id),
          snapshot_b_id INTEGER NOT NULL REFERENCES dna_snapshots(id),
          created_at TEXT NOT NULL,
          dna_version TEXT NOT NULL,
          report_json TEXT NOT NULL,
          summary TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_dna_reports_channel ON dna_evolution_reports(channel_id, created_at DESC);
        CREATE TABLE IF NOT EXISTS dna_evolution_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          channel_id TEXT NOT NULL,
          snapshot_id INTEGER NOT NULL REFERENCES dna_snapshots(id),
          event_type TEXT NOT NULL,
          magnitude REAL,
          detail_json TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_dna_events_channel ON dna_evolution_events(channel_id, created_at DESC);
        -- "Kirim ke Muse" sent jobs (Phase 15). One row per send AND per
        -- follow-up (kind distinguishes them; a follow-up points at its
        -- parent via parent_job_id). The results page shows one thread per
        -- original job; a revision's blueprint overwrites its parent's
        -- display, a continuation's result is listed under its parent.
        -- 'status' is the app-side rollup: 'pending' while the bell holds
        -- no result yet, then the bell's status once Muse writes one.
        -- 'locked' (Phase 16): the user marked this thread's blueprint
        -- final — revisions close, continuations open.
        -- 'locked_name' + 'settings_confirmed' (Phase 17): the channel
        -- name picked in the lock checklist and the tick that the YT
        -- Studio settings were applied. Recipes use the locked name.
        CREATE TABLE IF NOT EXISTS muse_jobs (
          job_id TEXT PRIMARY KEY,
          video_id TEXT NOT NULL,
          title TEXT,
          channel_title TEXT,
          source TEXT NOT NULL,
          kind TEXT NOT NULL DEFAULT 'job',
          parent_job_id TEXT,
          revision_note TEXT,
          status TEXT NOT NULL DEFAULT 'pending',
          blueprint TEXT,
          error TEXT,
          locked INTEGER NOT NULL DEFAULT 0,
          locked_name TEXT,
          settings_confirmed INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_muse_jobs_created ON muse_jobs(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_muse_jobs_parent ON muse_jobs(parent_job_id);
        CREATE INDEX IF NOT EXISTS idx_muse_jobs_status ON muse_jobs(status);
      `)
      // Phase 16 migration: `locked` on muse_jobs. The CREATE TABLE
      // above only applies to fresh DBs — existing DBs get the column
      // here. PRAGMA first so the ALTER runs exactly once.
      const cols = db.exec('PRAGMA table_info(muse_jobs)')
      const hasLocked = rowsOf(cols).some((r) => String(r.name) === 'locked')
      if (!hasLocked) {
        db.run('ALTER TABLE muse_jobs ADD COLUMN locked INTEGER NOT NULL DEFAULT 0')
      }
      // Phase 17 migration: `locked_name` + `settings_confirmed` on
      // muse_jobs. Same pattern — fresh DBs get them from CREATE TABLE.
      const hasLockedName = rowsOf(cols).some((r) => String(r.name) === 'locked_name')
      if (!hasLockedName) {
        db.run('ALTER TABLE muse_jobs ADD COLUMN locked_name TEXT')
      }
      const hasSettingsConfirmed = rowsOf(cols).some(
        (r) => String(r.name) === 'settings_confirmed',
      )
      if (!hasSettingsConfirmed) {
        db.run('ALTER TABLE muse_jobs ADD COLUMN settings_confirmed INTEGER NOT NULL DEFAULT 0')
      }
      await persist(db)
      return db
    })()
  }
  return dbPromise
}

async function persist(db: Database): Promise<void> {
  await mkdir(path.dirname(dbPath()), { recursive: true })
  await writeFile(dbPath(), Buffer.from(db.export()))
}

function rowToEntry(row: Record<string, unknown>): HistoryEntry {
  let meta: Record<string, unknown> = {}
  try {
    meta = JSON.parse(String(row.meta_json ?? '{}')) as Record<string, unknown>
  } catch {
    meta = {}
  }
  return {
    id: Number(row.id),
    kind: row.kind as HistoryKind,
    input: String(row.input),
    title: row.title === null ? null : String(row.title),
    createdAt: String(row.created_at),
    meta,
  }
}

export async function recordHistory(entry: {
  kind: HistoryKind
  input: string
  title?: string | null
  meta?: Record<string, unknown>
}): Promise<number | null> {
  try {
    const db = await getDb()
    db.run(
      'INSERT INTO history (kind, input, title, created_at, meta_json) VALUES (?, ?, ?, ?, ?)',
      [
        entry.kind,
        entry.input,
        entry.title ?? null,
        new Date().toISOString(),
        JSON.stringify(entry.meta ?? {}),
      ],
    )
    await persist(db)
    const res = db.exec('SELECT last_insert_rowid() AS id')
    return Number(res[0]?.values[0]?.[0] ?? 0) || null
  } catch {
    // History must never break a lookup — callers ignore the result.
    return null
  }
}

export async function listHistory(query = '', limit = 200): Promise<HistoryEntry[]> {
  const db = await getDb()
  const q = `%${query.trim()}%`
  const res = query.trim()
    ? db.exec(
        'SELECT * FROM history WHERE input LIKE ? OR title LIKE ? ORDER BY created_at DESC LIMIT ?',
        [q, q, limit],
      )
    : db.exec('SELECT * FROM history ORDER BY created_at DESC LIMIT ?', [limit])
  if (res.length === 0) return []
  const columns = res[0].columns
  return res[0].values.map((values) => {
    const row: Record<string, unknown> = {}
    columns.forEach((col, i) => {
      row[col] = values[i]
    })
    return rowToEntry(row)
  })
}

export async function deleteHistory(id: number): Promise<boolean> {
  const db = await getDb()
  db.run('DELETE FROM history WHERE id = ?', [id])
  await persist(db)
  return true
}

export async function clearHistory(): Promise<boolean> {
  const db = await getDb()
  db.run('DELETE FROM history')
  await persist(db)
  return true
}

export async function historyStats(): Promise<HistoryStats> {
  const db = await getDb()
  const count = (kind: HistoryKind): number => {
    const res = db.exec('SELECT COUNT(*) AS n FROM history WHERE kind = ?', [kind])
    return Number(res[0]?.values[0]?.[0] ?? 0)
  }
  const entriesRes = db.exec('SELECT COUNT(*) AS n FROM history')
  const entries = Number(entriesRes[0]?.values[0]?.[0] ?? 0)

  // Bulk/search rows carry their video/channel/playlist counts in meta.
  let bulkVideos = 0
  let bulkChannels = 0
  let bulkPlaylists = 0
  const metaRes = db.exec("SELECT meta_json FROM history WHERE kind IN ('bulk', 'search')")
  if (metaRes.length > 0) {
    for (const [metaJson] of metaRes[0].values) {
      try {
        const meta = JSON.parse(String(metaJson)) as Record<string, unknown>
        bulkVideos += Number(meta.videos ?? 0)
        bulkChannels += Number(meta.channels ?? 0)
        bulkPlaylists += Number(meta.playlists ?? 0)
      } catch {
        // Ignore a corrupt meta row.
      }
    }
  }

  return {
    videos: count('video') + bulkVideos,
    channels: count('channel') + bulkChannels,
    playlists: count('playlist') + bulkPlaylists,
    entries,
  }
}

/* ------------------------------------------------------------------ */
/* DNA Evolution Tracker — snapshots, videos, cached features.        */
/* ------------------------------------------------------------------ */

const DNA_LIMITS: DnaVideoLimit[] = ['100', '250', '500', '1000', 'all']

function rowsOf(res: ReturnType<Database['exec']>): Record<string, unknown>[] {
  if (res.length === 0) return []
  const columns = res[0].columns
  return res[0].values.map((values) => {
    const row: Record<string, unknown> = {}
    columns.forEach((col, i) => {
      row[col] = values[i]
    })
    return row
  })
}

function parseCompleteness(json: unknown): DnaSnapshotCompleteness {
  const fallback: DnaSnapshotCompleteness = {
    capped: false,
    capValue: '500',
    playlistTotalResults: null,
    videosRequested: 0,
    videosAnalyzed: 0,
    videosUnavailable: 0,
  }
  try {
    const parsed = JSON.parse(String(json ?? '{}')) as Partial<DnaSnapshotCompleteness>
    return { ...fallback, ...parsed }
  } catch {
    return fallback
  }
}

function rowToSnapshot(row: Record<string, unknown>): DnaSnapshot {
  return {
    id: Number(row.id),
    channelId: String(row.channel_id),
    channelTitle: row.channel_title === null ? null : String(row.channel_title),
    takenAt: String(row.taken_at),
    videoCount: row.video_count === null ? null : Number(row.video_count),
    videosAnalyzed: Number(row.videos_analyzed),
    videosRequested: Number(row.videos_requested),
    videosUnavailable: Number(row.videos_unavailable),
    subscriberCount: row.subscriber_count === null ? null : String(row.subscriber_count),
    viewCount: row.view_count === null ? null : String(row.view_count),
    completeness: parseCompleteness(row.completeness_json),
    dnaVersion: String(row.dna_version),
    source: String(row.source),
    notes: row.notes === null ? null : String(row.notes),
  }
}

function rowToSnapshotVideo(row: Record<string, unknown>): DnaSnapshotVideo {
  let tags: string[] = []
  try {
    const parsed = JSON.parse(String(row.tags_json ?? '[]')) as unknown
    if (Array.isArray(parsed)) tags = parsed.map(String)
  } catch {
    tags = []
  }
  const status = String(row.thumbnail_status ?? 'none')
  return {
    videoId: String(row.video_id),
    title: row.title === null ? null : String(row.title),
    publishedAt: row.published_at === null ? null : String(row.published_at),
    durationSeconds: row.duration_s === null ? null : Number(row.duration_s),
    viewCount: row.view_count === null ? null : String(row.view_count),
    likeCount: row.like_count === null ? null : String(row.like_count),
    commentCount: row.comment_count === null ? null : String(row.comment_count),
    categoryId: row.category_id === null ? null : String(row.category_id),
    tags,
    description: row.description === null ? null : String(row.description),
    thumbnailUrl: row.thumbnail_url === null ? null : String(row.thumbnail_url),
    thumbnailResolution:
      row.thumbnail_resolution === null ? null : String(row.thumbnail_resolution),
    thumbnailStatus:
      status === 'maxres' || status === 'fallback' ? status : 'none',
  }
}

/** The channel's saved snapshot limit ('500' when never set). */
export async function getDnaChannelLimit(channelId: string): Promise<DnaVideoLimit> {
  const db = await getDb()
  const res = db.exec('SELECT video_limit FROM dna_channel_settings WHERE channel_id = ?', [
    channelId,
  ])
  const rows = rowsOf(res)
  const value = rows[0]?.video_limit
  return typeof value === 'string' && (DNA_LIMITS as string[]).includes(value)
    ? (value as DnaVideoLimit)
    : '500'
}

export async function setDnaChannelLimit(
  channelId: string,
  limit: DnaVideoLimit,
): Promise<void> {
  const db = await getDb()
  db.run(
    `INSERT INTO dna_channel_settings (channel_id, video_limit, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(channel_id) DO UPDATE SET video_limit = excluded.video_limit, updated_at = excluded.updated_at`,
    [channelId, limit, new Date().toISOString()],
  )
  await persist(db)
}

/**
 * Insert a snapshot + its video rows + its cached feature rows in ONE
 * transaction. A failure anywhere rolls everything back, so a failed
 * snapshot never leaves a partial snapshot behind.
 */
export async function createDnaSnapshot(
  snapshot: Omit<DnaSnapshot, 'id'>,
  videos: DnaSnapshotVideo[],
  features: DnaFeatureRow[],
): Promise<number> {
  const db = await getDb()
  db.run('BEGIN TRANSACTION')
  try {
    db.run(
      `INSERT INTO dna_snapshots
        (channel_id, channel_title, taken_at, video_count, videos_analyzed,
         videos_requested, videos_unavailable, subscriber_count, view_count,
         completeness_json, dna_version, source, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        snapshot.channelId,
        snapshot.channelTitle,
        snapshot.takenAt,
        snapshot.videoCount,
        snapshot.videosAnalyzed,
        snapshot.videosRequested,
        snapshot.videosUnavailable,
        snapshot.subscriberCount,
        snapshot.viewCount,
        JSON.stringify(snapshot.completeness),
        snapshot.dnaVersion,
        snapshot.source,
        snapshot.notes,
      ],
    )
    const idRes = db.exec('SELECT last_insert_rowid() AS id')
    const id = Number(idRes[0]?.values[0]?.[0] ?? 0)
    if (!id) throw new Error('Snapshot insert returned no id.')
    for (const v of videos) {
      db.run(
        `INSERT INTO dna_snapshot_videos
          (snapshot_id, video_id, title, published_at, duration_s, view_count,
           like_count, comment_count, category_id, tags_json, description,
           thumbnail_url, thumbnail_resolution, thumbnail_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          v.videoId,
          v.title,
          v.publishedAt,
          v.durationSeconds,
          v.viewCount,
          v.likeCount,
          v.commentCount,
          v.categoryId,
          JSON.stringify(v.tags),
          v.description,
          v.thumbnailUrl,
          v.thumbnailResolution,
          v.thumbnailStatus,
        ],
      )
    }
    for (const f of features) {
      db.run(
        `INSERT INTO dna_snapshot_features
          (snapshot_id, dna_version, kind, key, value_num, value_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [id, snapshot.dnaVersion, f.kind, f.key, f.valueNum, f.valueJson],
      )
    }
    db.run('COMMIT')
    await persist(db)
    return id
  } catch (err) {
    try {
      db.run('ROLLBACK')
    } catch {
      // Rollback itself failing means the DB is in an unknown state; the
      // in-memory DB is discarded on next load from the untouched file.
    }
    throw err
  }
}

export async function listDnaSnapshots(channelId: string): Promise<DnaSnapshot[]> {
  const db = await getDb()
  const res = db.exec(
    'SELECT * FROM dna_snapshots WHERE channel_id = ? ORDER BY taken_at DESC',
    [channelId],
  )
  return rowsOf(res).map(rowToSnapshot)
}

export async function getDnaSnapshot(id: number): Promise<DnaSnapshot | null> {
  const db = await getDb()
  const res = db.exec('SELECT * FROM dna_snapshots WHERE id = ?', [id])
  const rows = rowsOf(res)
  return rows.length === 0 ? null : rowToSnapshot(rows[0])
}

export async function getDnaSnapshotVideos(snapshotId: number): Promise<DnaSnapshotVideo[]> {
  const db = await getDb()
  const res = db.exec(
    'SELECT * FROM dna_snapshot_videos WHERE snapshot_id = ? ORDER BY published_at DESC',
    [snapshotId],
  )
  return rowsOf(res).map(rowToSnapshotVideo)
}

export async function getDnaSnapshotFeatures(
  snapshotId: number,
  dnaVersion: string,
): Promise<DnaFeatureRow[]> {
  const db = await getDb()
  const res = db.exec(
    'SELECT kind, key, value_num, value_json FROM dna_snapshot_features WHERE snapshot_id = ? AND dna_version = ?',
    [snapshotId, dnaVersion],
  )
  return rowsOf(res).map((row) => ({
    kind: String(row.kind),
    key: String(row.key),
    valueNum: row.value_num === null ? null : Number(row.value_num),
    valueJson: row.value_json === null ? null : String(row.value_json),
  }))
}

/**
 * Delete a snapshot and everything tied to it (videos, cached features,
 * reports that used it, detected events). One transaction.
 */
export async function deleteDnaSnapshot(id: number): Promise<boolean> {
  const db = await getDb()
  db.run('BEGIN TRANSACTION')
  try {
    db.run('DELETE FROM dna_snapshot_features WHERE snapshot_id = ?', [id])
    db.run('DELETE FROM dna_snapshot_videos WHERE snapshot_id = ?', [id])
    db.run(
      'DELETE FROM dna_evolution_reports WHERE snapshot_a_id = ? OR snapshot_b_id = ?',
      [id, id],
    )
    db.run('DELETE FROM dna_evolution_events WHERE snapshot_id = ?', [id])
    db.run('DELETE FROM dna_snapshots WHERE id = ?', [id])
    db.run('COMMIT')
    await persist(db)
    return true
  } catch (err) {
    try {
      db.run('ROLLBACK')
    } catch {
      // See createDnaSnapshot: the file on disk is untouched.
    }
    throw err
  }
}

/* ------------------------------------------------------------------ */
/* DNA Evolution Tracker — stored reports + detected events (7b).      */
/* ------------------------------------------------------------------ */

function rowToReport(row: Record<string, unknown>): DnaEvolutionReport {
  let parsed: DnaEvolutionReport
  try {
    parsed = JSON.parse(String(row.report_json ?? '{}')) as DnaEvolutionReport
  } catch {
    parsed = {
      id: null,
      channelId: String(row.channel_id),
      snapshotAId: Number(row.snapshot_a_id),
      snapshotBId: Number(row.snapshot_b_id),
      createdAt: String(row.created_at),
      dnaVersion: String(row.dna_version),
      intervalLabel: 'single',
      trendNote: '',
      summary: String(row.summary ?? ''),
      sections: [],
      blueprintInput: {
        channel_id: String(row.channel_id),
        compared_snapshots: ['', ''],
        positioning_now: '',
        niche_shift: { from: '', to: '', evidence: [] },
        proven_patterns: [],
        emerging_patterns: [],
        declining_patterns: [],
        opportunities: [],
        recommendation: 'differentiate',
        recommendation_reason: '',
      },
      limitations: [],
    }
  }
  return { ...parsed, id: Number(row.id) }
}

/** Store a comparison report; returns the row id. */
export async function saveDnaReport(
  report: Omit<DnaEvolutionReport, 'id'>,
  summary: string,
): Promise<number> {
  const db = await getDb()
  db.run(
    `INSERT INTO dna_evolution_reports
      (channel_id, snapshot_a_id, snapshot_b_id, created_at, dna_version, report_json, summary)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      report.channelId,
      report.snapshotAId,
      report.snapshotBId,
      report.createdAt,
      report.dnaVersion,
      JSON.stringify({ ...report, id: undefined }),
      summary,
    ],
  )
  await persist(db)
  const res = db.exec('SELECT last_insert_rowid() AS id')
  return Number(res[0]?.values[0]?.[0] ?? 0)
}

/** The stored report for one snapshot pair, if it was compared before. */
export async function findDnaReport(
  channelId: string,
  snapshotAId: number,
  snapshotBId: number,
): Promise<DnaEvolutionReport | null> {
  const db = await getDb()
  const res = db.exec(
    'SELECT * FROM dna_evolution_reports WHERE channel_id = ? AND snapshot_a_id = ? AND snapshot_b_id = ? ORDER BY created_at DESC LIMIT 1',
    [channelId, snapshotAId, snapshotBId],
  )
  const rows = rowsOf(res)
  return rows.length === 0 ? null : rowToReport(rows[0])
}

export async function listDnaReports(channelId: string): Promise<DnaEvolutionReport[]> {
  const db = await getDb()
  const res = db.exec(
    'SELECT * FROM dna_evolution_reports WHERE channel_id = ? ORDER BY created_at DESC',
    [channelId],
  )
  return rowsOf(res).map(rowToReport)
}

export async function getDnaReport(id: number): Promise<DnaEvolutionReport | null> {
  const db = await getDb()
  const res = db.exec('SELECT * FROM dna_evolution_reports WHERE id = ?', [id])
  const rows = rowsOf(res)
  return rows.length === 0 ? null : rowToReport(rows[0])
}

/** Delete a report row. Its events stay — they are attached to the snapshot, not the report. */
export async function deleteDnaReport(id: number): Promise<boolean> {
  const db = await getDb()
  db.run('DELETE FROM dna_evolution_reports WHERE id = ?', [id])
  await persist(db)
  return true
}

/** Record detected shift events in one transaction. */
export async function recordDnaEvents(
  events: Omit<DnaEvent, 'id' | 'createdAt'>[],
): Promise<void> {
  if (events.length === 0) return
  const db = await getDb()
  const now = new Date().toISOString()
  db.run('BEGIN TRANSACTION')
  try {
    for (const e of events) {
      db.run(
        `INSERT INTO dna_evolution_events
          (channel_id, snapshot_id, event_type, magnitude, detail_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [e.channelId, e.snapshotId, e.eventType, e.magnitude, JSON.stringify(e.detail), now],
      )
    }
    db.run('COMMIT')
    await persist(db)
  } catch (err) {
    try {
      db.run('ROLLBACK')
    } catch {
      // See createDnaSnapshot: the file on disk is untouched.
    }
    throw err
  }
}

export async function listDnaEvents(channelId: string, limit = 100): Promise<DnaEvent[]> {
  const db = await getDb()
  const res = db.exec(
    'SELECT * FROM dna_evolution_events WHERE channel_id = ? ORDER BY created_at DESC LIMIT ?',
    [channelId, limit],
  )
  return rowsOf(res).map((row) => {
    let detail: Record<string, unknown> = {}
    try {
      detail = JSON.parse(String(row.detail_json ?? '{}')) as Record<string, unknown>
    } catch {
      detail = {}
    }
    return {
      id: Number(row.id),
      channelId: String(row.channel_id),
      snapshotId: Number(row.snapshot_id),
      eventType: String(row.event_type),
      magnitude: Number(row.magnitude ?? 0),
      detail,
      createdAt: String(row.created_at),
    }
  })
}

/* ------------------------------------------------------------------ */
/* "Kirim ke Muse" — sent jobs + results (Phase 15).                  */
/* ------------------------------------------------------------------ */

function rowToMuseJob(row: Record<string, unknown>): MuseSentJob {
  const status = String(row.status ?? 'pending')
  const kind = String(row.kind ?? 'job')
  return {
    jobId: String(row.job_id),
    videoId: String(row.video_id),
    title: row.title === null ? null : String(row.title),
    channelTitle: row.channel_title === null ? null : String(row.channel_title),
    source: String(row.source) as MuseSentJob['source'],
    kind: kind === 'revision' ? 'revision' : kind === 'continuation' ? 'continuation' : 'job',
    parentJobId: row.parent_job_id === null ? null : String(row.parent_job_id),
    revisionNote: row.revision_note === null ? null : String(row.revision_note),
    status:
      status === 'working' || status === 'done' || status === 'failed'
        ? status
        : 'pending',
    blueprint: row.blueprint === null ? null : String(row.blueprint),
    error: row.error === null ? null : String(row.error),
    locked: row.locked === 1 || row.locked === '1' || row.locked === true,
    lockedName: row.locked_name === null || row.locked_name === undefined ? null : String(row.locked_name),
    settingsConfirmed:
      row.settings_confirmed === 1 ||
      row.settings_confirmed === '1' ||
      row.settings_confirmed === true,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

/**
 * Record a send (or follow-up). INSERT OR REPLACE: a re-send with the same
 * jobId (same video, same second) resets the row to pending — the bell
 * holds the newest job under that id too.
 */
export async function recordMuseJob(job: MuseSentJob): Promise<void> {
  const db = await getDb()
  db.run(
    `INSERT OR REPLACE INTO muse_jobs
      (job_id, video_id, title, channel_title, source, kind, parent_job_id,
       revision_note, status, blueprint, error, locked, locked_name,
       settings_confirmed, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      job.jobId,
      job.videoId,
      job.title,
      job.channelTitle,
      job.source,
      job.kind,
      job.parentJobId,
      job.revisionNote,
      job.status,
      job.blueprint,
      job.error,
      job.locked ? 1 : 0,
      job.lockedName ?? null,
      job.settingsConfirmed ? 1 : 0,
      job.createdAt,
      job.updatedAt,
    ],
  )
  await persist(db)
}

/**
 * Delete one sent job (Phase 16). When the id is an original job, its
 * whole thread goes with it (revisions + continuations); when it is a
 * follow-up, only that row is deleted. Returns true when at least one
 * row was deleted.
 */
export async function deleteMuseJobThread(jobId: string): Promise<boolean> {
  const db = await getDb()
  const before = db.exec('SELECT COUNT(*) AS n FROM muse_jobs WHERE job_id = ? OR parent_job_id = ?', [jobId, jobId])
  const count = Number(rowsOf(before)[0]?.n ?? 0)
  if (count === 0) return false
  db.run('DELETE FROM muse_jobs WHERE job_id = ? OR parent_job_id = ?', [jobId, jobId])
  await persist(db)
  return true
}

/**
 * Lock / unlock an original job's blueprint (Phase 16, checklist in
 * Phase 17). Returns false when the id is not an original job ('job') —
 * follow-ups cannot be locked on their own — and when a lock is
 * attempted without the checklist: a non-empty `lockedName` AND
 * `settingsConfirmed` are both required. Unlocking clears both, so a
 * re-lock runs the checklist again from scratch.
 */
export async function setMuseJobLocked(
  jobId: string,
  locked: boolean,
  lockedName?: string | null,
  settingsConfirmed?: boolean,
): Promise<boolean> {
  const db = await getDb()
  const res = db.exec("SELECT kind FROM muse_jobs WHERE job_id = ? AND kind = 'job'", [jobId])
  if (rowsOf(res).length === 0) return false
  if (locked && (!lockedName?.trim() || !settingsConfirmed)) return false
  db.run(
    'UPDATE muse_jobs SET locked = ?, locked_name = ?, settings_confirmed = ?, updated_at = ? WHERE job_id = ?',
    [
      locked ? 1 : 0,
      locked ? lockedName!.trim() : null,
      locked && settingsConfirmed ? 1 : 0,
      new Date().toISOString(),
      jobId,
    ],
  )
  await persist(db)
  return true
}

export async function listMuseJobs(): Promise<MuseSentJob[]> {
  const db = await getDb()
  const res = db.exec('SELECT * FROM muse_jobs ORDER BY created_at DESC')
  return rowsOf(res).map(rowToMuseJob)
}

export async function getMuseJob(jobId: string): Promise<MuseSentJob | null> {
  const db = await getDb()
  const res = db.exec('SELECT * FROM muse_jobs WHERE job_id = ?', [jobId])
  const rows = rowsOf(res)
  return rows.length === 0 ? null : rowToMuseJob(rows[0])
}

/** Jobs still waiting on Muse (for the poller). Oldest first. */
export async function listPendingMuseJobs(): Promise<MuseSentJob[]> {
  const db = await getDb()
  const res = db.exec(
    "SELECT * FROM muse_jobs WHERE status IN ('pending', 'working') ORDER BY created_at ASC",
  )
  return rowsOf(res).map(rowToMuseJob)
}

/**
 * Apply a result Muse wrote to the bell. `blueprint`/`error` are only
 * replaced when provided — a 'working' update must not blank a blueprint
 * a previous write already stored.
 */
export async function updateMuseJobResult(
  jobId: string,
  update: { status: 'working' | 'done' | 'failed'; blueprint?: string; error?: string; updatedAt: string },
): Promise<void> {
  const db = await getDb()
  db.run(
    `UPDATE muse_jobs
     SET status = ?, blueprint = COALESCE(?, blueprint), error = COALESCE(?, error), updated_at = ?
     WHERE job_id = ?`,
    [update.status, update.blueprint ?? null, update.error ?? null, update.updatedAt, jobId],
  )
  await persist(db)
}
