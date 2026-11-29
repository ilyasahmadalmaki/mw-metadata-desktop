import { Check, X } from 'lucide-react'
import type { PartStatus } from '../../shared/mwApi'

/**
 * Per-part found/missing list — the desktop equivalent of the original's
 * per-part sections plus its "The X does not have Y" notes.
 */
export function PartStatusList({ parts }: { parts: PartStatus[] }) {
  if (parts.length === 0) {
    return <p className="text-sm text-zinc-500 dark:text-zinc-400">No parts requested.</p>
  }
  return (
    <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 bg-white dark:divide-white/5 dark:border-edge dark:bg-panel">
      {parts.map((p) => (
        <li key={p.part} className="flex items-center gap-3 px-4 py-2.5">
          {p.found ? (
            <Check className="h-4 w-4 shrink-0 text-emerald-500" />
          ) : (
            <X className="h-4 w-4 shrink-0 text-red-400" />
          )}
          <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{p.title}</span>
          <span className="font-mono text-xs text-zinc-400 dark:text-zinc-500">{p.part}</span>
          <span className="ml-auto text-xs text-zinc-500 dark:text-zinc-400">
            {p.found ? 'Returned by YouTube' : 'Not present for this item'}
          </span>
        </li>
      ))}
    </ul>
  )
}
