/**
 * Minimal Markdown for Muse blueprints (Phase 15): headings, bold, inline
 * code, bullet/numbered lists, rules, paragraphs, bare-URL links.
 * Everything is HTML-escaped first; only tags this function generates
 * ever reach the DOM, so a blueprint can never inject markup.
 *
 * Pure module (no React, no DOM) so `node --test` can cover it: the
 * renderer imports it from MarkdownView, the unit tests from the compiled
 * dist-electron/shared/markdown.js.
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

export function renderMarkdown(text: string): string {
  // Split on inline code spans FIRST (after escaping) so **bold** and
  // links are never applied inside `code`.
  const inline = (line: string): string => {
    const parts = escapeHtml(line).split(/(`[^`]+`)/g)
    return parts
      .map((part) => {
        const code = part.match(/^`([^`]+)`$/)
        if (code) return `<code>${code[1]}</code>`
        return part
          .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
          .replace(
            /(https?:\/\/[^\s<]+)/g,
            '<a href="$1" target="_blank" rel="noreferrer">$1</a>',
          )
      })
      .join('')
  }

  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const blocks: string[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (line.trim() === '') {
      i += 1
      continue
    }
    const heading = line.match(/^(#{1,3})\s+(.*)$/)
    if (heading) {
      const level = heading[1].length
      blocks.push(`<h${level}>${inline(heading[2].trim())}</h${level}>`)
      i += 1
      continue
    }
    // Blockquote (Phase 16): consecutive `> ` lines become one quote
    // block. The `>` prefix is stripped from the RAW line (before the
    // inline escaper runs), so it never leaks into the output as text.
    const quote = line.match(/^\s*>\s?(.*)$/)
    if (quote) {
      const quoted: string[] = []
      while (i < lines.length) {
        const m = lines[i].match(/^\s*>\s?(.*)$/)
        if (!m) break
        quoted.push(inline(m[1].trim()))
        i += 1
      }
      blocks.push(`<blockquote>${quoted.join('<br>')}</blockquote>`)
      continue
    }
    if (/^\s*(-{3,}|_{3,}|\*{3,})\s*$/.test(line)) {
      blocks.push('<hr>')
      i += 1
      continue
    }
    const bullet = line.match(/^\s*[-*]\s+(.*)$/)
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/)
    if (bullet || numbered) {
      const tag = bullet ? 'ul' : 'ol'
      const items: string[] = []
      while (i < lines.length) {
        const m = bullet
          ? lines[i].match(/^\s*[-*]\s+(.*)$/)
          : lines[i].match(/^\s*\d+[.)]\s+(.*)$/)
        if (!m) break
        items.push(`<li>${inline(m[1].trim())}</li>`)
        i += 1
      }
      blocks.push(`<${tag}>${items.join('')}</${tag}>`)
      continue
    }
    const para: string[] = []
    while (i < lines.length && lines[i].trim() !== '') {
      para.push(inline(lines[i].trim()))
      i += 1
    }
    blocks.push(`<p>${para.join('<br>')}</p>`)
  }
  return blocks.join('\n')
}
