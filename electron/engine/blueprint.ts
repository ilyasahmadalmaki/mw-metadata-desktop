/**
 * Channel Blueprint Generator (Phase 3, Stage 11a).
 *
 * Turns a stored DNA evolution report into an actionable channel strategy:
 * a step-by-step wizard (BlueprintStep[]) plus an exportable Markdown
 * strategy document. Pure functions — no DB, no network.
 *
 * Honesty rules (same as the compare engine):
 * - Every step comes from the report itself (its opportunities/actions
 *   sections, or its blueprint_input patterns). Nothing is invented.
 * - The "take a third snapshot" step is standing methodology: the compare
 *   engine always emits it in the actions section. If a stored report
 *   lacks it, it is appended and labelled as such — it is advice about
 *   method, not a claim about the channel.
 * - The report's limitations (including the single-interval note) travel
 *   with the blueprint and are printed in the document.
 */
import { formatWib } from '../../shared/format.js'
import type {
  BlueprintStep,
  ChannelBlueprint,
  DnaEvolutionReport,
  DnaFinding,
} from './types.js'

const MAX_STEPS = 8

function sectionFindings(report: DnaEvolutionReport, key: string): DnaFinding[] {
  return report.sections.find((s) => s.key === key)?.findings ?? []
}

function stepId(n: number): string {
  return `step-${n}`
}

