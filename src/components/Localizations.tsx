import type { LocalizationEntry } from '../../shared/mwApi'
import { CopyButton } from './CopyButton'

/**
 * Translations (the `localizations` part), shown further than the original
 * site does: the original lists only the language codes + names, while this
 * view also shows each language's translated title and description — every
 * one of them copyable. Renders nothing when the part itself is missing
 * (the Metadata tab's part status already says so); when the part is
 * present but empty, says so plainly instead of hiding the section.
 */
export function LocalizationsView({
  localizations,
  partFound,
}: {
  localizations: LocalizationEntry[]
  partFound: boolean
}) {
  if (!partFound) return null

  const copyAllText =
    localizations.length === 0
      ? ''
      : localizations
          .map((loc) => {
            const lines = [`${loc.code.toUpperCase()}${loc.languageName ? ` — ${loc.languageName}` : ''}`]
            if (loc.title) lines.push(`Title: ${loc.title}`)
            if (loc.description) lines.push(`Description: ${loc.description}`)
            return lines.join('\n')
          })
          .join('\n\n')

  return (
    <section className="mt-5 rounded-xl border border-zinc-200 bg-white p-5 dark:border-edge dark:bg-panel">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
          Translations ({localizations.length})
        </h3>
        <CopyButton text={copyAllText} label="Copy all" />
      </div>
      {localizations.length === 0 ? (
        <p className="mt-2 text-sm italic text-zinc-400 dark:text-zinc-500">
          YouTube returned the localizations part, but this item has no
          translations.
        </p>
      ) : (
        <ul className="mt-3 space-y-4">
          {localizations.map((loc) => (
            <li
              key={loc.code}
              className="border-t border-zinc-100 pt-3 first:border-0 first:pt-0 dark:border-white/5"
            >
              <div className="flex items-center gap-2">
                <span className="rounded bg-violet-600/10 px-2 py-0.5 font-mono text-xs font-semibold text-violet-700 dark:text-violet-300">
                  {loc.code.toUpperCase()}
                </span>
                <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  {loc.languageName ?? 'Unknown language'}
                </span>
              </div>
              {loc.title ? (
                <div className="mt-1.5 flex items-start gap-1">
                  <p className="min-w-0 flex-1 text-sm text-zinc-700 dark:text-zinc-300">
                    {loc.title}
                  </p>
                  <CopyButton text={loc.title} label="Copy title" />
                </div>
              ) : null}
              {loc.description ? (
                <div className="mt-1.5 flex items-start gap-1">
                  <p className="min-w-0 flex-1 whitespace-pre-wrap text-sm text-zinc-600 dark:text-zinc-400">
                    {loc.description}
                  </p>
                  <CopyButton text={loc.description} label="Copy description" />
                </div>
              ) : null}
              {!loc.title && !loc.description ? (
                <p className="mt-1.5 text-sm italic text-zinc-400 dark:text-zinc-500">
                  No translated title or description for this language.
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
