import { useEffect, useState } from 'react'
import { Sidebar } from './components/Sidebar'
import { Topbar } from './components/Topbar'
import { mw } from './lib/mw'
import { useAppStore } from './lib/store'
import { ApiExplorerPage } from './pages/ApiExplorerPage'
import { ArchivePage } from './pages/ArchivePage'
import { BulkPage } from './pages/BulkPage'
import { ChannelPage } from './pages/ChannelPage'
import { DashboardPage } from './pages/DashboardPage'
import { DnaTrackerPage } from './pages/DnaTrackerPage'
import { DownloaderPage } from './pages/DownloaderPage'
import { HistoryPage } from './pages/HistoryPage'
import { PlaylistPage } from './pages/PlaylistPage'
import { SearchPage } from './pages/SearchPage'
import { SettingsPage } from './pages/SettingsPage'
import { ThumbnailsPage } from './pages/ThumbnailsPage'
import { VideoPage } from './pages/VideoPage'
import type { ModuleId } from '../shared/mwApi'

const PAGES: Record<ModuleId, () => React.JSX.Element> = {
  dashboard: DashboardPage,
  video: VideoPage,
  channel: ChannelPage,
  playlist: PlaylistPage,
  bulk: BulkPage,
  search: SearchPage,
  downloader: DownloaderPage,
  thumbnails: ThumbnailsPage,
  archive: ArchivePage,
  api: ApiExplorerPage,
  history: HistoryPage,
  dna: DnaTrackerPage,
  settings: SettingsPage,
}

export default function App() {
  const page = useAppStore((s) => s.page)
  const theme = useAppStore((s) => s.theme)
  const [bridgeError, setBridgeError] = useState<string | null>(null)

  // Apply the theme class to <html> so Tailwind's class-based dark mode follows it.
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
  }, [theme])

  // Boot: load persisted settings + app info + live proxy status, once.
  // Every bridge call is guarded — a missing bridge shows an error screen
  // instead of unmounting the whole app.
  useEffect(() => {
    let cancelled = false
    let unsubscribe: (() => void) | undefined
    try {
      const bridge = mw()
      const init = async () => {
        try {
          const [settings, info, status] = await Promise.all([
            bridge.getSettings(),
            bridge.getInfo(),
            bridge.checkServiceStatus(),
          ])
          if (cancelled) return
          const store = useAppStore.getState()
          store.setSettings(settings)
          store.setTheme(settings.theme)
          store.setAppInfo(info)
          store.setServiceStatus(status)
        } catch (err) {
          if (cancelled) return
          useAppStore.getState().setServiceStatus({
            state: 'error',
            latencyMs: null,
            checkedAt: new Date().toISOString(),
            message: err instanceof Error ? err.message : 'Startup check failed',
          })
        }
      }
      void init()

      unsubscribe = bridge.onMaximizeChanged((maximized) => {
        useAppStore.getState().setMaximized(maximized)
      })
      void bridge
        .windowIsMaximized()
        .then((maximized) => {
          if (!cancelled) useAppStore.getState().setMaximized(maximized)
        })
        .catch(() => undefined)
    } catch (err) {
      setBridgeError(err instanceof Error ? err.message : 'Bridge unavailable')
    }

    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [])

  // Re-check the proxy every 60 s so the topbar status stays honest.
  useEffect(() => {
    const timer = window.setInterval(() => {
      try {
        void mw()
          .checkServiceStatus()
          .then((status) => useAppStore.getState().setServiceStatus(status))
          .catch(() => undefined)
      } catch {
        // Bridge gone — the error screen handles it.
      }
    }, 60000)
    return () => window.clearInterval(timer)
  }, [])

  if (bridgeError) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-zinc-100 p-8 text-center dark:bg-ink">
        <h1 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          MW Metadata Desktop could not start its bridge
        </h1>
        <p className="max-w-md text-sm text-zinc-500 dark:text-zinc-400">
          The secure link between the app window and the desktop layer is missing, so no
          feature can run. Restart the app; if this keeps happening, reinstall it.
        </p>
        <p className="max-w-md rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 font-mono text-xs text-red-600 dark:text-red-400">
          {bridgeError}
        </p>
      </div>
    )
  }

  const Page = PAGES[page]

  return (
    <div className="flex h-full overflow-hidden bg-zinc-100 dark:bg-ink">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main className="flex-1 overflow-y-auto">
          <Page />
        </main>
      </div>
    </div>
  )
}
