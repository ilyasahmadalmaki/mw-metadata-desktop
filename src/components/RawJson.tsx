import { CopyButton } from './CopyButton'

export function RawJson({ data, filter }: { data: unknown; filter?: string }) {
  const fullText = JSON.stringify(data, null, 2)
  const sizeKb = (new TextEncoder().encode(fullText).length / 1024).toFixed(1)
  const needle = (filter ?? '').trim().toLowerCase()
  const text = needle
    ? fullText
        .split('\n')
        .filter((line) => line.toLowerCase().includes(needle))
        .join('\n')
    : fullText
  const shownLines = text.split('\n').length
  const totalLines = fullText.split('\n').length

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs text-zinc-500 dark:text-zinc-400">
          Raw API response · {sizeKb} KB · passed through untouched
          {needle ? ` · showing ${shownLines} of ${totalLines} lines matching "${filter?.trim()}"` : ''}
        </span>
        <CopyButton
          text={text}
          label="Copy JSON"
          className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-zinc-600 hover:bg-zinc-100 dark:border-edge dark:text-zinc-300 dark:hover:bg-white/5"
        />
      </div>
      <pre className="max-h-[480px] overflow-auto rounded-xl border border-zinc-200 bg-zinc-50 p-4 font-mono text-xs leading-relaxed text-zinc-800 dark:border-edge dark:bg-black/40 dark:text-zinc-200">
        {text}
      </pre>
    </div>
  )
}
