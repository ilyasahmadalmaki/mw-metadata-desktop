import { Check } from 'lucide-react'
import { useState } from 'react'

/**
 * A tag chip that copies its own text when clicked. The check feedback is
 * per-chip (each chip owns its own copied state), so copying one tag never
 * lights up the rest. Used for single-video tags and aggregate tag lists.
 */
export function TagChip({ tag, count }: { tag: string; count?: number }) {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(tag)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard denied — user can still select the text.
    }
  }

  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={copied ? `Copied ${tag}` : `Copy tag ${tag}`}
      title={copied ? 'Copied' : 'Click to copy tag'}
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors ${
        copied
          ? 'border-emerald-500/50 text-emerald-600 dark:text-emerald-400'
          : 'border-zinc-200 text-zinc-700 hover:border-violet-400 hover:text-violet-600 dark:border-edge dark:text-zinc-300 dark:hover:border-violet-500 dark:hover:text-violet-400'
      }`}
    >
      {copied ? <Check className="h-3 w-3" /> : null}
      {tag}
      {count !== undefined ? <span className="text-zinc-400">×{count}</span> : null}
    </button>
  )
}
