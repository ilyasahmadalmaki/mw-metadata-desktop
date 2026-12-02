import { useMemo } from 'react'
import { renderMarkdown } from '../../shared/markdown'

export function MarkdownView({ text }: { text: string }) {
  const html = useMemo(() => renderMarkdown(text), [text])
  return (
    <div className="md-view">
      <style>{`
        .md-view { color: #3f3f46; font-size: 0.875rem; line-height: 1.6; }
        .dark .md-view { color: #d4d4d8; }
        .md-view h1 { font-size: 1.125rem; font-weight: 700; color: #18181b; margin: 1.25rem 0 0.5rem; }
        .md-view h2 { font-size: 1rem; font-weight: 700; color: #18181b; margin: 1.25rem 0 0.5rem; }
        .md-view h3 { font-size: 0.875rem; font-weight: 700; color: #18181b; margin: 1rem 0 0.375rem; }
        .dark .md-view h1, .dark .md-view h2, .dark .md-view h3 { color: #fafafa; }
        .md-view p { margin: 0.5rem 0; }
        .md-view ul, .md-view ol { margin: 0.5rem 0; padding-left: 1.25rem; }
        .md-view ul { list-style-type: disc; }
        .md-view ol { list-style-type: decimal; }
        .md-view li { margin: 0.25rem 0; }
        .md-view li::marker { color: #22d3ee; }
        .md-view strong { font-weight: 700; color: #18181b; }
        .dark .md-view strong { color: #fafafa; }
        .md-view code { font-family: ui-monospace, monospace; font-size: 0.8rem; background: rgba(34, 211, 238, 0.12); border-radius: 0.375rem; padding: 0.1rem 0.35rem; }
        .md-view a { color: #0891b2; text-decoration: none; overflow-wrap: anywhere; }
        .md-view a:hover { text-decoration: underline; }
        .dark .md-view a { color: #67e8f9; }
        .md-view hr { border: none; border-top: 1px solid #e4e4e7; margin: 1rem 0; }
        .dark .md-view hr { border-top-color: #26262e; }
        .md-view blockquote { margin: 0.75rem 0; padding: 0.75rem 1rem; border-left: 3px solid #22d3ee; border-radius: 0 0.5rem 0.5rem 0; background: rgba(34, 211, 238, 0.07); color: #3f3f46; }
        .dark .md-view blockquote { background: rgba(34, 211, 238, 0.08); color: #d4d4d8; }
      `}</style>
      <div dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  )
}