function normTitle(t: string): string {
  return t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

/** Build the wizard steps from the report's own findings and patterns. */
export function buildBlueprintSteps(report: DnaEvolutionReport): BlueprintStep[] {
  const input = report.blueprintInput
  const steps: BlueprintStep[] = []
  const seen = new Set<string>()
  let n = 0
  const push = (step: Omit<BlueprintStep, 'id'>) => {
    const key = normTitle(step.title)
    if (seen.has(key) || steps.length >= MAX_STEPS) return
    seen.add(key)
    n += 1
    steps.push({ ...step, id: stepId(n) })
  }

  // Opportunities first: each is an evidence-gated, recommended move.
  for (const f of sectionFindings(report, 'opportunities')) {
    if (f.class !== 'RECOMMENDED') continue
    push({
      title: f.title,
      detail: f.detail,
      why: f.evidence[0] ?? 'From the opportunities section of the evolution report.',
      timebox: 'This week',
      source: 'opportunity',
    })
  }

  // Actions from the report's actions section.
  for (const f of sectionFindings(report, 'actions')) {
    if (f.class !== 'RECOMMENDED') continue
    const isSnapshotStep = /snapshot/i.test(f.title)
    push({
      title: f.title,
      detail: f.detail,
      why: f.evidence[0] ?? 'From the actions section of the evolution report.',
      timebox: isSnapshotStep ? 'Next 2 weeks' : 'This week',
      source: 'action',
    })
  }

  // Emerging direction — only when the verdict is not "avoid": publishing
  // into a pivot that is not paying off would copy a failing move.
  if (input.recommendation !== 'avoid' && input.emerging_patterns.length > 0) {
    push({
      title: `Publish 2–3 videos in the emerging direction: ${input.emerging_patterns.slice(0, 3).join(', ')}`,
      detail:
        'These patterns are new or rising in the newer snapshot. Test them with a small batch before committing the channel to them.',
      why: `Emerging patterns: ${input.emerging_patterns.join(', ')}.`,
      timebox: 'This week',
      source: 'emerging',
    })
  }

  // Declining direction — pause it, don't feed it.
  if (input.declining_patterns.length > 0) {
    push({
      title: `Pause the declining direction: ${input.declining_patterns.slice(0, 3).join(', ')}`,
      detail:
        'These patterns fell sharply between the two snapshots. Stop publishing into them until a third snapshot shows whether the fall holds.',
      why: `Declining patterns: ${input.declining_patterns.join(', ')}.`,
      timebox: 'This week',
      source: 'declining',
    })
  }

  // Standing methodology: a third snapshot turns one interval into a trend.
  if (!steps.some((s) => /snapshot/i.test(s.title))) {
    push({
      title: 'Take a third snapshot in 7–14 days',
      detail:
        'Two snapshots can only say "B differs from A". A third snapshot shows whether the change is a trend or a one-off.',
      why: 'Standing method for the DNA Evolution Tracker (single-interval observation).',
      timebox: 'Next 2 weeks',
      source: 'action',
    })
  }

  return steps
}

/** Render the exportable strategy document (Markdown). */
export function blueprintToMarkdown(bp: ChannelBlueprint): string {
  const lines: string[] = []
  const generatedWib = formatWib(bp.generatedAt) ?? bp.generatedAt
  lines.push(`# Channel Blueprint — ${bp.channelId}`)
  lines.push('')
  lines.push(`Generated ${generatedWib} · Based on snapshots ${bp.comparedSnapshots[0]} → ${bp.comparedSnapshots[1]}`)
  lines.push('')
  lines.push('## Positioning now')
  lines.push('')
  lines.push(bp.positioningNow)
  lines.push('')
  lines.push('## Niche shift')
  lines.push('')
  lines.push(`- From: ${bp.nicheShift.from}`)
  lines.push(`- To: ${bp.nicheShift.to}`)
  for (const e of bp.nicheShift.evidence) lines.push(`- Evidence: ${e}`)
  lines.push('')
  lines.push('## Recommendation')
  lines.push('')
  lines.push(`**${bp.recommendation.toUpperCase()}** — ${bp.recommendationReason}`)
  lines.push('')
  const bulletSection = (title: string, items: string[], empty: string) => {
    lines.push(`## ${title}`)
    lines.push('')
    if (items.length === 0) {
      lines.push(empty)
    } else {
      for (const item of items) lines.push(`- ${item}`)
    }
    lines.push('')
  }
  bulletSection('Proven patterns', bp.provenPatterns, 'No proven pattern survived both snapshots.')
  bulletSection('Emerging patterns', bp.emergingPatterns, 'No emerging pattern in this interval.')
  bulletSection('Declining patterns', bp.decliningPatterns, 'No declining pattern in this interval.')
  bulletSection('Opportunities', bp.opportunities, 'No evidence-gated opportunity in this interval.')
  lines.push('## Action plan')
  lines.push('')
  if (bp.steps.length === 0) {
    lines.push('No action steps could be derived from this report.')
  } else {
    for (const s of bp.steps) {
      lines.push(`- [ ] **${s.title}** (${s.timebox})`)
      lines.push(`  - ${s.detail}`)
      lines.push(`  - Why: ${s.why}`)
    }
  }
  lines.push('')
  lines.push('## Honest limits')
  lines.push('')
  if (bp.limitations.length === 0) {
    lines.push('No limitations recorded.')
  } else {
    for (const l of bp.limitations) lines.push(`- ${l}`)
  }
  lines.push('')
  return lines.join('\n')
}

/** Build a full blueprint from a stored evolution report. Pure. */
export function generateBlueprint(report: DnaEvolutionReport): ChannelBlueprint {
  const steps = buildBlueprintSteps(report)
  const bp: ChannelBlueprint = {
    channelId: report.channelId,
    reportId: report.id,
    generatedAt: new Date().toISOString(),
    comparedSnapshots: report.blueprintInput.compared_snapshots,
    positioningNow: report.blueprintInput.positioning_now,
    nicheShift: report.blueprintInput.niche_shift,
    recommendation: report.blueprintInput.recommendation,
    recommendationReason: report.blueprintInput.recommendation_reason,
    provenPatterns: report.blueprintInput.proven_patterns,
    emergingPatterns: report.blueprintInput.emerging_patterns,
    decliningPatterns: report.blueprintInput.declining_patterns,
    opportunities: report.blueprintInput.opportunities,
    steps,
    markdown: '',
    limitations: [...report.limitations],
  }
  bp.markdown = blueprintToMarkdown(bp)
  return bp
}
