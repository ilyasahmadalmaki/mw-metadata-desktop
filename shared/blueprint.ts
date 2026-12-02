/**
 * Blueprint text helpers (Phase 16) — pure module, unit-testable.
 *
 * Two jobs:
 *   1. `cleanBlueprintText` strips the inline field-citation fragments
 *      ("— dari `video.title`", "(dari `video.tags`, 26 tag)") the old
 *      template used to write. The user asked for them gone entirely:
 *      a blueprint must read clean. The raw job JSON still holds every
 *      field, so nothing is lost — it is just not printed inline.
 *   2. `splitBlueprintSections` + `extractSectionCopy` power the
 *      per-section copy buttons: names, description, title formulas,
 *      tags — each copied on its own, without the rest of the blueprint.
 *
 * The renderer imports this from MuseResultsPage; the unit tests from
 * the compiled dist-electron/shared/blueprint.js.
 */

/** Fragments like " — dari `video.title`" (em-dash + field citation). */
const DASH_CITATION =
  / — dari `(?:video\.|thumbnails)[^`]*`(?:\s*(?:[/+]|dan)\s*`[^`]*`)*(?:\s*\([^)]*\))?/g
/** Same, without backticks (defensive — the user quoted it plain). */
const DASH_CITATION_PLAIN = / — dari (?:video\.|thumbnails)[A-Za-z0-9_[\].]+/g
/** " — mengikuti struktur `video.title` sumber" (title-formula variant). */
const STRUCTURE_CITATION = / — mengikuti struktur `[^`]+` sumber/g
/** Parenthetical citations: "(dari `video.tags`, 26 tag)". */
const PAREN_CITATION = / \(dari `(?:video\.|thumbnails)[^`]*`[^)]*\)/g
/** Comma-form citations inside parens: "(1.888 detik, dari `video.x`)". */
const COMMA_CITATION = /, dari `(?:video\.|thumbnails)[^`]*`/g

/**
 * Remove every inline field-citation fragment from a blueprint's
 * markdown source. Legit prose survives: only fragments that name a
 * `video.*` / `thumbnails*` field (in backticks) are touched, so
 * "(dari kata-kata di judul sumber)" and similar wording stay put.
 */
export function cleanBlueprintText(md: string): string {
  return md
    .split('\n')
    .map((line) =>
      line
        .replace(DASH_CITATION, '')
        .replace(DASH_CITATION_PLAIN, '')
        .replace(STRUCTURE_CITATION, '')
        .replace(PAREN_CITATION, '')
        .replace(COMMA_CITATION, '')
        .replace(/ {2,}/g, ' ')
        .replace(/ \)/g, ')')
        .trimEnd(),
    )
    .join('\n')
}

export interface BlueprintSection {
  /** Heading text after `## `, or '' for the prelude (# title line). */
  title: string
  /** Section body (heading line excluded), trimmed. */
  body: string
}

/** Split a blueprint's markdown on its `## ` headings. */
export function splitBlueprintSections(md: string): BlueprintSection[] {
  const sections: BlueprintSection[] = []
  let current: BlueprintSection | null = null
  for (const line of md.split('\n')) {
    const heading = line.match(/^##\s+(.+?)\s*$/)
    if (heading) {
      if (current) sections.push(current)
      current = { title: heading[1].trim(), body: '' }
    } else if (current) {
      current.body += (current.body ? '\n' : '') + line
    } else {
      current = { title: '', body: line }
    }
  }
  if (current) sections.push(current)
  return sections
    .map((s) => ({ title: s.title, body: s.body.trim() }))
    .filter((s) => s.title !== '' || s.body !== '')
}

/** First `> ` blockquote block in a section, de-quoted. Null when none. */
function extractFirstBlockquote(body: string): string | null {
  const lines = body.split('\n')
  const out: string[] = []
  let inQuote = false
  for (const line of lines) {
    const m = line.match(/^\s*>\s?(.*)$/)
    if (m) {
      inQuote = true
      out.push(m[1])
    } else if (inQuote) {
      break
    }
  }
  if (!inQuote) return null
  const text = out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
  return text === '' ? null : text
}

/**
 * The copyable text for a blueprint section, or null when the section
 * has nothing worth copying on its own. Labels are Indonesian, matching
 * the UI.
 */
export function extractSectionCopy(
  title: string,
  body: string,
): { label: string; text: string } | null {
  const t = title.toLowerCase()
  if (t.includes('nama channel')) {
    const names: string[] = []
    for (const line of body.split('\n')) {
      const m = line.match(/^\s*\d+[.)]\s+\*\*([^*]+)\*\*/)
      if (m) names.push(m[1].trim())
    }
    if (names.length === 0) return null
    return { label: 'Salin nama', text: names.join('\n') }
  }
  if (t.includes('setting')) {
    const desc = extractFirstBlockquote(body)
    if (!desc) return null
    return { label: 'Salin deskripsi', text: desc }
  }
  if (t.includes('formula judul')) {
    const text = body.trim()
    if (text === '') return null
    return { label: 'Salin formula judul', text }
  }
  if (t.includes('tag')) {
    const tags: string[] = []
    for (const line of body.split('\n')) {
      const trimmed = line.trim()
      if (trimmed === '') continue
      // Plain comma-separated paragraph (the verbatim tag line).
      if (
        !/^[-*•\d]/.test(trimmed) &&
        !trimmed.startsWith('**') &&
        !trimmed.startsWith('>') &&
        !trimmed.startsWith('#') &&
        trimmed.includes(',') &&
        trimmed.split(',').length >= 3
      ) {
        tags.push(trimmed)
        continue
      }
      // Bullet with a bold label and a comma list after it
      // ("- **Keyword inti niche:** drift phonk, night drive, ...").
      const bullet = trimmed.match(/^[-*]\s+\*\*[^*]+\*\*:?\s*(.+)$/)
      if (bullet && bullet[1].includes(',') && bullet[1].split(',').length >= 3) {
        tags.push(bullet[1].trim())
      }
    }
    if (tags.length === 0) return null
    return { label: 'Salin tag', text: tags.join('\n') }
  }
  return null
}
