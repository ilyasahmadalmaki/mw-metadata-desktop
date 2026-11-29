/**
 * DNA snapshot orchestration (Stage 7a) — capture a channel's current state
 * into the database. This module is the only place that combines the three
 * layers: lookup + bulk expansion (services.ts, untouched), feature
 * extraction (dna.ts, pure), and storage (history.ts, transactional).
 *
 * A snapshot is written by the same main-process step that ran the bulk
 * job — never from the renderer, whose bulk results live only in memory
 * and vanish on navigation. A failed capture writes nothing: the storage
 * call is one transaction (see createDnaSnapshot).
 */
import { DNA_VERSION, extractFeatures, flattenFeatures, snapshotVideoFromSummary } from './dna.js'
import { compareBundles, resolveBundle, type SnapshotBundle } from './dnaCompare.js'
import {
  createDnaSnapshot,
  findDnaReport,
  getDnaSnapshot,
  getDnaSnapshotFeatures,
  getDnaSnapshotVideos,
  recordDnaEvents,
  saveDnaReport,
  setDnaChannelLimit,
} from './history.js'
import { lookupSingle, runBulk } from './services.js'
import { ApiError } from './youtubeApi.js'
import type {
  BulkProgress,
  ChannelSummary,
  DnaCompareResult,
  DnaSnapshot,
  DnaSnapshotResult,
  DnaVideoLimit,
  ServiceError,
  SingleResult,
} from './types.js'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * A snapshot is usually taken seconds after the channel page just ran a
 * lookup — which would trip the original's submit cooldowns (3 s normal,
 * 15 s bulk) and fail the button on first click. A snapshot is a deliberate,
 * infrequent action, so instead of failing we wait the cooldown out once
 * and retry. The wait IS the cooldown — no extra API calls are made —
 * and the user sees the wait in the progress line.
 */
async function withCooldownRetry<T extends { error?: ServiceError }>(
  jobId: string,
  onProgress: (progress: BulkProgress) => void,
  attempt: () => Promise<T>,
): Promise<T> {
  const first = await attempt()
  if (first.error?.code !== 'cooldown' || typeof first.error.retryAfterMs !== 'number') {
    return first
  }
  const waitMs = first.error.retryAfterMs + 250
  onProgress({
    jobId,
    phase: 'cooldown',
    done: 0,
    total: 0,
    message: `Waiting out the submit cooldown (${Math.ceil(waitMs / 1000)}s)…`,
  })
  await sleep(waitMs)
  return attempt()
}

export async function takeDnaSnapshot(
  jobId: string,
  channelInput: string,
  videoLimit: DnaVideoLimit,
  onProgress: (progress: BulkProgress) => void,
  signal?: AbortSignal,
): Promise<DnaSnapshotResult> {
  // 1. Resolve the channel (counts, title, uploads playlist). The retry
  // covers the case where the snapshot button is clicked seconds after the
  // channel page's own lookup (see withCooldownRetry).
  const lookup: SingleResult = await withCooldownRetry(jobId, onProgress, () =>
    lookupSingle(channelInput),
  )
  if (lookup.error) {
    return { snapshot: null, videosAnalyzed: 0, error: lookup.error }
  }
  if (lookup.kind !== 'channel' || !lookup.found) {
    return {
      snapshot: null,
      videosAnalyzed: 0,
      error: { code: 'invalid_input', message: 'That input is not a channel.' },
    }
  }
  const channel = lookup.summary as ChannelSummary
  if (!channel.uploadsPlaylistId) {
    return {
      snapshot: null,
      videosAnalyzed: 0,
      error: {
        code: 'invalid_input',
        message: 'This channel has no uploads playlist to snapshot.',
      },
    }
  }

  // 2. Remember the chosen limit for this channel (user decision: the
  // limit is a per-channel setting, default 500).
  await setDnaChannelLimit(channel.id, videoLimit)

  // 3. Expand the uploads playlist — newest first, capped at the limit.
  // Same cooldown retry as the lookup (a bulk job may have run recently).
  const bulk = await withCooldownRetry(jobId, onProgress, () =>
    runBulk(
      jobId,
      [`https://www.youtube.com/playlist?list=${channel.uploadsPlaylistId}`],
      {
        includeCreatedPlaylists: false,
        maxVideos: videoLimit === 'all' ? undefined : Number(videoLimit),
      },
      onProgress,
      signal,
    ),
  )
  if (bulk.error) {
    return { snapshot: null, videosAnalyzed: 0, error: bulk.error }
  }
  if (bulk.cancelled) {
    return {
      snapshot: null,
      videosAnalyzed: bulk.videoSummaries.length,
      error: { code: 'cancelled', message: 'Snapshot cancelled.' },
    }
  }

  // 4. Build the compact video rows + feature profile, then store
  // everything in one transaction.
  const takenAt = new Date().toISOString()
  const videoRows = bulk.videoSummaries.map(snapshotVideoFromSummary)
  const videosRequested = videoRows.length + bulk.unavailable.length
  const totalResults = bulk.playlistTotalResults ?? null
  const capped =
    videoLimit !== 'all' && totalResults !== null && Number(videoLimit) < totalResults
  const snapshotRow: Omit<DnaSnapshot, 'id'> = {
    channelId: channel.id,
    channelTitle: channel.title,
    takenAt,
    videoCount: channel.videoCount === null ? null : Number(channel.videoCount),
    videosAnalyzed: videoRows.length,
    videosRequested,
    videosUnavailable: bulk.unavailable.length,
    subscriberCount: channel.subscriberCount,
    viewCount: channel.viewCount,
    completeness: {
      capped,
      capValue: videoLimit,
      playlistTotalResults: totalResults,
      videosRequested,
      videosAnalyzed: videoRows.length,
      videosUnavailable: bulk.unavailable.length,
    },
    dnaVersion: DNA_VERSION,
    source: 'bulk',
    notes: null,
  }
  const profile = extractFeatures(videoRows, takenAt)
  const id = await createDnaSnapshot(snapshotRow, videoRows, flattenFeatures(profile))
  return { snapshot: { ...snapshotRow, id }, videosAnalyzed: videoRows.length }
}

