import { Copy, Minus, Moon, RefreshCw, Search, Sun, X } from 'lucide-react'
import { CommandPalette } from './CommandPalette'
import { moduleMeta } from '../lib/modules'
import { mw } from '../lib/mw'
import { useAppStore } from '../lib/store'

export function Topbar() {
  const page = useAppStore((s) => s.page)
  const theme = useAppStore((s) => s.theme)
  const setTheme = useAppStore((s) => s.setTheme)
  const setPaletteOpen = useAppStore((s) => s.setPaletteOpen)
  const serviceStatus = useAppStore((s) => s.serviceStatus)
  const setServiceStatus = useAppStore((s) => s.setServiceStatus)
  const maximized = useAppStore((s) => s.maximized)
  const meta = moduleMeta(page)

  const refreshStatus = async () => {
    setServiceStatus({
      state: 'checking',
      latencyMs: null,
      checkedAt: null,
      message: 'Checking proxy…',
    })
    try {
      setServiceStatus(await mw().checkServiceStatus())
    } catch (err) {
      setServiceStatus({
        state: 'error',
        latencyMs: null,
        checkedAt: new Date().toISOString(),
        message: err instanceof Error ? err.message : 'Status check failed',
      })
    }
  }

  const toggleTheme = async () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    try {
      const saved = await mw().saveSettings({ theme: next })
      useAppStore.getState().setSettings(saved)
    } catch {
      // Theme still applies for this session; persistence retries on next save.
    }
  }

  const pill =
    serviceStatus.state === 'online'
      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
      : serviceStatus.state === 'checking'
        ? 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400'
        : 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400'

  return (
    <header className="drag-region flex h-12 shrink-0 items-center gap-3 border-b border-zinc-200 bg-white px-4 dark:border-edge dark:bg-panel">
      <div className="min-w-0">
        <h1 className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-50">
          {meta.label}
        </h1>
        <p className="hidden truncate text-[11px] text-zinc-500 md:block dark:text-zinc-400">
          {meta.description}
        </p>
      </div>

      <div className="no-drag ml-auto flex items-center gap-2">
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          title="Lompat ke modul (Ctrl+K)"
          className="hidden items-center gap-2 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs text-zinc-500 transition-colors hover:border-cyan-400/50 hover:text-cyan-600 sm:flex dark:border-edge dark:text-zinc-400 dark:hover:text-cyan-300"
        >
          <Search className="h-3.5 w-3.5" />
          <span>Cari modul…</span>
          <kbd className="rounded border border-zinc-200 bg-zinc-100 px-1 font-mono text-[10px] dark:border-edge dark:bg-white/5">
            Ctrl K
          </kbd>
        </button>

        <button
          type="button"
          onClick={() => void refreshStatus()}
          title={serviceStatus.message}
          className={`flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${pill}`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              serviceStatus.state === 'online'
                ? 'bg-emerald-500'
                : serviceStatus.state === 'checking'
                  ? 'animate-pulse bg-amber-500'
                  : 'bg-red-500'
            }`}
          />
          {serviceStatus.state === 'online'
            ? `Proxy online${serviceStatus.latencyMs !== null ? ` · ${serviceStatus.latencyMs} ms` : ''}`
            : serviceStatus.state === 'checking'
              ? 'Checking…'
              : 'Proxy offline'}
          <RefreshCw className="h-3 w-3" />
        </button>

        <button
          type="button"
          onClick={() => void toggleTheme()}
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className="rounded-lg p-2 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-zinc-100"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        <div className="mx-1 h-5 w-px bg-zinc-200 dark:bg-edge" />

        <button
          type="button"
          onClick={() => void mw().windowMinimize()}
          title="Minimize"
          className="rounded-lg p-2 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-zinc-100"
        >
          <Minus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => void mw().windowToggleMaximize()}
          title={maximized ? 'Restore' : 'Maximize'}
          className="rounded-lg p-2 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-zinc-100"
        >
          <Copy className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void mw().windowClose()}
          title="Close"
          className="rounded-lg p-2 text-zinc-500 transition-colors hover:bg-red-500/10 hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <CommandPalette />
    </header>
  )
}
