import type { ReactNode } from 'react'
import { CopyButton } from './CopyButton'

/**
 * Label/value rows. A null/undefined value renders as explicitly missing —
 * the brief requires unavailable fields to be distinguishable from real zeros.
 * Pass `copyText` to put a copy button after the value; it copies `copyText`
 * (usually the same string shown, or the raw value behind a formatted one).
 */
export function Field({
  label,
  value,
  mono,
  copyText,
  children,
}: {
  label: string
  value?: string | number | null
  mono?: boolean
  copyText?: string | null
  children?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-zinc-100 py-2.5 last:border-0 sm:flex-row sm:items-baseline sm:gap-4 dark:border-white/5">
      <span className="w-44 shrink-0 text-xs font-medium uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
        {label}
      </span>
      {children ?? (
        <span className="flex min-w-0 flex-1 items-baseline gap-1">
          <span
            className={
              value === null || value === undefined
                ? 'text-sm italic text-zinc-400 dark:text-zinc-500'
                : `min-w-0 flex-1 text-sm text-zinc-900 dark:text-zinc-100 ${mono ? 'font-mono text-xs break-all' : ''}`
            }
          >
            {value === null || value === undefined ? 'Not provided by YouTube' : value}
          </span>
          <CopyButton text={copyText ?? (typeof value === 'string' ? value : null)} />
        </span>
      )}
    </div>
  )
}

export function StatCard({
  label,
  value,
  sub,
  copyText,
}: {
  label: string
  value: string
  sub?: string
  copyText?: string | null
}) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-edge dark:bg-panel">
      <p className="flex items-start justify-between gap-1">
        <span className="truncate text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          {value}
        </span>
        <CopyButton text={copyText} className="mt-0.5" />
      </p>
      <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{label}</p>
      {sub ? <p className="mt-0.5 text-[11px] text-zinc-400 dark:text-zinc-500">{sub}</p> : null}
    </div>
  )
}

/** Format a YouTube count string ("1234567") with thousands separators. */
export function formatCount(value: string | null | undefined): string {
  if (value === null || value === undefined) return '—'
  const n = Number(value)
  if (!Number.isFinite(n)) return value
  return n.toLocaleString('en-US')
}
