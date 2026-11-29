import { Download, FolderOpen } from 'lucide-react'
import { useState } from 'react'
import type { ExportPayload, ExportResult } from '../../shared/mwApi'
import { mw } from '../lib/mw'

/** Export the current result as JSON/CSV files + a ZIP in the export directory. */
export function ExportBar({ payload }: { payload: ExportPayload }) {
  const [saved, setSaved] = useState<ExportResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const runExport = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await mw().exportData(payload)
      setSaved(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => void runExport()}
        disabled={busy}
        className="flex h-9 items-center gap-2 rounded-lg border border-zinc-300 px-3 text-sm font-medium text-zinc-600 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-edge dark:text-zinc-300 dark:hover:bg-white/5"
      >
        <Download className="h-4 w-4" />
        {busy ? 'Exporting…' : 'Export JSON / CSV / ZIP'}
      </button>
      {saved ? (
        <>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            Saved to {saved.dir}
            {saved.zipPath ? ` (+ ${saved.zipPath.split(/[\\/]/).pop()})` : ''}
          </span>
          <button
            type="button"
            onClick={() => void mw().revealFile(saved.dir)}
            className="flex h-9 items-center gap-1.5 rounded-lg border border-zinc-300 px-3 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:border-edge dark:text-zinc-300 dark:hover:bg-white/5"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Show folder
          </button>
        </>
      ) : null}
      {error ? <span className="text-xs text-red-600 dark:text-red-400">{error}</span> : null}
    </div>
  )
}
