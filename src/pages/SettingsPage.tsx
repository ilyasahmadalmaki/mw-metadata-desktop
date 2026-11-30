import { Check, Minus, Plus, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ModuleShell } from '../components/ModuleShell'
import { mw } from '../lib/mw'
import { useAppStore } from '../lib/store'

export function SettingsPage() {
  const settings = useAppStore((s) => s.settings)
  const setSettings = useAppStore((s) => s.setSettings)
  const theme = useAppStore((s) => s.theme)
  const setTheme = useAppStore((s) => s.setTheme)
  const serviceStatus = useAppStore((s) => s.serviceStatus)
  const setServiceStatus = useAppStore((s) => s.setServiceStatus)
  const appInfo = useAppStore((s) => s.appInfo)

  const [exportDir, setExportDir] = useState('')
  const [savedNote, setSavedNote] = useState<string | null>(null)
  const [museBotToken, setMuseBotToken] = useState('')
  const [museChatId, setMuseChatId] = useState('')
  const [museWorkerUrl, setMuseWorkerUrl] = useState('')
  const [museBellKey, setMuseBellKey] = useState('')

  useEffect(() => {
    if (settings) {
      setExportDir(settings.exportDir)
      setMuseBotToken(settings.museTelegramBotToken ?? '')
      setMuseChatId(settings.museTelegramChatId ?? '')
      setMuseWorkerUrl(settings.museBellWorkerUrl ?? '')
      setMuseBellKey(settings.museBellKey ?? '')
    }
  }, [settings])

  const persist = async (patch: Parameters<Window['mw']['saveSettings']>[0]) => {
    try {
      const saved = await mw().saveSettings(patch)
      setSettings(saved)
      setSavedNote('Saved.')
      window.setTimeout(() => setSavedNote(null), 2500)
    } catch {
      setSavedNote('Could not save settings.')
    }
  }

  const changeTheme = (next: 'dark' | 'light') => {
    setTheme(next)
    void persist({ theme: next })
  }

  const stepConcurrency = (delta: number) => {
    const current = settings?.bulkConcurrency ?? 2
    const next = Math.min(5, Math.max(1, current + delta))
    void persist({ bulkConcurrency: next })
  }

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

  const defaultExportDir = appInfo
    ? `${appInfo.documentsPath}${appInfo.platform === 'win32' ? '\\' : '/'}Bringas Metadata`
    : 'Documents/Bringas Metadata'

  return (
    <ModuleShell title="Settings" description="Theme, export folder, bulk limits, and service status.">
      {savedNote ? (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
          <Check className="h-4 w-4" />
          {savedNote}
        </div>
      ) : null}

      <div className="space-y-4">
        <section className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Appearance</h3>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Dark is the default. The choice is saved on this machine.
          </p>
          <div className="mt-3 flex gap-2">
            {(['dark', 'light'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => changeTheme(mode)}
                className={
                  theme === mode
                    ? 'rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium capitalize text-white'
                    : 'rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium capitalize text-zinc-600 hover:bg-zinc-100 dark:border-edge dark:text-zinc-300 dark:hover:bg-white/5'
                }
              >
                {mode}
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Export directory</h3>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Leave empty to use the default folder. Used by ZIP/CSV export in Phase 4.
          </p>
          <div className="mt-3 flex gap-2">
            <input
              value={exportDir}
              onChange={(e) => setExportDir(e.target.value)}
              placeholder={defaultExportDir}
              spellCheck={false}
              className="h-10 flex-1 rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 dark:border-edge dark:bg-panel2 dark:text-zinc-100"
            />
            <button
              type="button"
              onClick={() => void persist({ exportDir: exportDir.trim() })}
              className="h-10 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white transition-colors hover:bg-violet-500"
            >
              Save
            </button>
          </div>
        </section>

        <section className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Bulk concurrency</h3>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            How many bulk requests run at once. The original engine paces calls 600 ms apart —
            this limit stays in place in Phase 3.
          </p>
          <div className="mt-3 flex items-center gap-3">
            <button
              type="button"
              onClick={() => stepConcurrency(-1)}
              className="rounded-lg border border-zinc-300 p-2 text-zinc-600 hover:bg-zinc-100 dark:border-edge dark:text-zinc-300 dark:hover:bg-white/5"
            >
              <Minus className="h-4 w-4" />
            </button>
            <span className="w-8 text-center text-lg font-semibold text-zinc-900 dark:text-zinc-50">
              {settings?.bulkConcurrency ?? 2}
            </span>
            <button
              type="button"
              onClick={() => stepConcurrency(1)}
              className="rounded-lg border border-zinc-300 p-2 text-zinc-600 hover:bg-zinc-100 dark:border-edge dark:text-zinc-300 dark:hover:bg-white/5"
            >
              <Plus className="h-4 w-4" />
            </button>
            <span className="text-sm text-zinc-500 dark:text-zinc-400">parallel requests (1–5)</span>
          </div>
        </section>

        <section className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Network &amp; service</h3>
          <div className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <span className="text-zinc-500 dark:text-zinc-400">YouTube proxy</span>
              <span className="truncate font-mono text-xs text-zinc-900 dark:text-zinc-100">
                {settings?.proxyBaseUrl ?? 'https://ytapi.apps.mattw.io/v3/'}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-zinc-500 dark:text-zinc-400">Status</span>
              <span className="text-zinc-900 dark:text-zinc-100">
                {serviceStatus.state === 'online'
                  ? `Online · ${serviceStatus.latencyMs ?? '?'} ms`
                  : serviceStatus.state === 'checking'
                    ? 'Checking…'
                    : `Offline — ${serviceStatus.message}`}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-zinc-500 dark:text-zinc-400">API key</span>
              <span className="text-zinc-900 dark:text-zinc-100">
                None — author&apos;s proxy (Option A)
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void refreshStatus()}
            className="mt-4 flex items-center gap-2 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:border-edge dark:text-zinc-300 dark:hover:bg-white/5"
          >
            <RefreshCw className="h-4 w-4" />
            Check service now
          </button>
        </section>

        <section className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Kirim ke Muse</h3>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            One click in the Video or Search page sends the loaded video&apos;s metadata to
            your Muse: first it rings your Cloudflare Worker bell, then it sends the JSON
            file to your Telegram bot. All four fields are required for the button to
            work. The token and bell key are stored only on this machine
            (settings.json) and are never written to exports or logs.
          </p>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Create the bot with @BotFather, deploy the Worker (see worker/DEPLOY.md in
            the repo), then paste the four values here.
          </p>
          <div className="mt-3 space-y-3">
            <label className="flex flex-col gap-1 text-xs text-zinc-500 dark:text-zinc-400">
              Telegram bot token
              <input
                type="password"
                value={museBotToken}
                onChange={(e) => setMuseBotToken(e.target.value)}
                placeholder="123456789:AA…"
                autoComplete="off"
                spellCheck={false}
                className="h-10 rounded-lg border border-zinc-300 bg-white px-3 font-mono text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 dark:border-edge dark:bg-panel2 dark:text-zinc-100"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-zinc-500 dark:text-zinc-400">
              Telegram chat ID
              <input
                value={museChatId}
                onChange={(e) => setMuseChatId(e.target.value)}
                placeholder="123456789"
                autoComplete="off"
                spellCheck={false}
                className="h-10 rounded-lg border border-zinc-300 bg-white px-3 font-mono text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 dark:border-edge dark:bg-panel2 dark:text-zinc-100"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-zinc-500 dark:text-zinc-400">
              Worker URL (bell)
              <input
                value={museWorkerUrl}
                onChange={(e) => setMuseWorkerUrl(e.target.value)}
                placeholder="https://hydra-bell.<you>.workers.dev"
                autoComplete="off"
                spellCheck={false}
                className="h-10 rounded-lg border border-zinc-300 bg-white px-3 font-mono text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 dark:border-edge dark:bg-panel2 dark:text-zinc-100"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-zinc-500 dark:text-zinc-400">
              Bell key (x-bell-key)
              <input
                type="password"
                value={museBellKey}
                onChange={(e) => setMuseBellKey(e.target.value)}
                placeholder="Shared secret from the Worker"
                autoComplete="off"
                spellCheck={false}
                className="h-10 rounded-lg border border-zinc-300 bg-white px-3 font-mono text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 dark:border-edge dark:bg-panel2 dark:text-zinc-100"
              />
            </label>
            <div>
              <button
                type="button"
                onClick={() =>
                  void persist({
                    museTelegramBotToken: museBotToken.trim(),
                    museTelegramChatId: museChatId.trim(),
                    museBellWorkerUrl: museWorkerUrl.trim(),
                    museBellKey: museBellKey.trim(),
                  })
                }
                className="h-10 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white transition-colors hover:bg-violet-500"
              >
                Save
              </button>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Application</h3>
          <div className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <span className="text-zinc-500 dark:text-zinc-400">Version</span>
              <span className="text-zinc-900 dark:text-zinc-100">{appInfo?.version ?? '—'}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-zinc-500 dark:text-zinc-400">Electron / Chrome / Node</span>
              <span className="text-zinc-900 dark:text-zinc-100">
                {appInfo ? `${appInfo.electron} / ${appInfo.chrome} / ${appInfo.node}` : '—'}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-zinc-500 dark:text-zinc-400">Platform</span>
              <span className="text-zinc-900 dark:text-zinc-100">{appInfo?.platform ?? '—'}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-zinc-500 dark:text-zinc-400">Original engine</span>
              <span className="text-zinc-900 dark:text-zinc-100">
                mattwright324/youtube-metadata · MIT
              </span>
            </div>
          </div>
        </section>
      </div>
    </ModuleShell>
  )
}
