import {
  Download,
  Loader2,
  Lock,
  LockOpen,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
  cleanBlueprintText,
  extractChannelNameOptions,
  extractSectionCopy,
  splitBlueprintSections,
} from '../../shared/blueprint'
import { formatWib } from '../../shared/format'
import type { MuseSentJob, VideoSummary } from '../../shared/mwApi'
import { CopyButton } from '../components/CopyButton'
import { EmptyState } from '../components/EmptyState'
import { MarkdownView } from '../components/MarkdownView'
import { ModuleShell } from '../components/ModuleShell'
import { mw } from '../lib/mw'
import { useAppStore } from '../lib/store'

/** No result after this long counts as "Muse belum merespon" (UI only —
 * the job stays pending in the DB and the poller keeps trying). */
const POLL_TIMEOUT_MS = 5 * 60 * 1000

const STAGES = ['Terkirim', 'Membangunkan Muse', 'Muse sedang bekerja', 'Selesai'] as const

function elapsedLabel(iso: string, now: number): string {
  const secs = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000))
  if (secs < 60) return `${secs} dtk lalu`
  const mins = Math.floor(secs / 60)
  if (mins < 60) return `${mins} mnt lalu`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} jam lalu`
  return `${Math.floor(hours / 24)} hari lalu`
}

type EffectiveState = {
  status: 'pending' | 'working' | 'done' | 'failed'
  blueprint: string | null
  error: string | null
  /** A revision is in flight — the parent's blueprint stays visible. */
  revising: boolean
  revisionNote: string | null
  revisionFailed: boolean
  /** createdAt of whatever is currently in flight (for the timeout). */
  activeSince: string
}

/**
 * One thread per original job. A revision's blueprint overwrites its
 * parent's display (the user's call: "ditindak aja"); a revision in
 * flight shows the parent's blueprint with a "sedang merevisi" banner.
 * Continuations never touch the parent's blueprint — they are listed
 * under it as the next videos' material.
 */
function effectiveState(parent: MuseSentJob, all: MuseSentJob[]): EffectiveState {
  const revisions = all
    .filter((j) => j.kind === 'revision' && j.parentJobId === parent.jobId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const latest = revisions[revisions.length - 1]
  if (!latest) {
    return {
      status: parent.status,
      blueprint: parent.blueprint,
      error: parent.error,
      revising: false,
      revisionNote: null,
      revisionFailed: false,
      activeSince: parent.createdAt,
    }
  }
  if (latest.status === 'done' && latest.blueprint) {
    return {
      status: 'done',
      blueprint: latest.blueprint,
      error: null,
      revising: false,
      revisionNote: latest.revisionNote,
      revisionFailed: false,
      activeSince: latest.createdAt,
    }
  }
  if (latest.status === 'failed') {
    return {
      status: parent.status,
      blueprint: parent.blueprint,
      error: latest.error,
      revising: false,
      revisionNote: latest.revisionNote,
      revisionFailed: true,
      activeSince: latest.createdAt,
    }
  }
  return {
    status: 'working',
    blueprint: parent.blueprint,
    error: null,
    revising: true,
    revisionNote: latest.revisionNote,
    revisionFailed: false,
    activeSince: latest.createdAt,
  }
}

function stageIndex(status: EffectiveState['status']): number {
  if (status === 'done') return 3
  if (status === 'working') return 2
  if (status === 'failed') return -1
  return 1
}

function statusBadge(status: EffectiveState['status'], timedOut: boolean): {
  label: string
  className: string
} {
  if (timedOut) {
    return {
      label: 'Muse belum merespon',
      className: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
    }
  }
  switch (status) {
    case 'done':
      return { label: 'Selesai', className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' }
    case 'working':
      return { label: 'Muse bekerja', className: 'bg-cyan-400/10 text-cyan-700 dark:text-cyan-300' }
    case 'failed':
      return { label: 'Gagal', className: 'bg-red-500/10 text-red-700 dark:text-red-300' }
    default:
      return { label: 'Menunggu Muse', className: 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-300' }
  }
}

function downloadMarkdown(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function MuseResultsPage() {
  const jobs = useAppStore((s) => s.museJobs)
  const setMuseJobs = useAppStore((s) => s.setMuseJobs)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [note, setNote] = useState('')
  const [revisionSending, setRevisionSending] = useState(false)
  const [revisionError, setRevisionError] = useState<string | null>(null)
  const [resending, setResending] = useState(false)
  const [resendError, setResendError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [lastChecked, setLastChecked] = useState<Date | null>(null)
  // Phase 16: delete (two-step confirm), lock, continuations.
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [confirmingUnlock, setConfirmingUnlock] = useState(false)
  const [lockBusy, setLockBusy] = useState(false)
  const [lockError, setLockError] = useState<string | null>(null)
  // Phase 17: the lock checklist — pick the channel name + confirm the
  // Studio settings before the lock can be saved.
  const [showLockChecklist, setShowLockChecklist] = useState(false)
  const [lockName, setLockName] = useState('')
  const [lockSettingsChecked, setLockSettingsChecked] = useState(false)
  const [continuationNote, setContinuationNote] = useState('')
  const [continuationSending, setContinuationSending] = useState(false)
  const [continuationError, setContinuationError] = useState<string | null>(null)
  const [confirmingContinuationDelete, setConfirmingContinuationDelete] = useState<string | null>(null)

  // Ticking clock for "x mnt lalu" labels and the 5-minute timeout.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000)
    return () => window.clearInterval(timer)
  }, [])

  const parents = useMemo(
    () => jobs.filter((j) => j.kind === 'job'),
    [jobs],
  )
  const selected = parents.find((j) => j.jobId === selectedId) ?? parents[0] ?? null

  useEffect(() => {
    if (!selectedId && parents.length > 0) setSelectedId(parents[0].jobId)
  }, [selectedId, parents])

  const eff = selected ? effectiveState(selected, jobs) : null
  const timedOut = eff
    ? (eff.status === 'pending' || eff.status === 'working') &&
      now - new Date(eff.activeSince).getTime() > POLL_TIMEOUT_MS
    : false
  const stage = eff ? stageIndex(eff.status) : -1
  const badge = eff ? statusBadge(eff.status, timedOut) : null
  const revisions = selected
    ? jobs
        .filter((j) => j.kind === 'revision' && j.parentJobId === selected.jobId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    : []
  const continuations = selected
    ? jobs
        .filter((j) => j.kind === 'continuation' && j.parentJobId === selected.jobId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    : []
  // Phase 16: the displayed blueprint is cleaned (no "— dari video.xxx"
  // fragments) and split into sections, each with its own copy button.
  const blueprintText = eff?.blueprint ?? null
  const sections = useMemo(
    () =>
      blueprintText
        ? splitBlueprintSections(cleanBlueprintText(blueprintText))
        : [],
    [blueprintText],
  )
  // Phase 17: the lock checklist's name options, from the blueprint's
  // "Nama channel" section. Empty for blueprints without one — the
  // checklist then falls back to a free-text name field.
  const nameOptions = useMemo(
    () => (blueprintText ? extractChannelNameOptions(cleanBlueprintText(blueprintText)) : []),
    [blueprintText],
  )
  // Phase 17: the recipe number — the first recipe is video 1.
  const nextRecipeNo = continuations.length + 1

  // Switching threads closes the lock checklist — it belongs to the
  // thread it was opened on.
  useEffect(() => {
    setShowLockChecklist(false)
    setLockError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.jobId])

  const refresh = async () => {
    setRefreshing(true)
    try {
      const fresh = await mw().musePollResults()
      setMuseJobs(fresh)
      setLastChecked(new Date())
    } catch {
      // Poll failures are silent — the automatic poll retries next round.
    } finally {
      setRefreshing(false)
    }
  }

  const sendRevision = async () => {
    if (!selected || !note.trim() || revisionSending) return
    setRevisionSending(true)
    setRevisionError(null)
    try {
      const res = await mw().museSendRevision(selected.jobId, note.trim())
      if (!res.ok) {
        setRevisionError(res.error ?? 'Send failed.')
        return
      }
      setNote('')
      setMuseJobs(await mw().museListJobs())
    } catch (err) {
      setRevisionError(err instanceof Error ? err.message : 'Send failed.')
    } finally {
      setRevisionSending(false)
    }
  }

  const sendContinuation = async () => {
    // Phase 17: the note is the optional video theme — an empty note
    // just means "standard recipe". The recipe request itself is the
    // action; only a send already in flight blocks a new one.
    if (!selected || continuationSending) return
    setContinuationSending(true)
    setContinuationError(null)
    try {
      const res = await mw().museSendContinuation(selected.jobId, continuationNote.trim())
      if (!res.ok) {
        setContinuationError(res.error ?? 'Send failed.')
        return
      }
      setContinuationNote('')
      setMuseJobs(await mw().museListJobs())
    } catch (err) {
      setContinuationError(err instanceof Error ? err.message : 'Send failed.')
    } finally {
      setContinuationSending(false)
    }
  }

  const deleteJob = async (jobId: string) => {
    if (deleting) return
    setDeleting(true)
    setDeleteError(null)
    try {
      const ok = await mw().museDeleteJob(jobId)
      if (!ok) {
        setDeleteError('Kiriman tidak ditemukan — mungkin sudah terhapus.')
        return
      }
      setConfirmingDelete(null)
      setConfirmingContinuationDelete(null)
      if (jobId === selected?.jobId) setSelectedId(null)
      setMuseJobs(await mw().museListJobs())
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Delete failed.')
    } finally {
      setDeleting(false)
    }
  }

  // Phase 17: locking runs the checklist. "Kunci" opens the panel;
  // the lock is only saved once a name is picked AND the Studio
  // settings tick is on. Unlocking still asks first — a locked
  // blueprint is a promise the user made to themselves; reopening it
  // should be deliberate. Unlocking clears the name + tick, so a
  // re-lock runs the checklist again from scratch.
  const openLockChecklist = () => {
    if (!selected || lockBusy || !eff?.blueprint) return
    setLockName(nameOptions[0] ?? selected.lockedName ?? '')
    setLockSettingsChecked(false)
    setLockError(null)
    setShowLockChecklist(true)
  }

  const saveLock = async () => {
    if (!selected || lockBusy || !lockName.trim() || !lockSettingsChecked) return
    setLockBusy(true)
    setLockError(null)
    try {
      const ok = await mw().museSetLocked(selected.jobId, true, lockName.trim(), true)
      if (!ok) {
        setLockError('Pilih nama channel dan konfirmasi setting YT Studio dulu.')
        return
      }
      setShowLockChecklist(false)
      setMuseJobs(await mw().museListJobs())
    } catch (err) {
      setLockError(err instanceof Error ? err.message : 'Lock failed.')
    } finally {
      setLockBusy(false)
    }
  }

  const toggleLock = async () => {
    if (!selected || lockBusy || !eff?.blueprint || !selected.locked) return
    if (!confirmingUnlock) {
      setConfirmingUnlock(true)
      return
    }
    setLockBusy(true)
    setLockError(null)
    try {
      const ok = await mw().museSetLocked(selected.jobId, false)
      if (!ok) {
        setLockError('Blueprint tidak bisa dibuka kuncinya.')
        return
      }
      setConfirmingUnlock(false)
      setMuseJobs(await mw().museListJobs())
    } catch (err) {
      setLockError(err instanceof Error ? err.message : 'Lock failed.')
    } finally {
      setLockBusy(false)
    }
  }

  // "Kirim ulang": re-fetch the video's metadata and send it as a fresh
  // job. Works for both a timed-out job and one whose bell ring failed.
  const resend = async () => {
    if (!selected || resending) return
    setResending(true)
    setResendError(null)
    try {
      const lookup = await mw().metadataLookup(`https://youtu.be/${selected.videoId}`)
      const summary = (lookup.kind === 'video' ? lookup.summary : null) as VideoSummary | null
      if (lookup.error || !summary) {
        setResendError(lookup.error?.message ?? 'Could not load the video again.')
        return
      }
      const sent = await mw().museSend(summary, 'muse-results')
      if (!sent.ok) {
        setResendError(sent.error ?? 'Send failed.')
        return
      }
      const fresh = await mw().museListJobs()
      setMuseJobs(fresh)
      setSelectedId(sent.jobId)
    } catch (err) {
      setResendError(err instanceof Error ? err.message : 'Send failed.')
    } finally {
      setResending(false)
    }
  }

  return (
    <ModuleShell
      title="Hasil Muse"
      description="Blueprints Muse builds from your Kirim ke Muse clicks — progress and results, right in the app. The blueprint also lands in the chat."
    >
      {parents.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={Sparkles}
            title="Belum ada kiriman"
            body="Open Video Scraper or Search Explorer, click Kirim ke Muse — the blueprint appears here once Muse writes it back. Jobs sent before v0.15.0 have no in-app result (their blueprint is only in the chat)."
            phase="Phase 15"
          />
        </div>
      ) : (
        <div className="mt-5 flex flex-col gap-4 lg:flex-row">
          {/* Thread list */}
          <div className="w-full shrink-0 lg:w-72">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
                Kiriman ({parents.length})
              </span>
              <button
                type="button"
                onClick={() => void refresh()}
                disabled={refreshing}
                className="inline-flex items-center gap-1 text-xs font-medium text-cyan-600 hover:underline disabled:opacity-50 dark:text-cyan-300"
              >
                <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
                {refreshing ? 'Mengecek…' : 'Cek sekarang'}
              </button>
            </div>
            {lastChecked ? (
              <p className="mb-2 text-xs text-zinc-400 dark:text-zinc-500">
                Terakhir dicek {formatWib(lastChecked.toISOString()) ?? ''}
              </p>
            ) : null}
            <div className="flex flex-col gap-2">
              {parents.map((job) => {
                const e = effectiveState(job, jobs)
                const to =
                  (e.status === 'pending' || e.status === 'working') &&
                  now - new Date(e.activeSince).getTime() > POLL_TIMEOUT_MS
                const b = statusBadge(e.status, to)
                const active = selected?.jobId === job.jobId
                const revCount = jobs.filter(
                  (j) => j.kind === 'revision' && j.parentJobId === job.jobId,
                ).length
                const contCount = jobs.filter(
                  (j) => j.kind === 'continuation' && j.parentJobId === job.jobId,
                ).length
                return (
                  <div
                    key={job.jobId}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedId(job.jobId)}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter' || ev.key === ' ') setSelectedId(job.jobId)
                    }}
                    className={`group relative cursor-pointer rounded-xl border p-3 text-left transition-colors ${
                      active
                        ? 'border-cyan-400/50 bg-cyan-400/10 dark:border-cyan-400/50'
                        : 'border-zinc-200 bg-white hover:border-zinc-300 dark:border-edge dark:bg-panel dark:hover:border-zinc-600'
                    }`}
                  >
                    <span className="block truncate pr-6 text-sm font-medium text-zinc-900 dark:text-zinc-50">
                      {job.title ?? job.videoId}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-zinc-500 dark:text-zinc-400">
                      {job.channelTitle ?? 'Unknown channel'} · {elapsedLabel(job.createdAt, now)}
                    </span>
                    <span className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${b.className}`}>
                        {b.label}
                      </span>
                      {job.locked ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/10 px-2 py-0.5 text-[11px] font-medium text-cyan-700 dark:text-cyan-300">
                          <Lock className="h-3 w-3" />
                          Terkunci{job.lockedName ? ` · ${job.lockedName}` : ''}
                        </span>
                      ) : null}
                      {e.revising ? (
                        <span className="text-[11px] text-cyan-600 dark:text-cyan-300">
                          sedang direvisi…
                        </span>
                      ) : null}
                      {revCount > 0 || contCount > 0 ? (
                        <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                          {[
                            revCount > 0 ? `${revCount} revisi` : null,
                            contCount > 0 ? `${contCount} resep` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      ) : null}
                    </span>
                    {confirmingDelete === job.jobId ? (
                      <span className="mt-2 flex items-center gap-2" onClick={(ev) => ev.stopPropagation()}>
                        <span className="text-xs text-red-600 dark:text-red-400">
                          Hapus thread ini? Revisi & lanjutan ikut terhapus.
                        </span>
                        <button
                          type="button"
                          onClick={() => void deleteJob(job.jobId)}
                          disabled={deleting}
                          className="shrink-0 rounded-md bg-red-600 px-2 py-1 text-[11px] font-medium text-white disabled:opacity-50"
                        >
                          Ya, hapus
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmingDelete(null)}
                          className="shrink-0 rounded-md border border-zinc-300 px-2 py-1 text-[11px] font-medium text-zinc-600 dark:border-zinc-600 dark:text-zinc-300"
                        >
                          Batal
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        title="Hapus kiriman ini"
                        aria-label={`Hapus ${job.title ?? job.videoId}`}
                        onClick={(ev) => {
                          ev.stopPropagation()
                          setConfirmingDelete(job.jobId)
                        }}
                        className="absolute right-2 top-2 rounded-md p-1.5 text-zinc-400 opacity-0 transition-opacity hover:bg-red-500/10 hover:text-red-500 focus:opacity-100 group-hover:opacity-100 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
            {deleteError ? (
              <p className="mt-2 text-xs text-red-600 dark:text-red-400">{deleteError}</p>
            ) : null}
          </div>

          {/* Detail */}
          {selected && eff && badge ? (
            <div className="min-w-0 flex-1 rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <a
                    href={`https://youtu.be/${selected.videoId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-base font-semibold text-zinc-900 hover:text-cyan-600 dark:text-zinc-50 dark:hover:text-cyan-300"
                  >
                    {selected.title ?? selected.videoId}
                  </a>
                  <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">
                    {selected.channelTitle ?? 'Unknown channel'} · dikirim{' '}
                    {formatWib(selected.createdAt) ?? '—'}
                  </p>
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${badge.className}`}>
                  {badge.label}
                </span>
              </div>

              {/* Stage progress */}
              <div className="mt-4">
                <div className="flex items-center gap-0">
                  {STAGES.map((label, idx) => {
                    const done = stage >= 0 && idx <= stage
                    const current = stage === idx
                    return (
                      <div key={label} className="flex flex-1 items-center last:flex-none">
                        <div className="flex flex-col items-center gap-1">
                          <span
                            className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                              done
                                ? 'bg-cyan-600 text-white'
                                : 'border border-zinc-300 bg-white text-zinc-400 dark:border-zinc-600 dark:bg-panel dark:text-zinc-500'
                            } ${current ? 'animate-pulse ring-4 ring-cyan-400/20' : ''}`}
                          >
                            {done ? '✓' : idx + 1}
                          </span>
                          <span
                            className={`whitespace-nowrap text-[11px] ${
                              current
                                ? 'font-semibold text-cyan-700 dark:text-cyan-300'
                                : 'text-zinc-400 dark:text-zinc-500'
                            }`}
                          >
                            {label}
                          </span>
                        </div>
                        {idx < STAGES.length - 1 ? (
                          <div
                            className={`mx-1 mb-4 h-0.5 flex-1 rounded ${
                              stage > idx ? 'bg-cyan-600' : 'bg-zinc-200 dark:bg-zinc-700'
                            }`}
                          />
                        ) : null}
                      </div>
                    )
                  })}
                </div>
                <p className="mt-1 text-xs text-zinc-400 dark:text-zinc-500">
                  {eff.status === 'done'
                    ? 'Blueprint selesai — juga terkirim di chat.'
                    : eff.status === 'failed'
                      ? 'Muse gagal membangun blueprint.'
                      : timedOut
                        ? `Sudah ${elapsedLabel(eff.activeSince, now)} tanpa jawaban — coba Kirim ulang di bawah.`
                        : eff.revising
                          ? 'Muse sedang merevisi blueprint ini…'
                          : eff.status === 'working'
                            ? 'Muse sedang bekerja…'
                            : 'Bel sudah bunyi, menunggu Muse mengambil job…'}
                </p>
              </div>

              {/* Blueprint / waiting / error */}
              {eff.blueprint ? (
                <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-edge dark:bg-panel2">
                  {/* Sticky action bar: copy / download / lock / delete */}
                  <div className="sticky top-0 z-10 -mx-4 -mt-4 mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50 px-4 py-2 dark:border-edge dark:bg-panel2">
                    <span className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
                      Blueprint{eff.revisionNote ? ' (hasil revisi)' : ''}
                      {selected.locked ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/10 px-2 py-0.5 normal-case tracking-normal text-[11px] font-medium text-cyan-700 dark:text-cyan-300">
                          <Lock className="h-3 w-3" />
                          Terkunci{selected.lockedName ? ` · ${selected.lockedName}` : ''}
                        </span>
                      ) : null}
                    </span>
                    <span className="flex flex-wrap items-center gap-1">
                      <CopyButton text={eff.blueprint} label="Copy blueprint" />
                      <button
                        type="button"
                        onClick={() =>
                          downloadMarkdown(
                            `blueprint-${selected.videoId}.md`,
                            eff.blueprint ?? '',
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-xs font-medium text-zinc-600 hover:bg-white dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-panel"
                      >
                        <Download className="h-3.5 w-3.5" />
                        .md
                      </button>
                      <button
                        type="button"
                        onClick={() => (selected.locked ? void toggleLock() : openLockChecklist())}
                        disabled={!eff.blueprint || lockBusy}
                        title={
                          selected.locked
                            ? 'Buka kunci untuk revisi lagi'
                            : 'Kunci blueprint — pilih nama + konfirmasi setting dulu'
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-xs font-medium text-zinc-600 hover:bg-white disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-panel"
                      >
                        {selected.locked ? (
                          <LockOpen className="h-3.5 w-3.5" />
                        ) : (
                          <Lock className="h-3.5 w-3.5" />
                        )}
                        {selected.locked ? 'Buka kunci' : 'Kunci'}
                      </button>
                      {confirmingDelete === selected.jobId ? (
                        <span className="inline-flex items-center gap-1">
                          <span className="text-xs text-red-600 dark:text-red-400">Yakin hapus?</span>
                          <button
                            type="button"
                            onClick={() => void deleteJob(selected.jobId)}
                            disabled={deleting}
                            className="rounded-md bg-red-600 px-2 py-1 text-xs font-medium text-white disabled:opacity-50"
                          >
                            Ya, hapus
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmingDelete(null)}
                            className="rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium text-zinc-600 dark:border-zinc-600 dark:text-zinc-300"
                          >
                            Batal
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmingDelete(selected.jobId)}
                          title="Hapus kiriman ini (revisi & lanjutan ikut terhapus)"
                          className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-xs font-medium text-zinc-600 hover:bg-red-500/10 hover:text-red-600 dark:border-zinc-700 dark:text-zinc-300 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Hapus
                        </button>
                      )}
                    </span>
                  </div>
                  {confirmingUnlock ? (
                    <p className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                      <span>
                        Buka kunci? Blueprint bisa direvisi lagi — lanjutan yang sudah ada tetap tersimpan.
                      </span>
                      <button
                        type="button"
                        onClick={() => void toggleLock()}
                        disabled={lockBusy}
                        className="rounded-md bg-amber-600 px-2 py-1 text-[11px] font-medium text-white disabled:opacity-50"
                      >
                        Ya, buka kunci
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingUnlock(false)}
                        className="rounded-md border border-amber-500/40 px-2 py-1 text-[11px] font-medium"
                      >
                        Batal
                      </button>
                    </p>
                  ) : null}
                  {/* Phase 17: lock checklist — a name + the Studio
                      settings tick are both required before the lock
                      can be saved. The locked name is what every
                      recipe uses from here on. */}
                  {showLockChecklist && !selected.locked ? (
                    <div className="mb-2 rounded-lg border border-cyan-400/40 bg-cyan-400/10 p-3">
                      <p className="text-xs font-semibold text-cyan-800 dark:text-cyan-200">
                        Kunci blueprint — ceklis dulu
                      </p>
                      <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">
                        1. Pilih nama channel yang dipakai di semua resep video.
                      </p>
                      {nameOptions.length > 0 ? (
                        <div className="mt-2 flex flex-col gap-1.5" role="radiogroup" aria-label="Nama channel">
                          {nameOptions.map((name) => (
                            <label
                              key={name}
                              className="flex cursor-pointer items-center gap-2 text-sm text-zinc-800 dark:text-zinc-100"
                            >
                              <input
                                type="radio"
                                name="lock-channel-name"
                                value={name}
                                checked={lockName === name}
                                onChange={() => setLockName(name)}
                                className="h-4 w-4 accent-cyan-500"
                              />
                              <span className="font-medium">{name}</span>
                            </label>
                          ))}
                        </div>
                      ) : (
                        <input
                          type="text"
                          value={lockName}
                          onChange={(e) => setLockName(e.target.value)}
                          placeholder="Nama channel…"
                          aria-label="Nama channel"
                          className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-cyan-400 focus:outline-none dark:border-zinc-700 dark:bg-panel2 dark:text-zinc-50"
                        />
                      )}
                      <label className="mt-3 flex cursor-pointer items-start gap-2 text-xs text-zinc-700 dark:text-zinc-200">
                        <input
                          type="checkbox"
                          checked={lockSettingsChecked}
                          onChange={(e) => setLockSettingsChecked(e.target.checked)}
                          className="mt-0.5 h-4 w-4 shrink-0 accent-cyan-500"
                        />
                        <span>
                          2. Setting YT Studio sudah diterapkan — kategori, bahasa, dan
                          deskripsi channel dari blueprint ini sudah dipasang.
                        </span>
                      </label>
                      <div className="mt-3 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void saveLock()}
                          disabled={!lockName.trim() || !lockSettingsChecked || lockBusy}
                          className="rounded-md bg-cyan-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                        >
                          {lockBusy ? 'Menyimpan…' : 'Simpan kunci'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowLockChecklist(false)}
                          className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-600 dark:border-zinc-600 dark:text-zinc-300"
                        >
                          Batal
                        </button>
                      </div>
                    </div>
                  ) : null}
                  {lockError ? (
                    <p className="mb-2 text-xs text-red-600 dark:text-red-400">{lockError}</p>
                  ) : null}
                  {sections.map((section, idx) => {
                    const copy =
                      section.title === '' ? null : extractSectionCopy(section.title, section.body)
                    return (
                      <div key={`${section.title}-${idx}`} className={idx === 0 ? '' : 'mt-4'}>
                        {section.title !== '' ? (
                          <div className="mb-1 flex items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                              {section.title}
                            </h3>
                            {copy ? <CopyButton text={copy.text} label={copy.label} /> : null}
                          </div>
                        ) : null}
                        <MarkdownView text={section.body} />
                      </div>
                    )
                  })}
                </div>
              ) : eff.status === 'failed' ? (
                <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-700 dark:text-red-300">
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{eff.error ?? 'Muse gagal membangun blueprint.'}</span>
                </div>
              ) : (
                <div className="mt-4 flex items-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-400/10 px-3 py-2.5 text-sm text-cyan-700 dark:text-cyan-300">
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                  <span>
                    {eff.revising
                      ? 'Muse sedang merevisi blueprint ini — versi lama tetap tampil di bawah begitu revisi selesai.'
                      : 'Blueprint belum sampai. Aplikasi mengecek bel tiap 10 detik selagi ada job yang menunggu.'}
                  </span>
                </div>
              )}

              {/* Timeout / failed → Kirim ulang */}
              {timedOut || eff.status === 'failed' ? (
                <div className="mt-4">
                  <button
                    type="button"
                    onClick={() => void resend()}
                    disabled={resending}
                    className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-cyan-500 disabled:opacity-50"
                  >
                    {resending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RotateCcw className="h-4 w-4" />
                    )}
                    {resending ? 'Mengirim ulang…' : 'Kirim ulang'}
                  </button>
                  {resendError ? (
                    <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{resendError}</p>
                  ) : null}
                </div>
              ) : null}

              {/* Recipes (Phase 17, was "Lanjutan" in Phase 16) */}
              {continuations.length > 0 ? (
                <div className="mt-5 border-t border-zinc-200 pt-4 dark:border-edge">
                  <span className="text-xs font-medium uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
                    Resep video ({continuations.length})
                  </span>
                  <div className="mt-2 flex flex-col gap-2">
                    {continuations.map((c, i) => (
                      <div
                        key={c.jobId}
                        className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-edge dark:bg-panel2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="text-sm font-medium text-zinc-900 dark:text-zinc-50">
                              Video ke-{i + 1}
                            </span>
                            <span className="ml-2 rounded-full bg-zinc-500/10 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                              {c.status === 'done'
                                ? 'Selesai'
                                : c.status === 'failed'
                                  ? 'Gagal'
                                  : c.status === 'working'
                                    ? 'Muse bekerja'
                                    : 'Menunggu Muse'}
                            </span>
                            {c.revisionNote ? (
                              <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">
                                “{c.revisionNote}” · {elapsedLabel(c.createdAt, now)}
                              </p>
                            ) : null}
                          </div>
                          <span className="flex shrink-0 items-center gap-1">
                            <CopyButton text={c.blueprint} label="Salin" />
                            {confirmingContinuationDelete === c.jobId ? (
                              <span className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void deleteJob(c.jobId)}
                                  disabled={deleting}
                                  className="rounded-md bg-red-600 px-2 py-1 text-[11px] font-medium text-white disabled:opacity-50"
                                >
                                  Hapus
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmingContinuationDelete(null)}
                                  className="rounded-md border border-zinc-300 px-2 py-1 text-[11px] font-medium text-zinc-600 dark:border-zinc-600 dark:text-zinc-300"
                                >
                                  Batal
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                title="Hapus lanjutan ini"
                                onClick={() => setConfirmingContinuationDelete(c.jobId)}
                                className="rounded-md p-1.5 text-zinc-400 hover:bg-red-500/10 hover:text-red-500 dark:hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </span>
                        </div>
                        {c.blueprint ? (
                          <div className="mt-2">
                            <MarkdownView text={cleanBlueprintText(c.blueprint)} />
                          </div>
                        ) : c.error ? (
                          <p className="mt-2 text-xs text-red-600 dark:text-red-400">{c.error}</p>
                        ) : (
                          <p className="mt-2 flex items-center gap-2 text-xs text-cyan-700 dark:text-cyan-300">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Muse sedang menyiapkan resep video…
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Revision box (unlocked) / recipe box (locked) */}
              {eff.blueprint && !timedOut ? (
                <div className="mt-5 border-t border-zinc-200 pt-4 dark:border-edge">
                  {selected.locked ? (
                    <>
                      <label
                        htmlFor="muse-continuation-note"
                        className="text-xs font-medium uppercase tracking-wide text-zinc-400 dark:text-zinc-500"
                      >
                        Resep video ke-{nextRecipeNo}
                      </label>
                      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                        Blueprint terkunci
                        {selected.lockedName ? ` sebagai ${selected.lockedName}` : ''} — Muse
                        buatkan resep lengkap: judul, deskripsi, tag, kategori + thumbnail
                        yang beda dari sumber dan video sebelumnya.
                      </p>
                      <textarea
                        id="muse-continuation-note"
                        value={continuationNote}
                        onChange={(e) => setContinuationNote(e.target.value)}
                        rows={3}
                        placeholder="Tema video (opsional) — contoh: genre trap, mood santai. Kosongkan untuk resep standar…"
                        className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-cyan-400 focus:outline-none dark:border-zinc-700 dark:bg-panel2 dark:text-zinc-50"
                      />
                      <div className="mt-2 flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => void sendContinuation()}
                          disabled={continuationSending}
                          className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-cyan-500 disabled:opacity-50"
                        >
                          {continuationSending ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Send className="h-4 w-4" />
                          )}
                          {continuationSending ? 'Mengirim…' : `Buatkan resep video ke-${nextRecipeNo}`}
                        </button>
                        <span className="text-xs text-zinc-400 dark:text-zinc-500">
                          Hasilnya muncul di bawah blueprint ini.
                        </span>
                      </div>
                      {continuationError ? (
                        <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{continuationError}</p>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <label
                        htmlFor="muse-revision-note"
                        className="text-xs font-medium uppercase tracking-wide text-zinc-400 dark:text-zinc-500"
                      >
                        Revisi
                      </label>
                      {eff.revising ? (
                        <p className="mt-2 flex items-center gap-2 text-sm text-cyan-700 dark:text-cyan-300">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Muse sedang merevisi: “{eff.revisionNote}”
                        </p>
                      ) : (
                        <>
                          <textarea
                            id="muse-revision-note"
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            rows={3}
                            placeholder="Contoh: ganti nama channelnya, yang pertama terlalu generic…"
                            className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-cyan-400 focus:outline-none dark:border-zinc-700 dark:bg-panel2 dark:text-zinc-50"
                          />
                          <div className="mt-2 flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => void sendRevision()}
                              disabled={!note.trim() || revisionSending}
                              className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-cyan-500 disabled:opacity-50"
                            >
                              {revisionSending ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Send className="h-4 w-4" />
                              )}
                              {revisionSending ? 'Mengirim…' : 'Kirim revisi'}
                            </button>
                            <span className="text-xs text-zinc-400 dark:text-zinc-500">
                              Blueprint baru menimpa yang lama. Kunci blueprint kalau sudah final.
                            </span>
                          </div>
                          {revisionError ? (
                            <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{revisionError}</p>
                          ) : null}
                        </>
                      )}
                      {eff.revisionFailed ? (
                        <p className="mt-2 flex items-start gap-1.5 text-xs text-red-600 dark:text-red-400">
                          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          Revisi terakhir gagal{eff.error ? `: ${eff.error}` : ''} — kirim lagi di atas.
                        </p>
                      ) : null}
                    </>
                  )}
                  {revisions.length > 0 ? (
                    <div className="mt-3">
                      <span className="text-xs font-medium uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
                        Revisi yang dikirim ({revisions.length})
                      </span>
                      <ul className="mt-1.5 flex flex-col gap-1">
                        {revisions.map((r) => (
                          <li
                            key={r.jobId}
                            className="rounded-lg border border-zinc-200 px-3 py-2 text-xs text-zinc-600 dark:border-edge dark:text-zinc-300"
                          >
                            <span className="font-medium text-zinc-900 dark:text-zinc-50">
                              {r.status === 'done'
                                ? 'Selesai'
                                : r.status === 'failed'
                                  ? 'Gagal'
                                  : r.status === 'working'
                                    ? 'Muse bekerja'
                                    : 'Menunggu Muse'}
                            </span>
                            {' — '}
                            {r.revisionNote ?? ''}{' '}
                            <span className="text-zinc-400 dark:text-zinc-500">
                              ({elapsedLabel(r.createdAt, now)})
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : !eff.blueprint ? (
                <p className="mt-4 text-xs text-zinc-400 dark:text-zinc-500">
                  Kolom revisi muncul begitu blueprint pertama selesai.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </ModuleShell>
  )
}
