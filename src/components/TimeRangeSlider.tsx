/**
 * Dual-thumb time range slider for the Downloader's "More options" panel
 * (Phase 13) — picking a time range by dragging, the way ytDownloader
 * does it, instead of typing "mm:ss" by hand.
 *
 * Two overlapping native <input type="range"> elements (one per handle)
 * give free keyboard support (arrow keys) and dragging; the visible
 * track + highlighted selection are plain divs underneath. Clicking the
 * track moves the nearest handle there. Full-video selection is stored
 * as null/null (no --download-sections is sent).
 */
import type { PointerEvent as ReactPointerEvent } from 'react'

interface TimeRangeSliderProps {
  durationSeconds: number
  startSeconds: number | null
  endSeconds: number | null
  onChange: (startSeconds: number | null, endSeconds: number | null) => void
  disabled?: boolean
}

function formatMmSs(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600)
  const m = Math.floor((totalSeconds % 3600) / 60)
  const s = Math.floor(totalSeconds % 60)
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m)
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

export function TimeRangeSlider({
  durationSeconds,
  startSeconds,
  endSeconds,
  onChange,
  disabled = false,
}: TimeRangeSliderProps) {
  const start = startSeconds ?? 0
  const end = endSeconds ?? durationSeconds
  const isFull = start === 0 && end === durationSeconds

  const apply = (nextStart: number, nextEnd: number) => {
    const s = Math.max(0, Math.min(nextStart, nextEnd))
    const e = Math.min(durationSeconds, Math.max(nextEnd, s))
    if (s === 0 && e === durationSeconds) onChange(null, null)
    else onChange(s, e)
  }

  const handleStart = (value: number) => apply(value, end)
  const handleEnd = (value: number) => apply(start, value)

  const moveNearest = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled) return
    // Pointer-down on a thumb bubbles up here — let the native input own it.
    if ((e.target as HTMLElement).tagName === 'INPUT') return
    const rect = e.currentTarget.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const seconds = Math.round(ratio * durationSeconds)
    if (Math.abs(seconds - start) <= Math.abs(seconds - end)) handleStart(seconds)
    else handleEnd(seconds)
  }

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span id="dl-range-start-label" className="text-sm font-medium tabular-nums text-zinc-900 dark:text-zinc-50">
          {formatMmSs(start)}
        </span>
        <button
          type="button"
          className="text-xs font-medium text-violet-600 hover:text-violet-500 disabled:opacity-60 dark:text-violet-400"
          onClick={() => onChange(null, null)}
          disabled={disabled || isFull}
        >
          Full video
        </button>
        <span id="dl-range-end-label" className="text-sm font-medium tabular-nums text-zinc-900 dark:text-zinc-50">
          {formatMmSs(end)}
        </span>
      </div>
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- track click moves the nearest handle */}
      <div className="relative mt-1 h-6 cursor-pointer" onPointerDown={moveNearest}>
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-zinc-200 dark:bg-white/10" />
        <div
          className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-violet-600"
          style={{
            left: `${(start / durationSeconds) * 100}%`,
            width: `${((end - start) / durationSeconds) * 100}%`,
          }}
        />
        <input
          id="dl-range-start"
          type="range"
          min={0}
          max={durationSeconds}
          step={1}
          value={start}
          aria-label="Range start time"
          disabled={disabled}
          onChange={(e) => handleStart(Number(e.target.value))}
          className="dual-range absolute inset-0 h-6 w-full"
        />
        <input
          id="dl-range-end"
          type="range"
          min={0}
          max={durationSeconds}
          step={1}
          value={end}
          aria-label="Range end time"
          disabled={disabled}
          onChange={(e) => handleEnd(Number(e.target.value))}
          className="dual-range absolute inset-0 h-6 w-full"
        />
      </div>
      <div className="flex justify-between text-xs text-zinc-500 dark:text-zinc-400">
        <span>0:00</span>
        <span>{formatMmSs(durationSeconds)}</span>
      </div>
    </div>
  )
}
