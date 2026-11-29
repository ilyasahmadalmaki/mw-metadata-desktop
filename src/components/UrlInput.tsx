import { ClipboardPaste, Search } from 'lucide-react'
import { useEffect, useState } from 'react'

interface UrlInputProps {
  placeholder: string
  buttonLabel: string
  /** Called when the user submits. Phase 2 pages show an honest notice instead of fetching. */
  onSubmit: (value: string) => void
  /** Value to pre-fill (e.g. when navigating here from History). */
  initialValue?: string
}

export function UrlInput({ placeholder, buttonLabel, onSubmit, initialValue }: UrlInputProps) {
  const [value, setValue] = useState(initialValue ?? '')

  useEffect(() => {
    if (initialValue) setValue(initialValue)
  }, [initialValue])

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText()
      if (text) setValue(text.trim())
    } catch {
      // Clipboard access denied — the user can paste manually.
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (value.trim()) onSubmit(value.trim())
      }}
      className="flex flex-col gap-2 sm:flex-row"
    >
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        spellCheck={false}
        className="h-10 flex-1 rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 dark:border-edge dark:bg-panel2 dark:text-zinc-100"
      />
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void paste()}
          className="flex h-10 items-center gap-2 rounded-lg border border-zinc-300 px-3 text-sm font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:border-edge dark:text-zinc-300 dark:hover:bg-white/5"
        >
          <ClipboardPaste className="h-4 w-4" />
          Paste
        </button>
        <button
          type="submit"
          className="flex h-10 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white transition-colors hover:bg-violet-500"
        >
          <Search className="h-4 w-4" />
          {buttonLabel}
        </button>
      </div>
    </form>
  )
}
