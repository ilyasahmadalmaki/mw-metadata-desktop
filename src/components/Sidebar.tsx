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
  Play,
  Search,
  Settings,
  Sparkles,
  Tv,
  Video,
} from 'lucide-react'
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

export function Sidebar() {
  const page = useAppStore((s) => s.page)
  const setPage = useAppStore((s) => s.setPage)
  const serviceStatus = useAppStore((s) => s.serviceStatus)
  const appInfo = useAppStore((s) => s.appInfo)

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
    <aside className="flex w-60 shrink-0 flex-col border-r border-zinc-200 bg-white dark:border-edge dark:bg-panel">
      <div className="flex items-center gap-3 px-4 pb-4 pt-5">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-violet-600 text-white">
          <Play className="h-5 w-5 fill-current" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold leading-tight text-zinc-900 dark:text-zinc-50">
            BRINGAS METADATA
          </p>
          <p className="text-[11px] font-medium uppercase tracking-widest text-violet-600 dark:text-violet-400">
            v{appInfo?.version ?? '0.2.0'}
          </p>
        </div>
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-2">
        {MODULES.map((m) => {
          const Icon = ICONS[m.id]
          const active = page === m.id
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setPage(m.id)}
              className={
                active
                  ? 'flex w-full items-center gap-3 rounded-lg bg-violet-600/10 px-3 py-2 text-left text-sm font-medium text-violet-700 dark:bg-violet-500/10 dark:text-violet-300'
                  : 'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-zinc-100'
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{m.label}</span>
              {active && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-violet-500" />}
            </button>
          )
        })}
      </nav>

      <div className="border-t border-zinc-200 px-4 py-3 dark:border-edge">
        <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
          <span className={`h-2 w-2 rounded-full ${dot}`} />
          <span className="truncate">{statusText}</span>
        </div>
        <p className="mt-1 truncate text-[11px] text-zinc-400 dark:text-zinc-500">
          ytapi.apps.mattw.io
        </p>
      </div>
    </aside>
  )
}
