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
import { MuseResultsPage } from './pages/MuseResultsPage'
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
  'muse-results': MuseResultsPage,
  thumbnails: ThumbnailsPage,
  archive: ArchivePage,
  api: ApiExplorerPage,
  history: HistoryPage,
  dna: DnaTrackerPage,
  settings: SettingsPage,
}

/** Pages that stay mounted (hidden) across tab switches — see the render. */
const KEEP_ALIVE_PAGES: ModuleId[] = [
  'video',
  'channel',
  'playlist',
  'bulk',
  'search',
  'downloader',
  'muse-results',
  'thumbnails',
  'archive',
  'api',
  'dna',
]

export default function App() {
  const page = useAppStore((s) => s.page)
  const theme = useAppStore((s) => s.theme)
  const museJobs = useAppStore((s) => s.museJobs)
  const hasPendingMuseJobs = museJobs.some((j) => j.status === 'pending' || j.status === 'working')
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

  // Phase 15: load the local "Kirim ke Muse" sent-jobs list once at boot.
  useEffect(() => {
    let cancelled = false
    try {
      void mw()
        .museListJobs()
        .then((jobs) => {
          if (!cancelled) useAppStore.getState().setMuseJobs(jobs)
        })
        .catch(() => undefined)
    } catch {
      // Bridge gone — the error screen handles it.
    }
    return () => {
      cancelled = true
    }
  }, [])

  // Phase 15: poll the bell while any job is still waiting on Muse (10 s
  // cadence, same as the hook). Stops by itself once nothing is pending.
  useEffect(() => {
    if (!hasPendingMuseJobs) return
    let cancelled = false
    const poll = () => {
      try {
        void mw()
          .musePollResults()
          .then((jobs) => {
            if (!cancelled) useAppStore.getState().setMuseJobs(jobs)
          })
          .catch(() => undefined)
      } catch {
        // Bridge gone — the error screen handles it.
      }
    }
    poll()
    const timer = window.setInterval(poll, 10000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [hasPendingMuseJobs])

  if (bridgeError) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-zinc-100 p-8 text-center dark:bg-ink">
        <h1 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
          BRINGAS METADATA could not start its bridge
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
          {/* Phase 15 keep-alive: work pages stay mounted (hidden) so
              switching tabs never resets their state — scrape results,
              in-flight downloads and blueprint threads survive a tab
              switch. Dashboard, History and Settings are NOT kept alive:
              their data must refresh on every visit. */}
          {KEEP_ALIVE_PAGES.map((id) => {
            const KeepPage = PAGES[id]
            return (
              <div key={id} style={{ display: page === id ? undefined : 'none' }}>
                <KeepPage />
              </div>
            )
          })}
          {KEEP_ALIVE_PAGES.includes(page) ? null : <Page />}
        </main>
      </div>
    </div>
  )
}
