/**
 * DNA compare engine (Stage 7b) — deterministic diff of two snapshots.
 *
 * Pure functions over stored data: no network, no quota, reproducible.
 * Inputs are the two snapshots' stored video rows + cached features;
 * the engine never calls the API during comparison.
 *
 * The 2-vs-3 snapshot rule (audit §4.3): with 2 snapshots the engine can
 * only say "B differs from A by X". Findings are labeled
 * "single-interval observation" and the report refuses trend language
 * ("growing", "abandoning") in favor of "higher in B than in A".
 * Consistency needs a third snapshot — a later stage, not this one.
 */
import { DNA_VERSION, extractFeatures, profileFromRows, tokenizeTitle } from './dna.js'
import type { DnaFeatureProfile } from './dna.js'
import { ytCategoryLookup } from './translators.js'
import type {
  DnaBlueprintInput,
  DnaEvolutionReport,
  DnaFeatureRow,
  DnaFinding,
  DnaFindingClass,
  DnaReportSection,
  DnaSnapshot,
  DnaSnapshotVideo,
} from './types.js'

/**
 * Thresholds (audit §4.2) — one config object, so tuning never scatters.
 * A change is *notable* only past its threshold; below it the report says
 * "no notable change" instead of inventing a story.
 */
export const DNA_DIFF_THRESHOLDS = {
  categoryShareShiftPp: 10,
  templateShareShiftPp: 10,
  keywordRankMove: 10,
  keywordFrequencyChangePct: 50,
  cadenceChangePct: 30,
  performanceMedianChangePct: 30,
  durationBucketShiftPp: 10,
  thumbnailMaxresShiftPp: 10,
  flagShareShiftPp: 10,
  countChangePct: 5,
} as const

export interface SnapshotBundle {
  snapshot: DnaSnapshot
  videos: DnaSnapshotVideo[]
  features: DnaFeatureRow[]
}

export interface ResolvedBundle extends SnapshotBundle {
  profile: DnaFeatureProfile
  profileSource: 'cache' | 'recomputed'
}

/** Prefer the cached features when versions match; otherwise re-extract. */
export function resolveBundle(bundle: SnapshotBundle): ResolvedBundle {
  if (bundle.snapshot.dnaVersion === DNA_VERSION && bundle.features.length > 0) {
    return {
      ...bundle,
      profile: profileFromRows(
        bundle.features,
        bundle.snapshot.videosAnalyzed,
        bundle.snapshot.dnaVersion,
      ),
      profileSource: 'cache',
    }
  }
  return {
    ...bundle,
    profile: extractFeatures(bundle.videos, bundle.snapshot.takenAt),
    profileSource: 'recomputed',
  }
}

/* ---------------- small numeric helpers ---------------- */

function ppChange(shareA: number, shareB: number): number {
  return (shareB - shareA) * 100
}

function pctChange(a: number | null, b: number | null): number | null {
  if (a === null || b === null) return null
  if (a === 0) return b === 0 ? 0 : null
  return ((b - a) / a) * 100
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v))
}

function fmtInt(n: number | null): string {
  if (n === null) return '—'
  return Math.round(n).toLocaleString('en-US')
}

function fmtShare(share: number): string {
  return `${(share * 100).toFixed(1)}%`
}

function fmtPp(pp: number): string {
  return `${pp >= 0 ? '+' : ''}${pp.toFixed(1)} pp`
}

