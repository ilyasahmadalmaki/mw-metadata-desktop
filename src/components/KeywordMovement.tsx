import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import type { DnaFeatureProfile } from '../../shared/mwApi'

interface KeywordMoveRow {
  key: string
  rankA: number | null
  rankB: number | null
  countA: number
  countB: number
  kind: 'new' | 'dropped' | 'rose' | 'fell' | 'stable'
}

function keywordMoves(a: DnaFeatureProfile, b: DnaFeatureProfile): KeywordMoveRow[] {
  const rankA = new Map(a.keywords.map((k, i) => [k.key, i + 1]))
  const rankB = new Map(b.keywords.map((k, i) => [k.key, i + 1]))
  const countA = new Map(a.keywords.map((k) => [k.key, k.count]))
  const countB = new Map(b.keywords.map((k) => [k.key, k.count]))
  const keys = new Set([...rankA.keys(), ...rankB.keys()])
  const moves: KeywordMoveRow[] = []
  for (const key of keys) {
    const rA = rankA.get(key) ?? null
    const rB = rankB.get(key) ?? null
    const cA = countA.get(key) ?? 0
    const cB = countB.get(key) ?? 0
    if (rA === null && rB !== null) moves.push({ key, rankA: rA, rankB: rB, countA: cA, countB: cB, kind: 'new' })
    else if (rA !== null && rB === null) moves.push({ key, rankA: rA, rankB: rB, countA: cA, countB: cB, kind: 'dropped' })
    else if (rA !== null && rB !== null) {
      const rankDelta = rA - rB
      const freqChange = cA === 0 ? 0 : ((cB - cA) / cA) * 100
      if (rankDelta >= 10 || freqChange >= 50) moves.push({ key, rankA: rA, rankB: rB, countA: cA, countB: cB, kind: 'rose' })
      else if (rankDelta <= -10 || freqChange <= -50) moves.push({ key, rankA: rA, rankB: rB, countA: cA, countB: cB, kind: 'fell' })
      else moves.push({ key, rankA: rA, rankB: rB, countA: cA, countB: cB, kind: 'stable' })
    }
  }
  return moves
}

/** Keyword movement table for the Before/After dashboard. Ranks come from the stored profiles — no live data. */
export function KeywordMovement({ profileA, profileB }: { profileA: DnaFeatureProfile; profileB: DnaFeatureProfile }) {
  const moves = keywordMoves(profileA, profileB)
    .filter((m) => m.kind !== 'stable')
    .sort((x, y) => {
      const score = (m: KeywordMoveRow) =>
        m.kind === 'new' ? 100 : m.kind === 'dropped' ? 99 : Math.abs((m.rankA ?? 50) - (m.rankB ?? 50))
      return score(y) - score(x)
    })
    .slice(0, 12)

  if (moves.length === 0) {
    return <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">No keyword moved past the thresholds between these snapshots.</p>
  }

  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-zinc-200 text-left text-xs uppercase tracking-wide text-zinc-400 dark:border-white/10 dark:text-zinc-500">
            <th className="py-2 pr-3 font-medium">Keyword</th>
            <th className="py-2 pr-3 font-medium">Rank A → B</th>
            <th className="py-2 pr-3 font-medium">Uses A → B</th>
            <th className="py-2 font-medium">Move</th>
          </tr>
        </thead>
        <tbody>
          {moves.map((m) => (
            <tr key={m.key} className="border-b border-zinc-100 last:border-0 dark:border-white/5">
              <td className="py-2 pr-3 font-medium text-zinc-900 dark:text-zinc-100">{m.key}</td>
              <td className="py-2 pr-3 font-mono text-xs text-zinc-600 dark:text-zinc-300">
                {m.rankA ?? '—'} → {m.rankB ?? '—'}
              </td>
              <td className="py-2 pr-3 font-mono text-xs text-zinc-600 dark:text-zinc-300">
                {m.countA} → {m.countB}
              </td>
              <td className="py-2">
                {m.kind === 'rose' || m.kind === 'new' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                    <ArrowUpRight className="h-3.5 w-3.5" />
                    {m.kind === 'new' ? 'New in top 50' : 'Rising'}
                  </span>
                ) : m.kind === 'fell' || m.kind === 'dropped' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400">
                    <ArrowDownRight className="h-3.5 w-3.5" />
                    {m.kind === 'dropped' ? 'Left top 50' : 'Falling'}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs text-zinc-400">
                    <Minus className="h-3.5 w-3.5" />
                    Stable
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