/* ------------------------------------------------------------------ */
/* Compare (Stage 7b) — load two snapshots, diff, store the report.   */
/* ------------------------------------------------------------------ */

function toCompareError(err: unknown): ServiceError {
  if (err instanceof ApiError) return err.toServiceError()
  if (err instanceof Error) {
    return { code: 'invalid_input', message: err.message }
  }
  return { code: 'unknown_error', message: 'Comparison failed.' }
}

async function loadBundle(snapshotId: number): Promise<SnapshotBundle> {
  const snapshot = await getDnaSnapshot(snapshotId)
  if (!snapshot) throw new Error(`Snapshot ${snapshotId} not found.`)
  const videos = await getDnaSnapshotVideos(snapshotId)
  const features = await getDnaSnapshotFeatures(snapshotId, snapshot.dnaVersion)
  return { snapshot, videos, features }
}

/** A snapshot's feature profile (cached when the DNA version matches, else re-extracted). Used by the tracker dashboard. */
export async function getDnaSnapshotProfile(
  snapshotId: number,
): Promise<import('./dna.js').DnaFeatureProfile | null> {
  const snapshot = await getDnaSnapshot(snapshotId)
  if (!snapshot) return null
  const bundle = await loadBundle(snapshotId)
  return resolveBundle(bundle).profile
}

/**
 * Compare two snapshots of the same channel and store the report.
 * Deterministic: comparing the same pair twice returns the stored report
 * instead of a duplicate. The ids may be passed in any order — the older
 * snapshot is always A. No API calls happen during comparison.
 */
export async function compareDnaSnapshots(
  snapshotAId: number,
  snapshotBId: number,
): Promise<DnaCompareResult> {
  try {
    if (snapshotAId === snapshotBId) {
      return {
        report: null,
        savedId: null,
        alreadyExisted: false,
        error: { code: 'invalid_input', message: 'Cannot compare a snapshot with itself.' },
      }
    }
    let bundleA = await loadBundle(snapshotAId)
    let bundleB = await loadBundle(snapshotBId)
    if (bundleA.snapshot.channelId !== bundleB.snapshot.channelId) {
      return {
        report: null,
        savedId: null,
        alreadyExisted: false,
        error: {
          code: 'invalid_input',
          message: 'Snapshots belong to different channels and cannot be compared.',
        },
      }
    }
    // Normalize: the older snapshot is always A.
    if (bundleA.snapshot.takenAt > bundleB.snapshot.takenAt) {
      const tmp = bundleA
      bundleA = bundleB
      bundleB = tmp
    }
    const existing = await findDnaReport(
      bundleA.snapshot.channelId,
      bundleA.snapshot.id,
      bundleB.snapshot.id,
    )
    if (existing) {
      return { report: existing, savedId: existing.id, alreadyExisted: true }
    }

    const resolvedA = resolveBundle(bundleA)
    const resolvedB = resolveBundle(bundleB)
    const report = compareBundles(resolvedA, resolvedB)
    const savedId = await saveDnaReport(report, report.summary)
    const withId = { ...report, id: savedId }

    // Events: the notable major changes, attached to the newer snapshot.
    const majorSection = report.sections.find((s) => s.key === 'major-changes')
    const events = (majorSection?.findings ?? [])
      .filter((f) => f.magnitude >= 0.5)
      .slice(0, 10)
      .map((f) => ({
        channelId: report.channelId,
        snapshotId: bundleB.snapshot.id,
        eventType: f.id,
        magnitude: f.magnitude,
        detail: { title: f.title, detail: f.detail, evidence: f.evidence },
      }))
    await recordDnaEvents(events)

    return { report: withId, savedId, alreadyExisted: false }
  } catch (err) {
    return { report: null, savedId: null, alreadyExisted: false, error: toCompareError(err) }
  }
}
