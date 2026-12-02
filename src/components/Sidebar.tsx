import {
  Archive,
  Braces,
  Dna,
  Download,
  History,
  Image,
  Layers,
  LayoutDashboard,
  ListVideo,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Search,
  Settings,
  Sparkles,
  Tv,
  Video,
} from 'lucide-react'
import { useState } from 'react'
import type { ModuleId } from '../../shared/mwApi'
import { MODULES } from '../lib/modules'
import { useAppStore } from '../lib/store'

const ICONS: Record<ModuleId, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  video: Video,
  channel: Tv,
  playlist: ListVideo,
  bulk: Layers,
  search: Search,
  downloader: Download,
  'muse-results': Sparkles,
  thumbnails: Image,
  archive: Archive,
  api: Braces,
  history: History,
  dna: Dna,
  settings: Settings,
}

const COLLAPSED_KEY = 'bringas-sidebar-collapsed'

/**
 * Neon hacker sidebar (Phase 16): collapsible (icons only), cyan active
 * state with a glow bar, gradient brand mark. Collapse preference is
 * kept in localStorage — it is a layout choice, not app data.
 */
export function Sidebar() {
  const page = useAppStore((s) => s.page)
  const setPage = useAppStore((s) => s.setPage)
  const serviceStatus = useAppStore((s) => s.serviceStatus)
  const appInfo = useAppStore((s) => s.appInfo)
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(COLLAPSED_KEY) === '1'
    } catch {
      return false
    }
  })

  const toggleCollapsed = () => {
    setCollapsed((v) => {
      const next = !v
      try {
        window.localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0')
      } catch {
        // Layout preference only — ignore storage failures.
      }
      return next
    })
  }

  const dot =
    serviceStatus.state === 'online'
      ? 'bg-emerald-400'
      : serviceStatus.state === 'checking'
        ? 'bg-amber-400 animate-pulse'
        : 'bg-red-400'
  const statusText =
    serviceStatus.state === 'online'
      ? 'Proxy online'
      : serviceStatus.state === 'checking'
        ? 'Checking proxy…'
        : serviceStatus.state === 'offline'
          ? 'Proxy offline'
          : 'Proxy error'

  return (
    <aside
      className={`flex shrink-0 flex-col border-r border-zinc-200 bg-white transition-all dark:border-edge dark:bg-panel ${
        collapsed ? 'w-16' : 'w-60'
      }`}
    >
      <div className={`flex items-center gap-3 pb-4 pt-5 ${collapsed ? 'justify-center px-2' : 'px-4'}`}>
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-400 to-fuchsia-500 text-zinc-950 shadow-[0_0_16px_rgba(34,211,238,0.35)]">
          <Play className="h-5 w-5 fill-current" />
        </div>
        {collapsed ? null : (
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold leading-tight text-zinc-900 dark:text-zinc-50">
              BRINGAS METADATA
            </p>
            <p className="text-[11px] font-medium uppercase tracking-widest text-cyan-600 dark:text-cyan-300">
              v{appInfo?.version ?? '0.2.0'}
            </p>
          </div>
        )}
        {collapsed ? null : (
          <button
            type="button"
            onClick={toggleCollapsed}
            title="Ciutkan sidebar"
            aria-label="Ciutkan sidebar"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/5 dark:hover:text-zinc-200"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}
      </div>

      <nav className={`flex-1 space-y-0.5 overflow-y-auto py-2 ${collapsed ? 'px-2' : 'px-3'}`}>
        {MODULES.map((m) => {
          const Icon = ICONS[m.id]
          const active = page === m.id
          return (
            <button
              key={m.id}
              type="button"
              title={collapsed ? m.label : undefined}
              onClick={() => setPage(m.id)}
              className={
                collapsed
                  ? `relative flex w-full items-center justify-center rounded-lg px-2 py-2.5 ${
                      active
                        ? 'bg-cyan-400/10 text-cyan-600 dark:text-cyan-300'
                        : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-zinc-100'
                    }`
                  : `relative flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                      active
                        ? 'bg-cyan-400/10 font-medium text-cyan-700 dark:text-cyan-300'
                        : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-zinc-100'
                    }`
              }
            >
              {active ? (
                <span className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.8)]" />
              ) : null}
              <Icon className="h-4 w-4 shrink-0" />
              {collapsed ? null : <span className="truncate">{m.label}</span>}
              {!collapsed && active ? (
                <span className="ml-auto h-1.5 w-1.5 rounded-full bg-cyan-400" />
              ) : null}
            </button>
          )
        })}
      </nav>

      {collapsed ? (
        <div className="flex flex-col items-center gap-2 border-t border-zinc-200 px-2 py-3 dark:border-edge">
          <button
            type="button"
            onClick={toggleCollapsed}
            title="Bentangkan sidebar"
            aria-label="Bentangkan sidebar"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/5 dark:hover:text-zinc-200"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
          <span className={`h-2 w-2 rounded-full ${dot}`} title={statusText} />
        </div>
      ) : (
        <div className="border-t border-zinc-200 px-4 py-3 dark:border-edge">
          <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
            <span className={`h-2 w-2 rounded-full ${dot}`} />
            <span className="truncate">{statusText}</span>
          </div>
          <p className="mt-1 truncate text-[11px] text-zinc-400 dark:text-zinc-500">
            ytapi.apps.mattw.io
          </p>
        </div>
      )}
    </aside>
  )
}
