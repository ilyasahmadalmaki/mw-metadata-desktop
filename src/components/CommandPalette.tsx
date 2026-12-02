import { useEffect, useMemo, useRef, useState } from 'react'
import { MODULES } from '../lib/modules'
import { useAppStore } from '../lib/store'

/**
 * Command palette (Phase 16, Ctrl+K): jump to any module without hunting
 * the sidebar. Filters by label/description, arrow keys + Enter to pick,
 * Esc or backdrop click to close. Opens from the topbar button or
 * Ctrl/Cmd+K anywhere in the app.
 */
export function CommandPalette() {
  const open = useAppStore((s) => s.paletteOpen)
  const setOpen = useAppStore((s) => s.setPaletteOpen)
  const setPage = useAppStore((s) => s.setPage)
  const [query, setQuery] = useState('')
  const [activeIdx, setActiveIdx] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (q === '') return MODULES
    return MODULES.filter(
      (m) =>
        m.label.toLowerCase().includes(q) || m.description.toLowerCase().includes(q),
    )
  }, [query])

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActiveIdx(0)
    // Focus after mount so typing filters immediately.
    const t = window.setTimeout(() => inputRef.current?.focus(), 0)
    return () => window.clearTimeout(t)
  }, [open ])

  useEffect(() => {
    setActiveIdx(0)
  }, [query])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        useAppStore.getState().setPaletteOpen(!useAppStore.getState().paletteOpen)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!open) return null

  const pick = (idx: number) => {
    const m = results[idx]
    if (!m) return
    setPage(m.id)
    setOpen(false)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-24 backdrop-blur-sm"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-xl border border-cyan-400/30 bg-white shadow-[0_0_40px_rgba(34,211,238,0.25)] dark:border-edge dark:bg-panel"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false)
            else if (e.key === 'ArrowDown') {
              e.preventDefault()
              setActiveIdx((i) => Math.min(results.length - 1, i + 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActiveIdx((i) => Math.max(0, i - 1))
            } else if (e.key === 'Enter') {
              pick(activeIdx)
            }
          }}
          placeholder="Lompat ke modul… (ketik nama, mis. Hasil Muse)"
          className="w-full border-b border-zinc-200 bg-transparent px-4 py-3 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 dark:border-edge dark:text-zinc-50"
        />
        <ul className="max-h-72 overflow-y-auto py-1">
          {results.length === 0 ? (
            <li className="px-4 py-3 text-sm text-zinc-500 dark:text-zinc-400">
              Tidak ada modul yang cocok.
            </li>
          ) : (
            results.map((m, idx) => (
              <li key={m.id}>
                <button
                  type="button"
                  onClick={() => pick(idx)}
                  onMouseEnter={() => setActiveIdx(idx)}
                  className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm ${
                    idx === activeIdx
                      ? 'bg-cyan-400/10 text-cyan-700 dark:text-cyan-300'
                      : 'text-zinc-700 dark:text-zinc-200'
                  }`}
                >
                  <span className="font-medium">{m.label}</span>
                  <span className="truncate text-xs text-zinc-400 dark:text-zinc-500">
                    {m.description}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
        <p className="border-t border-zinc-200 px-4 py-2 text-[11px] text-zinc-400 dark:border-edge dark:text-zinc-500">
          ↑↓ pilih · Enter buka · Esc tutup · Ctrl+K buka/tutup
        </p>
      </div>
    </div>
  )
}
