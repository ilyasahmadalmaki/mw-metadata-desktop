import { Check, Copy } from 'lucide-react'
import { useState } from 'react'

/**
 * One shared copy button for every output in the app. Icon-only by default;
 * pass `label` for a text button (e.g. "Copy JSON", "Copy all tags").
 * Clicking copies `text`, flips to a check + "Copied" for 2 s, then flips
 * back. Renders nothing when `text` is empty, so callers can pass nullable
 * values without guarding. Clipboard denial fails silently — the user can
 * still select the text by hand.
 */
export function CopyButton({
  text,
  label,
  className,
}: {
  text: string | null | undefined
  label?: string
  className?: string
}) {
  const [copied, setCopied] = useState(false)
  if (!text) return null

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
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
      aria-label={copied ? 'Copied' : label ? `Copy ${label}` : 'Copy'}
      title={copied ? 'Copied' : label ? `Copy ${label}` : 'Copy'}
      className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-xs font-medium transition-colors ${
        copied
          ? 'text-emerald-600 dark:text-emerald-400'
          : 'text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/5 dark:hover:text-zinc-200'
      } ${className ?? ''}`}
    >
      {copied ? (
        <Check className="h-3.5 w-3.5" />
      ) : (
        <Copy className="h-3.5 w-3.5" />
      )}
      {label ? <span>{copied ? 'Copied' : label}</span> : copied ? <span>Copied</span> : null}
    </button>
  )
}