function fmtPct(pct: number | null): string {
  if (pct === null) return '—'
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(0)}%`
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

function categoryName(id: string): string {
  return ytCategoryLookup(id) ?? `Category ${id}`
}

function dateOf(iso: string): string {
  return iso.slice(0, 10)
}

function videosWithKeyword(videos: DnaSnapshotVideo[], keyword: string): DnaSnapshotVideo[] {
  return videos.filter((v) => {
    if (v.tags.some((t) => t.trim().toLowerCase() === keyword)) return true
    return tokenizeTitle(v.title).includes(keyword)
  })
}

function medianViewsOf(videos: DnaSnapshotVideo[]): number | null {
  const views = videos
    .map((v) => (v.viewCount === null ? null : Number(v.viewCount)))
    .filter((n): n is number => n !== null && Number.isFinite(n))
  return median(views)
}

function tagCoverage(videos: DnaSnapshotVideo[]): number {
  if (videos.length === 0) return 0
  return videos.filter((v) => v.tags.length > 0).length / videos.length
}

/* ---------------- keyword movement ---------------- */

interface KeywordMove {
  key: string
  rankA: number | null
  rankB: number | null
  countA: number
  countB: number
  kind: 'new' | 'dropped' | 'rose' | 'fell' | 'stable'
}

function keywordMoves(a: DnaFeatureProfile, b: DnaFeatureProfile): KeywordMove[] {
  const rankA = new Map(a.keywords.map((k, i) => [k.key, i + 1]))
  const rankB = new Map(b.keywords.map((k, i) => [k.key, i + 1]))
  const countA = new Map(a.keywords.map((k) => [k.key, k.count]))
  const countB = new Map(b.keywords.map((k) => [k.key, k.count]))
  const keys = new Set([...rankA.keys(), ...rankB.keys()])
  const moves: KeywordMove[] = []
  for (const key of keys) {
    const rA = rankA.get(key) ?? null
    const rB = rankB.get(key) ?? null
    const cA = countA.get(key) ?? 0
    const cB = countB.get(key) ?? 0
    if (rA === null && rB !== null) {
      moves.push({ key, rankA: rA, rankB: rB, countA: cA, countB: cB, kind: 'new' })
    } else if (rA !== null && rB === null) {
      moves.push({ key, rankA: rA, rankB: rB, countA: cA, countB: cB, kind: 'dropped' })
    } else if (rA !== null && rB !== null) {
      const rankDelta = rA - rB
      const freqChange = cA === 0 ? 0 : ((cB - cA) / cA) * 100
      if (rankDelta >= DNA_DIFF_THRESHOLDS.keywordRankMove) {
        moves.push({ key, rankA: rA, rankB: rB, countA: cA, countB: cB, kind: 'rose' })
      } else if (rankDelta <= -DNA_DIFF_THRESHOLDS.keywordRankMove) {
        moves.push({ key, rankA: rA, rankB: rB, countA: cA, countB: cB, kind: 'fell' })
      } else if (freqChange >= DNA_DIFF_THRESHOLDS.keywordFrequencyChangePct) {
        moves.push({ key, rankA: rA, rankB: rB, countA: cA, countB: cB, kind: 'rose' })
      } else if (freqChange <= -DNA_DIFF_THRESHOLDS.keywordFrequencyChangePct) {
        moves.push({ key, rankA: rA, rankB: rB, countA: cA, countB: cB, kind: 'fell' })
      } else {
        moves.push({ key, rankA: rA, rankB: rB, countA: cA, countB: cB, kind: 'stable' })
      }
    }
  }
  return moves
}

/* ---------------- the compare ---------------- */

export function compareBundles(a: ResolvedBundle, b: ResolvedBundle): DnaEvolutionReport {
  const snapA = a.snapshot
  const snapB = b.snapshot
  if (snapA.channelId !== snapB.channelId) {
    throw new Error('Snapshots belong to different channels and cannot be compared.')
  }
  if (snapA.id === snapB.id) {
    throw new Error('Cannot compare a snapshot with itself.')
  }
  if (snapB.takenAt <= snapA.takenAt) {
    throw new Error('Snapshot B must be newer than snapshot A.')
  }
  const profA = a.profile
  const profB = b.profile
  const ids: [number, number] = [snapA.id, snapB.id]
  const sampleSize = Math.min(snapA.videosAnalyzed, snapB.videosAnalyzed)
  /** Category display name, preferring the name stored in the profiles. */
  const nameOf = (id: string): string =>
    profA.categories.find((c) => c.key === id)?.name ??
    profB.categories.find((c) => c.key === id)?.name ??
    categoryName(id)

  // Confidence from sample size + window comparability (audit §4.4).
  const capsDiffer = snapA.completeness.capValue !== snapB.completeness.capValue
  const confidence: 'high' | 'medium' | 'low' =
    sampleSize >= 100 && !capsDiffer ? 'high' : sampleSize >= 20 ? 'medium' : 'low'

  const limitations: string[] = [
    'Single-interval observation: with 2 snapshots the report can only say B differs from A. Consistency needs a third snapshot.',
  ]
  if (capsDiffer) {
    limitations.push(
      `Snapshot A covers the ${snapA.completeness.capValue} latest videos; snapshot B covers the ${snapB.completeness.capValue} latest — some differences reflect the wider window, not a strategy change.`,
    )
  } else if (snapA.completeness.capped || snapB.completeness.capped) {
    limitations.push(
      `Both snapshots cover only the ${snapA.completeness.capValue} latest videos — older uploads are invisible to this comparison.`,
    )
  }
  const tagCovB = tagCoverage(b.videos)
  if (tagCovB < 0.9) {
    limitations.push(
      `${((1 - tagCovB) * 100).toFixed(0)}% of videos in snapshot B had no tags, so keyword signals lean on titles there.`,
    )
  }
  if (a.profileSource === 'recomputed' || b.profileSource === 'recomputed') {
    limitations.push(
      'One snapshot was compared with re-extracted features (its cached features were from an older DNA version).',
    )
  }

  const makeFinding = (
    id: string,
    cls: DnaFindingClass,
    title: string,
    detail: string,
    magnitude: number,
    evidence: string[],
    extraLimitations: string[] = [],
  ): DnaFinding => ({
    id,
    class: cls,
    title,
    detail,
    magnitude: clamp01(magnitude),
    evidence,
    confidence,
    limitations: [...limitations, ...extraLimitations],
    sampleSize,
    sourceSnapshotIds: ids,
  })

  /* ----- diffs ----- */
  const moves = keywordMoves(profA, profB)
  const emerging = moves
    .filter((m) => m.kind === 'new' || m.kind === 'rose')
    .sort((x, y) => (y.rankA ?? 99) - (x.rankA ?? 99) || y.countB - x.countB)
  const declining = moves
    .filter((m) => m.kind === 'dropped' || m.kind === 'fell')
    .sort((x, y) => (x.rankB ?? 99) - (y.rankB ?? 99) || y.countA - x.countA)
  const newCount = moves.filter((m) => m.kind === 'new').length
  const droppedCount = moves.filter((m) => m.kind === 'dropped').length
  const roseCount = moves.filter((m) => m.kind === 'rose').length
  const fellCount = moves.filter((m) => m.kind === 'fell').length

  const shareMap = (items: { key: string; share: number }[]) =>
    new Map(items.map((i) => [i.key, i.share]))
  const catA = shareMap(profA.categories)
  const catB = shareMap(profB.categories)
  const catKeys = new Set([...catA.keys(), ...catB.keys()])
  const catShifts = [...catKeys]
    .map((key) => ({
      key,
      shareA: catA.get(key) ?? 0,
      shareB: catB.get(key) ?? 0,
      pp: ppChange(catA.get(key) ?? 0, catB.get(key) ?? 0),
    }))
    .filter((c) => Math.abs(c.pp) >= DNA_DIFF_THRESHOLDS.categoryShareShiftPp)
    .sort((x, y) => Math.abs(y.pp) - Math.abs(x.pp))

  const tplA = shareMap(profA.titleTemplates)
  const tplB = shareMap(profB.titleTemplates)
  const tplKeys = new Set([...tplA.keys(), ...tplB.keys()])
  const tplShifts = [...tplKeys]
    .map((key) => ({
      key,
      shareA: tplA.get(key) ?? 0,
      shareB: tplB.get(key) ?? 0,
      pp: ppChange(tplA.get(key) ?? 0, tplB.get(key) ?? 0),
      example: profB.titleTemplates.find((t) => t.key === key)?.example ??
        profA.titleTemplates.find((t) => t.key === key)?.example ?? key,
    }))
    .filter((t) => Math.abs(t.pp) >= DNA_DIFF_THRESHOLDS.templateShareShiftPp)
    .sort((x, y) => Math.abs(y.pp) - Math.abs(x.pp))

  const bucketA = shareMap(profA.durationBuckets)
  const bucketB = shareMap(profB.durationBuckets)
  const bucketKeys = new Set([...bucketA.keys(), ...bucketB.keys()])
  const bucketShifts = [...bucketKeys]
    .map((key) => ({
      key,
      shareA: bucketA.get(key) ?? 0,
      shareB: bucketB.get(key) ?? 0,
      pp: ppChange(bucketA.get(key) ?? 0, bucketB.get(key) ?? 0),
    }))
    .filter((d) => Math.abs(d.pp) >= DNA_DIFF_THRESHOLDS.durationBucketShiftPp)
    .sort((x, y) => Math.abs(y.pp) - Math.abs(x.pp))
  const medianDurA = profA.durationMedianSeconds
  const medianDurB = profB.durationMedianSeconds
  const durBucket = (s: number | null) =>
    s === null ? 'unknown' : s <= 60 ? 'shorts' : s < 240 ? 'short' : s < 1200 ? 'medium' : 'long'
  const medianBucketCrossed =
    medianDurA !== null && medianDurB !== null && durBucket(medianDurA) !== durBucket(medianDurB)

  const cadencePct = pctChange(profA.cadence.videosPerWeek, profB.cadence.videosPerWeek)
  const gapPct = pctChange(profA.cadence.medianGapDays, profB.cadence.medianGapDays)
  const cadenceNotable =
    cadencePct !== null && Math.abs(cadencePct) >= DNA_DIFF_THRESHOLDS.cadenceChangePct
  const topWeekday = (w: number[]) => w.indexOf(Math.max(...w))
  const weekdayChanged = topWeekday(profA.cadence.weekday) !== topWeekday(profB.cadence.weekday)
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

  const viewsPct = pctChange(profA.performance.medianViews, profB.performance.medianViews)
  const recentViewsPct = pctChange(
    profA.performance.recentMedianViews,
    profB.performance.recentMedianViews,
  )
  const likesPct = pctChange(profA.performance.medianLikes, profB.performance.medianLikes)
  const commentsPct = pctChange(
    profA.performance.medianComments,
    profB.performance.medianComments,
  )

  const maxresRate = (videos: DnaSnapshotVideo[]) =>
    videos.length === 0
      ? 0
      : videos.filter((v) => v.thumbnailStatus === 'maxres').length / videos.length
  const maxresA = maxresRate(a.videos)
  const maxresB = maxresRate(b.videos)
  const maxresPp = ppChange(maxresA, maxresB)

  const flagShare = (flags: DnaFeatureProfile['titleFlags'], n: number, key: keyof DnaFeatureProfile['titleFlags']) =>
    n === 0 ? 0 : flags[key] / n
  const flagShifts: { key: string; pp: number; shareA: number; shareB: number }[] = (
    ['questions', 'allCapsWords', 'emoji'] as const
  )
    .map((key) => ({
      key,
      shareA: flagShare(profA.titleFlags, profA.videosAnalyzed, key),
      shareB: flagShare(profB.titleFlags, profB.videosAnalyzed, key),
      pp: ppChange(
        flagShare(profA.titleFlags, profA.videosAnalyzed, key),
        flagShare(profB.titleFlags, profB.videosAnalyzed, key),
      ),
    }))
    .filter((f) => Math.abs(f.pp) >= DNA_DIFF_THRESHOLDS.flagShareShiftPp)

  const descShare = (n: number, count: number) => (n === 0 ? 0 : count / n)
  const descShifts: { key: string; pp: number; shareA: number; shareB: number }[] = (
    [
      ['withLinks', 'with_links'],
      ['withTimestamps', 'with_timestamps'],
      ['withHashtags', 'with_hashtags'],
      ['withCta', 'with_cta'],
    ] as const
  )
    .map(([label, key]) => ({
      key: label,
      shareA: descShare(profA.videosAnalyzed, profA.descriptionPatterns[key as keyof typeof profA.descriptionPatterns] as number),
      shareB: descShare(profB.videosAnalyzed, profB.descriptionPatterns[key as keyof typeof profB.descriptionPatterns] as number),
      pp: 0,
    }))
    .map((d) => ({ ...d, pp: ppChange(d.shareA, d.shareB) }))
    .filter((d) => Math.abs(d.pp) >= DNA_DIFF_THRESHOLDS.flagShareShiftPp)
  const descLenPct = pctChange(
    profA.descriptionPatterns.medianLengthChars,
    profB.descriptionPatterns.medianLengthChars,
  )

  // Count deltas (observed only, with both dates labeled).
  const numOrNull = (s: string | null): number | null => {
    if (s === null) return null
    const n = Number(s)
    return Number.isFinite(n) ? n : null
  }
  const subsA = numOrNull(snapA.subscriberCount)
  const subsB = numOrNull(snapB.subscriberCount)
  const subsPct = pctChange(subsA, subsB)
  const vidsA = snapA.videoCount
  const vidsB = snapB.videoCount
  const vidsPct = pctChange(vidsA, vidsB)

  // New-direction videos: in B but not in A, matching an emerging keyword.
  const idsA = new Set(a.videos.map((v) => v.videoId))
  const newVideos = b.videos.filter((v) => !idsA.has(v.videoId))
  const newDirectionVideos: { keyword: string; video: DnaSnapshotVideo }[] = []
  for (const m of emerging.slice(0, 3)) {
    const match = newVideos.find((v) => videosWithKeyword([v], m.key).length > 0)
    if (match) newDirectionVideos.push({ keyword: m.key, video: match })
  }

  /* ----- Major DNA changes (OBSERVED, notable only) ----- */
  const major: DnaFinding[] = []
  for (const c of catShifts) {
    major.push(
      makeFinding(
        `category-${c.key}`,
        'OBSERVED',
        `Category "${nameOf(c.key)}" moved ${fmtPp(c.pp)}`,
        `${nameOf(c.key)} went from ${fmtShare(c.shareA)} of videos in snapshot A to ${fmtShare(c.shareB)} in snapshot B.`,
        Math.abs(c.pp) / 50,
        [`A: ${fmtShare(c.shareA)} (${profA.videosAnalyzed} videos)`, `B: ${fmtShare(c.shareB)} (${profB.videosAnalyzed} videos)`],
      ),
    )
  }
  for (const t of tplShifts) {
    major.push(
      makeFinding(
        `template-${t.key.slice(0, 40)}`,
        'OBSERVED',
        `Title formula "${t.example}" moved ${fmtPp(t.pp)}`,
        `The formula "${t.key}" went from ${fmtShare(t.shareA)} of titles in A to ${fmtShare(t.shareB)} in B.`,
        Math.abs(t.pp) / 50,
        [`Example in B: "${t.example}"`],
      ),
    )
  }
  for (const d of bucketShifts) {
    major.push(
      makeFinding(
        `duration-${d.key}`,
        'OBSERVED',
        `${d.key} videos moved ${fmtPp(d.pp)}`,
        `${d.key} videos went from ${fmtShare(d.shareA)} of the snapshot in A to ${fmtShare(d.shareB)} in B.`,
        Math.abs(d.pp) / 50,
        [`Median duration: ${fmtInt(medianDurA)}s → ${fmtInt(medianDurB)}s`],
      ),
    )
  }
  if (cadenceNotable && cadencePct !== null) {
    major.push(
      makeFinding(
        'cadence',
        'OBSERVED',
        `Upload cadence changed ${fmtPct(cadencePct)}`,
        `Videos per week went from ${(profA.cadence.videosPerWeek ?? 0).toFixed(1)} in A to ${(profB.cadence.videosPerWeek ?? 0).toFixed(1)} in B.`,
        Math.abs(cadencePct) / 100,
        [
          `Median gap between uploads: ${profA.cadence.medianGapDays?.toFixed(1) ?? '—'}d → ${profB.cadence.medianGapDays?.toFixed(1) ?? '—'}d`,
        ],
      ),
    )
  }
  if (viewsPct !== null && Math.abs(viewsPct) >= DNA_DIFF_THRESHOLDS.performanceMedianChangePct) {
    major.push(
      makeFinding(
        'median-views',
        'OBSERVED',
        `Median views per video changed ${fmtPct(viewsPct)}`,
        `Median views went from ${fmtInt(profA.performance.medianViews)} in A to ${fmtInt(profB.performance.medianViews)} in B.`,
        Math.abs(viewsPct) / 100,
        [
          `Recent (90-day) median views: ${fmtInt(profA.performance.recentMedianViews)} → ${fmtInt(profB.performance.recentMedianViews)} (${fmtPct(recentViewsPct)})`,
        ],
      ),
    )
  }
  if (Math.abs(maxresPp) >= DNA_DIFF_THRESHOLDS.thumbnailMaxresShiftPp) {
    major.push(
      makeFinding(
        'thumbnail-maxres',
        'OBSERVED',
        `Max-resolution thumbnails moved ${fmtPp(maxresPp)}`,
        `Videos with a maxres thumbnail went from ${fmtShare(maxresA)} in A to ${fmtShare(maxresB)} in B.`,
        Math.abs(maxresPp) / 50,
        ['Maxres availability is a weak signal for custom thumbnails — it says nothing about style.'],
      ),
    )
  }
  if (subsPct !== null && Math.abs(subsPct) >= DNA_DIFF_THRESHOLDS.countChangePct) {
    major.push(
      makeFinding(
        'subscribers',
        'OBSERVED',
        `Subscribers changed ${fmtPct(subsPct)}`,
        `Subscribers went from ${fmtInt(subsA)} (${dateOf(snapA.takenAt)}) to ${fmtInt(subsB)} (${dateOf(snapB.takenAt)}).`,
        Math.abs(subsPct) / 100,
        [`Video count: ${fmtInt(vidsA)} → ${fmtInt(vidsB)} (${fmtPct(vidsPct)})`],
      ),
    )
  }
  major.sort((x, y) => y.magnitude - x.magnitude)

  /* ----- Strategy shifts (INFERRED) ----- */
  const shifts: DnaFinding[] = []
  const topCatA = profA.categories[0]
  const topCatB = profB.categories[0]
  if (
    topCatA && topCatB &&
    (topCatA.key !== topCatB.key ||
      Math.abs(ppChange(topCatA.share, topCatB.share)) >= DNA_DIFF_THRESHOLDS.categoryShareShiftPp)
  ) {
    shifts.push(
      makeFinding(
        'shift-niche',
        'INFERRED',
        `Niche shift: ${nameOf(topCatA.key)} → ${nameOf(topCatB.key)}`,
        `The dominant category moved from ${nameOf(topCatA.key)} (${fmtShare(topCatA.share)}) to ${nameOf(topCatB.key)} (${fmtShare(topCatB.share)}).`,
        0.7,
        [
          `Top category A: ${nameOf(topCatA.key)} ${fmtShare(topCatA.share)}`,
          `Top category B: ${nameOf(topCatB.key)} ${fmtShare(topCatB.share)}`,
          `Top keywords B: ${profB.keywords.slice(0, 3).map((k) => k.key).join(', ') || '—'}`,
        ],
        ['Strategy labels are inferences from public metadata, not statements from the creator.'],
      ),
    )
  }
  const topBucketA = profA.durationBuckets[0]?.key ?? 'unknown'
  const topBucketB = profB.durationBuckets[0]?.key ?? 'unknown'
  if (topBucketA !== topBucketB || bucketShifts.length > 0 || medianBucketCrossed) {
    shifts.push(
      makeFinding(
        'shift-format',
        'INFERRED',
        `Format shift: ${topBucketA} → ${topBucketB}`,
        `The dominant format moved from ${topBucketA} videos to ${topBucketB} videos (median duration ${fmtInt(medianDurA)}s → ${fmtInt(medianDurB)}s).`,
        0.6,
        bucketShifts.map((d) => `${d.key}: ${fmtShare(d.shareA)} → ${fmtShare(d.shareB)}`),
        ['Format is inferred from durations, not from watching the videos.'],
      ),
    )
  }
  if (tplShifts.length > 0 || flagShifts.length > 0) {
    shifts.push(
      makeFinding(
        'shift-title-style',
        'INFERRED',
        'Title style shift',
        tplShifts.length > 0
          ? `The strongest title-formula move is "${tplShifts[0].example}" (${fmtPp(tplShifts[0].pp)}).`
          : 'Title flags (questions, ALL-CAPS, emoji) shifted notably.',
        0.5,
        [
          ...tplShifts.slice(0, 3).map((t) => `"${t.example}": ${fmtShare(t.shareA)} → ${fmtShare(t.shareB)}`),
          ...flagShifts.map((f) => `${f.key}: ${fmtShare(f.shareA)} → ${fmtShare(f.shareB)}`),
        ],
        ['Title style is inferred from formulas and flags, not from reading the titles as a human would.'],
      ),
    )
  }
  if (cadenceNotable || weekdayChanged) {
    shifts.push(
      makeFinding(
        'shift-schedule',
        'INFERRED',
        'Upload schedule shift',
        cadenceNotable && cadencePct !== null
          ? `Upload cadence changed ${fmtPct(cadencePct)} (${(profA.cadence.videosPerWeek ?? 0).toFixed(1)} → ${(profB.cadence.videosPerWeek ?? 0).toFixed(1)} videos/week).`
          : `The busiest upload weekday moved from ${WEEKDAYS[topWeekday(profA.cadence.weekday)]} to ${WEEKDAYS[topWeekday(profB.cadence.weekday)]}.`,
        0.5,
        [
          `Videos/week: ${(profA.cadence.videosPerWeek ?? 0).toFixed(1)} → ${(profB.cadence.videosPerWeek ?? 0).toFixed(1)}`,
          `Median gap: ${profA.cadence.medianGapDays?.toFixed(1) ?? '—'}d → ${profB.cadence.medianGapDays?.toFixed(1) ?? '—'}d`,
          `Busiest weekday: ${WEEKDAYS[topWeekday(profA.cadence.weekday)]} → ${WEEKDAYS[topWeekday(profB.cadence.weekday)]}`,
        ],
        ['Cadence is measured over each snapshot’s own covered window, which differs when the limits differ.'],
      ),
    )
  }
  const top3A = new Set(profA.keywords.slice(0, 3).map((k) => k.key))
  const top3B = new Set(profB.keywords.slice(0, 3).map((k) => k.key))
  const top3Changed = [...top3B].filter((k) => !top3A.has(k)).length
  if (top3Changed >= 2 || emerging.some((m) => (m.rankB ?? 99) <= 10)) {
    shifts.push(
      makeFinding(
        'shift-keyword-focus',
        'INFERRED',
        'Keyword focus shift',
        `Top keywords in B are ${profB.keywords.slice(0, 3).map((k) => k.key).join(', ') || '—'}; in A they were ${profA.keywords.slice(0, 3).map((k) => k.key).join(', ') || '—'}.`,
        0.5,
        [
          `Emerging: ${emerging.slice(0, 3).map((m) => m.key).join(', ') || '—'}`,
          `Declining: ${declining.slice(0, 3).map((m) => m.key).join(', ') || '—'}`,
        ],
        ['Keywords come from titles and tags only — they are a proxy for topic, not a topic model.'],
      ),
    )
  }
  shifts.push(
    makeFinding(
      'shift-positioning',
      'INFERRED',
      `Positioning in B: ${topCatB ? nameOf(topCatB.key) : 'unknown niche'} built on ${profB.keywords.slice(0, 3).map((k) => k.key).join(', ') || 'no clear keywords'}`,
      `As of ${dateOf(snapB.takenAt)}, the channel reads as a ${topCatB ? nameOf(topCatB.key) : '—'} channel, mostly ${topBucketB} videos, led by the keywords ${profB.keywords.slice(0, 3).map((k) => k.key).join(', ') || '—'}.`,
      0.4,
      [
        `Top category B: ${topCatB ? `${nameOf(topCatB.key)} ${fmtShare(topCatB.share)}` : '—'}`,
        `Dominant format B: ${topBucketB} (median ${fmtInt(medianDurB)}s)`,
        `Median views B: ${fmtInt(profB.performance.medianViews)}`,
      ],
      ['Positioning is an inference from the newest snapshot only.'],
    ),
  )

  /* ----- Emerging / declining ----- */
  const emergingFindings: DnaFinding[] = emerging.slice(0, 5).map((m) =>
    makeFinding(
      `emerging-${m.key}`,
      'OBSERVED',
      `Keyword "${m.key}" ${m.kind === 'new' ? 'entered the top 50' : `rose from rank ${m.rankA} to ${m.rankB}`}`,
      m.kind === 'new'
        ? `"${m.key}" was not in the top 50 keywords in A; in B it appears ${m.countB} time(s).`
        : `"${m.key}" rose from rank ${m.rankA} (${m.countA} uses) in A to rank ${m.rankB} (${m.countB} uses) in B.`,
      m.kind === 'new' ? 0.6 : clamp01(((m.rankA ?? 50) - (m.rankB ?? 50)) / 50),
      [
        ...(newDirectionVideos
          .filter((n) => n.keyword === m.key)
          .map((n) => `New video pointing this way: "${n.video.title ?? n.video.videoId}"`)),
      ],
      ['Single-interval observation: this is higher in B than in A, not yet a confirmed trend.'],
    ),
  )
  for (const t of tplShifts.filter((t) => t.pp > 0).slice(0, 3)) {
    emergingFindings.push(
      makeFinding(
        `emerging-template-${t.key.slice(0, 40)}`,
        'OBSERVED',
        `Title formula "${t.example}" is rising (${fmtPp(t.pp)})`,
        `The formula "${t.key}" went from ${fmtShare(t.shareA)} of titles in A to ${fmtShare(t.shareB)} in B.`,
        Math.abs(t.pp) / 50,
        [],
        ['Single-interval observation.'],
      ),
    )
  }
  for (const c of catShifts.filter((c) => c.pp > 0).slice(0, 2)) {
    emergingFindings.push(
      makeFinding(
        `emerging-category-${c.key}`,
        'OBSERVED',
        `Category "${nameOf(c.key)}" is rising (${fmtPp(c.pp)})`,
        `${nameOf(c.key)} went from ${fmtShare(c.shareA)} of videos in A to ${fmtShare(c.shareB)} in B.`,
        Math.abs(c.pp) / 50,
        [],
        ['Single-interval observation.'],
      ),
    )
  }

  const decliningFindings: DnaFinding[] = declining.slice(0, 5).map((m) =>
    makeFinding(
      `declining-${m.key}`,
      'OBSERVED',
      `Keyword "${m.key}" ${m.kind === 'dropped' ? 'left the top 50' : `fell from rank ${m.rankA} to ${m.rankB}`}`,
      m.kind === 'dropped'
        ? `"${m.key}" was rank ${m.rankA} (${m.countA} uses) in A and is no longer in the top 50 in B.`
        : `"${m.key}" fell from rank ${m.rankA} (${m.countA} uses) in A to rank ${m.rankB} (${m.countB} uses) in B.`,
      m.kind === 'dropped' ? 0.6 : clamp01(((m.rankB ?? 50) - (m.rankA ?? 50)) / 50),
      [],
      ['Single-interval observation: this is lower in B than in A, not yet a confirmed abandonment.'],
    ),
  )
  for (const t of tplShifts.filter((t) => t.pp < 0).slice(0, 3)) {
    decliningFindings.push(
      makeFinding(
        `declining-template-${t.key.slice(0, 40)}`,
        'OBSERVED',
        `Title formula "${t.example}" is fading (${fmtPp(t.pp)})`,
        `The formula "${t.key}" went from ${fmtShare(t.shareA)} of titles in A to ${fmtShare(t.shareB)} in B.`,
        Math.abs(t.pp) / 50,
        [],
        ['Single-interval observation.'],
      ),
    )
  }
  for (const c of catShifts.filter((c) => c.pp < 0).slice(0, 2)) {
    decliningFindings.push(
      makeFinding(
        `declining-category-${c.key}`,
        'OBSERVED',
        `Category "${nameOf(c.key)}" is fading (${fmtPp(c.pp)})`,
        `${nameOf(c.key)} went from ${fmtShare(c.shareA)} of videos in A to ${fmtShare(c.shareB)} in B.`,
        Math.abs(c.pp) / 50,
        [],
        ['Single-interval observation.'],
      ),
    )
  }

  /* ----- Keyword evolution (full movement table, summarized) ----- */
  const keywordFindings: DnaFinding[] = [
    makeFinding(
      'keyword-summary',
      'OBSERVED',
      `${roseCount + newCount} keywords rose, ${fellCount + droppedCount} fell`,
      `Between the snapshots: ${newCount} keyword(s) entered the top 50, ${roseCount} rose ≥${DNA_DIFF_THRESHOLDS.keywordRankMove} ranks, ${droppedCount} left the top 50, ${fellCount} fell ≥${DNA_DIFF_THRESHOLDS.keywordRankMove} ranks.`,
      clamp01(Math.max(emerging.length, declining.length) / 10),
      [
        `Top keywords A: ${profA.keywords.slice(0, 5).map((k) => k.key).join(', ') || '—'}`,
        `Top keywords B: ${profB.keywords.slice(0, 5).map((k) => k.key).join(', ') || '—'}`,
      ],
    ),
  ]
  for (const m of [...emerging.slice(0, 5), ...declining.slice(0, 5)]) {
    keywordFindings.push(
      makeFinding(
        `keyword-move-${m.key}`,
        'OBSERVED',
        `"${m.key}": rank ${m.rankA ?? '—'} → ${m.rankB ?? '—'} (${m.countA} → ${m.countB} uses)`,
        m.kind === 'new'
          ? `"${m.key}" is new in the top 50 in B.`
          : m.kind === 'dropped'
            ? `"${m.key}" dropped out of the top 50 in B.`
            : `"${m.key}" moved from rank ${m.rankA} to rank ${m.rankB}.`,
        m.kind === 'new' || m.kind === 'dropped'
          ? 0.6
          : clamp01(Math.abs((m.rankA ?? 0) - (m.rankB ?? 0)) / 50),
        [],
      ),
    )
  }

  /* ----- Title formula evolution ----- */
  const titleFindings: DnaFinding[] = []
  for (const t of tplShifts.slice(0, 5)) {
    titleFindings.push(
      makeFinding(
        `title-template-${t.key.slice(0, 40)}`,
        'OBSERVED',
        `Formula "${t.example}": ${fmtShare(t.shareA)} → ${fmtShare(t.shareB)}`,
        `The title formula "${t.key}" moved ${fmtPp(t.pp)} between the snapshots.`,
        Math.abs(t.pp) / 50,
        [],
      ),
    )
  }
  for (const f of flagShifts) {
    titleFindings.push(
      makeFinding(
        `title-flag-${f.key}`,
        'OBSERVED',
        `Titles with ${f.key} moved ${fmtPp(f.pp)}`,
        `The share of titles with ${f.key} went from ${fmtShare(f.shareA)} in A to ${fmtShare(f.shareB)} in B.`,
        Math.abs(f.pp) / 50,
        [],
      ),
    )
  }

  /* ----- Publishing pattern changes ----- */
  const publishingFindings: DnaFinding[] = []
  if (cadencePct !== null) {
    publishingFindings.push(
      makeFinding(
        'publishing-cadence',
        'OBSERVED',
        `Upload cadence: ${(profA.cadence.videosPerWeek ?? 0).toFixed(1)} → ${(profB.cadence.videosPerWeek ?? 0).toFixed(1)} videos/week (${fmtPct(cadencePct)})`,
        `Median gap between uploads: ${profA.cadence.medianGapDays?.toFixed(1) ?? '—'}d → ${profB.cadence.medianGapDays?.toFixed(1) ?? '—'}d.`,
        cadencePct === null ? 0 : clamp01(Math.abs(cadencePct) / 100),
        [
          `Busiest weekday: ${WEEKDAYS[topWeekday(profA.cadence.weekday)]} → ${WEEKDAYS[topWeekday(profB.cadence.weekday)]}`,
        ],
      ),
    )
  }
  if (weekdayChanged) {
    publishingFindings.push(
      makeFinding(
        'publishing-weekday',
        'OBSERVED',
        `Busiest upload weekday moved: ${WEEKDAYS[topWeekday(profA.cadence.weekday)]} → ${WEEKDAYS[topWeekday(profB.cadence.weekday)]}`,
        `The weekday with the most uploads changed between the snapshots.`,
        0.3,
        [],
      ),
    )
  }
  for (const d of descShifts) {
    publishingFindings.push(
      makeFinding(
        `publishing-desc-${d.key}`,
        'OBSERVED',
        `Descriptions ${d.key.replace('with', 'with ')}: ${fmtShare(d.shareA)} → ${fmtShare(d.shareB)}`,
        `The share of descriptions ${d.key === 'withLinks' ? 'containing links' : d.key === 'withTimestamps' ? 'containing timestamps/chapters' : d.key === 'withHashtags' ? 'containing hashtags' : 'containing a call to action'} moved ${fmtPp(d.pp)}.`,
        Math.abs(d.pp) / 50,
        [],
      ),
    )
  }
  if (descLenPct !== null && Math.abs(descLenPct) >= 30) {
    publishingFindings.push(
      makeFinding(
        'publishing-desc-length',
        'OBSERVED',
        `Median description length changed ${fmtPct(descLenPct)}`,
        `Median description length went from ${fmtInt(profA.descriptionPatterns.medianLengthChars)} chars in A to ${fmtInt(profB.descriptionPatterns.medianLengthChars)} chars in B.`,
        clamp01(Math.abs(descLenPct) / 100),
        [],
      ),
    )
  }

  /* ----- Thumbnail evolution (honest scope: availability only) ----- */
  const thumbnailFindings: DnaFinding[] = [
    makeFinding(
      'thumbnail-maxres-rate',
      'OBSERVED',
      `Max-resolution thumbnails: ${fmtShare(maxresA)} → ${fmtShare(maxresB)} (${fmtPp(maxresPp)})`,
      `The share of videos with a maxres thumbnail went from ${fmtShare(maxresA)} in A to ${fmtShare(maxresB)} in B.`,
      Math.abs(maxresPp) / 50,
      [
        'Maxres availability is a weak signal for custom thumbnails. It says nothing about colors, faces, or text.',
        'Style itself is human judgment — compare the contact sheet in the tracker UI (Stage 7c).',
      ],
    ),
  ]

  /* ----- Strategic interpretation (INFERRED hypotheses) ----- */
  const interpretation: DnaFinding[] = []
  const topShift = major[0]
  if (topShift) {
    const hypothesis =
      cadenceNotable && cadencePct !== null && cadencePct > 0
        ? 'possibly testing a higher upload tempo to push a new direction'
        : bucketShifts.some((d) => d.key === 'shorts' && d.pp > 0)
          ? 'possibly testing a Shorts-first push alongside the existing format'
          : catShifts.length > 0
            ? 'possibly repositioning toward a different niche'
            : 'possibly iterating on packaging rather than changing direction'
    interpretation.push(
      makeFinding(
        'interpretation-main',
        'INFERRED',
        `Hypothesis: the channel is ${hypothesis}`,
        `The largest observed change is "${topShift.title}". A plausible reading is that the channel is ${hypothesis} — but this is a hypothesis from public metadata, not a statement from the creator.`,
        topShift.magnitude,
        topShift.evidence,
        ['Hypotheses are never certainty claims. Confirm by watching the new videos and by taking a third snapshot.'],
      ),
    )
  }
  if (recentViewsPct !== null && Math.abs(recentViewsPct) >= DNA_DIFF_THRESHOLDS.performanceMedianChangePct) {
    interpretation.push(
      makeFinding(
        'interpretation-performance',
        'INFERRED',
        `Recent performance moved ${fmtPct(recentViewsPct)} alongside the shift`,
        `Recent (90-day) median views went from ${fmtInt(profA.performance.recentMedianViews)} in A to ${fmtInt(profB.performance.recentMedianViews)} in B (${fmtPct(recentViewsPct)}), while the channel changed its DNA.`,
        clamp01(Math.abs(recentViewsPct) / 100),
        [
          `Overall median views: ${fmtInt(profA.performance.medianViews)} → ${fmtInt(profB.performance.medianViews)} (${fmtPct(viewsPct)})`,
          `Median likes: ${fmtInt(profA.performance.medianLikes)} → ${fmtInt(profB.performance.medianLikes)} (${fmtPct(likesPct)})`,
          `Median comments: ${fmtInt(profA.performance.medianComments)} → ${fmtInt(profB.performance.medianComments)} (${fmtPct(commentsPct)})`,
        ],
        ['Correlation only: the performance move may have nothing to do with the strategy change.'],
      ),
    )
  }

  /* ----- Opportunities (RECOMMENDED, evidence-backed only) ----- */
  const opportunities: DnaFinding[] = []
  const overallMedianA = profA.performance.medianViews
  for (const m of declining.slice(0, 5)) {
    const vids = videosWithKeyword(a.videos, m.key)
    const medViews = medianViewsOf(vids)
    if (overallMedianA !== null && medViews !== null && medViews > overallMedianA && vids.length >= 2) {
      opportunities.push(
        makeFinding(
          `opportunity-abandoned-${m.key}`,
          'RECOMMENDED',
          `Gap: "${m.key}" was left behind but performed above the channel median`,
          `"${m.key}" fell out of the channel's top keywords in B, yet its ${vids.length} video(s) in A had a median of ${fmtInt(medViews)} views — above the channel median of ${fmtInt(overallMedianA)}. A new channel could pick this topic up.`,
          0.6,
          [`${vids.length} video(s) in A with "${m.key}"; median ${fmtInt(medViews)} views vs channel median ${fmtInt(overallMedianA)}`],
          ['A gap in one competitor is not proof of demand — check the topic against other channels before committing.'],
        ),
      )
    }
  }
  const overallMedianB = profB.performance.medianViews
  for (const m of emerging.slice(0, 3)) {
    const vids = videosWithKeyword(b.videos, m.key)
    const medViews = medianViewsOf(vids)
    if (overallMedianB !== null && medViews !== null && medViews > overallMedianB && vids.length >= 2) {
      opportunities.push(
        makeFinding(
          `opportunity-emerging-${m.key}`,
          'RECOMMENDED',
          `Opening: "${m.key}" is rising and its videos beat the channel median`,
          `"${m.key}" is emerging in B, and its ${vids.length} video(s) in B had a median of ${fmtInt(medViews)} views — above the channel median of ${fmtInt(overallMedianB)}.`,
          0.5,
          [`${vids.length} video(s) in B with "${m.key}"; median ${fmtInt(medViews)} views vs channel median ${fmtInt(overallMedianB)}`],
          ['Early signal only — one interval of data.'],
        ),
      )
    }
  }

  /* ----- Recommended actions ----- */
  const actions: DnaFinding[] = [
    makeFinding(
      'action-resnapshot',
      'RECOMMENDED',
      `Take a third snapshot in 7–14 days to confirm ${major.length > 0 ? `"${major[0].title}"` : 'whether anything changed'}`,
      'Two snapshots can only say B differs from A. A third snapshot turns the biggest changes here into a confirmed trend or a one-off.',
      0.5,
      major.length > 0 ? [`Watch: ${major[0].title}`] : [],
    ),
  ]
  if (emerging.length > 0) {
    actions.push(
      makeFinding(
        'action-test-emerging',
        'RECOMMENDED',
        `Test one video around "${emerging[0].key}" — the strongest emerging keyword`,
        `"${emerging[0].key}" ${emerging[0].kind === 'new' ? 'entered the top 50' : `rose to rank ${emerging[0].rankB}`} in B. One test video tells you more than another comparison.`,
        0.4,
        [],
      ),
    )
  }
  if (opportunities.length > 0) {
    actions.push(
      makeFinding(
        'action-gap',
        'RECOMMENDED',
        `Evaluate the gap on "${opportunities[0].title.replace('Gap: ', '').replace('Opening: ', '')}" before the competitor returns to it`,
        'The opportunity above is the clearest opening in this comparison — validate it against 1–2 other channels first.',
        0.4,
        [],
      ),
    )
  }

  /* ----- Executive summary ----- */
  const execFindings: DnaFinding[] = []
  if (major.length === 0) {
    execFindings.push(
      makeFinding(
        'exec-no-change',
        'OBSERVED',
        'No notable DNA change between these snapshots',
        `Nothing crossed the notable-change thresholds between ${dateOf(snapA.takenAt)} and ${dateOf(snapB.takenAt)}. The channel's DNA looks stable over this interval.`,
        0,
        [
          `Snapshots: ${snapA.videosAnalyzed} videos (${dateOf(snapA.takenAt)}) vs ${snapB.videosAnalyzed} videos (${dateOf(snapB.takenAt)})`,
          `Subscribers: ${fmtInt(subsA)} → ${fmtInt(subsB)} (${fmtPct(subsPct)})`,
        ],
      ),
    )
  } else {
    for (const f of major.slice(0, 3)) {
      execFindings.push({ ...f, id: `exec-${f.id}` })
    }
    execFindings.push(
      makeFinding(
        'exec-counts',
        'OBSERVED',
        `Context: ${fmtInt(subsA)} → ${fmtInt(subsB)} subscribers, ${fmtInt(vidsA)} → ${fmtInt(vidsB)} videos`,
        `Observed deltas between ${dateOf(snapA.takenAt)} and ${dateOf(snapB.takenAt)} — shown with their dates, never as a growth rate.`,
        0.2,
        [
          `Median views: ${fmtInt(profA.performance.medianViews)} → ${fmtInt(profB.performance.medianViews)} (${fmtPct(viewsPct)})`,
          `Videos analyzed: ${snapA.videosAnalyzed} → ${snapB.videosAnalyzed}`,
        ],
      ),
    )
  }

  /* ----- Blueprint handoff (audit §7) ----- */
  const topKeywordsB = profB.keywords.slice(0, 3).map((k) => k.key)
  const proven = moves
    .filter((m) => m.kind === 'stable')
    .sort((x, y) => (x.rankB ?? 99) - (y.rankB ?? 99))
    .slice(0, 5)
    .map((m) => m.key)
  const recentUp = recentViewsPct !== null && recentViewsPct >= DNA_DIFF_THRESHOLDS.performanceMedianChangePct
  const recentDown = recentViewsPct !== null && recentViewsPct <= -DNA_DIFF_THRESHOLDS.performanceMedianChangePct
  const strategyShifted = shifts.length > 1 // positioning alone doesn't count
  const recommendation: DnaBlueprintInput['recommendation'] =
    recentUp && emerging.length > 0 ? 'follow' : recentDown && strategyShifted ? 'avoid' : 'differentiate'
  const recommendationReason =
    recommendation === 'follow'
      ? `The pivot is working on public medians: recent median views rose ${fmtPct(recentViewsPct)} while ${emerging[0]?.key ?? 'new topics'} emerged. Following the direction — not copying the videos — is the low-risk move.`
      : recommendation === 'avoid'
        ? `The channel changed strategy while recent median views fell ${fmtPct(recentViewsPct)} — copying this pivot now would copy a move that is not paying off on public medians.`
        : 'No clear verdict from one interval: the changes are real but recent performance did not move decisively, so the safer move is to differentiate — take the emerging patterns, not the whole pivot.'
  const blueprintInput: DnaBlueprintInput = {
    channel_id: snapB.channelId,
    compared_snapshots: [dateOf(snapA.takenAt), dateOf(snapB.takenAt)],
    positioning_now: topCatB
      ? `${nameOf(topCatB.key)} channel (${fmtShare(topCatB.share)}), mostly ${topBucketB} videos, led by keywords ${topKeywordsB.join(', ') || '—'}`
      : 'Positioning could not be read from this snapshot.',
    niche_shift: {
      from: topCatA ? `${nameOf(topCatA.key)} (${fmtShare(topCatA.share)})` : '—',
      to: topCatB ? `${nameOf(topCatB.key)} (${fmtShare(topCatB.share)})` : '—',
      evidence: [
        `Top category A: ${topCatA ? `${nameOf(topCatA.key)} ${fmtShare(topCatA.share)}` : '—'}`,
        `Top category B: ${topCatB ? `${nameOf(topCatB.key)} ${fmtShare(topCatB.share)}` : '—'}`,
        ...catShifts.slice(0, 3).map((c) => `${nameOf(c.key)}: ${fmtShare(c.shareA)} → ${fmtShare(c.shareB)}`),
      ],
    },
    proven_patterns: proven,
    emerging_patterns: emerging.slice(0, 5).map((m) => m.key),
    declining_patterns: declining.slice(0, 5).map((m) => m.key),
    opportunities: opportunities.map((o) => o.title),
    recommendation,
    recommendation_reason: recommendationReason,
  }

  const summary =
    major.length === 0
      ? `No notable DNA change between ${dateOf(snapA.takenAt)} and ${dateOf(snapB.takenAt)} (${snapA.videosAnalyzed} vs ${snapB.videosAnalyzed} videos).`
      : `Between ${dateOf(snapA.takenAt)} and ${dateOf(snapB.takenAt)}: ${major.length} notable change(s)` +
        (emerging[0] ? ` · "${emerging[0].key}" rising` : '') +
        (declining[0] ? ` · "${declining[0].key}" falling` : '') +
        (cadenceNotable ? ` · cadence ${fmtPct(cadencePct)}` : '') +
        `.`

  const section = (
    key: string,
    title: string,
    findings: DnaFinding[],
    note?: string,
  ): DnaReportSection => ({ key, title, findings, note })

  const sections: DnaReportSection[] = [
    section('executive-summary', 'Executive Summary', execFindings),
    section('major-changes', 'Major DNA Changes', major, major.length === 0 ? 'No change crossed the notable-change thresholds.' : undefined),
    section('strategy-shifts', 'Strategy Shift Analysis', shifts, shifts.length <= 1 ? 'Only the positioning read is available — no notable shift was detected.' : undefined),
    section('emerging', 'Emerging Content Trends', emergingFindings, emergingFindings.length === 0 ? 'Nothing is rising past the thresholds in this interval.' : undefined),
    section('declining', 'Declining Content Trends', decliningFindings, decliningFindings.length === 0 ? 'Nothing is falling past the thresholds in this interval.' : undefined),
    section('keywords', 'Keyword Evolution', keywordFindings),
    section('titles', 'Title Formula Evolution', titleFindings, titleFindings.length === 0 ? 'No title formula or flag moved past the thresholds.' : undefined),
    section('publishing', 'Publishing Pattern Changes', publishingFindings, publishingFindings.length === 0 ? 'No publishing pattern moved past the thresholds.' : undefined),
    section('thumbnails', 'Thumbnail Evolution', thumbnailFindings),
    section('interpretation', 'Competitor Strategic Interpretation', interpretation, interpretation.length === 0 ? 'Insufficient change to interpret — the channel looks stable.' : undefined),
    section('opportunities', 'Opportunities for Our Channel', opportunities, opportunities.length === 0 ? 'No evidence-backed gap was detected in this interval.' : undefined),
    section('actions', 'Recommended Actions', actions),
  ]

  return {
    id: null,
    channelId: snapB.channelId,
    snapshotAId: snapA.id,
    snapshotBId: snapB.id,
    createdAt: new Date().toISOString(),
    dnaVersion: DNA_VERSION,
    intervalLabel: 'single',
    trendNote:
      'Single-interval observation: this report compares two snapshots. It can say B differs from A, not whether a change is temporary or consistent — that needs a third snapshot.',
    summary,
    sections,
    blueprintInput,
    limitations,
  }
}
