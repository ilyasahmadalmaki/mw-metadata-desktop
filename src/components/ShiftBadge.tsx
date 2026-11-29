import type { DnaFindingClass } from '../../shared/mwApi'

/** The class badge for a DNA finding: what kind of claim it is. */
export function ShiftBadge({ findingClass }: { findingClass: DnaFindingClass }) {
  const style =
    findingClass === 'OBSERVED'
      ? 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300'
      : findingClass === 'INFERRED'
        ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
        : 'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300'
  const hint =
    findingClass === 'OBSERVED'
      ? 'Measured from the stored snapshots'
      : findingClass === 'INFERRED'
        ? 'An interpretation of the numbers — not a statement from the creator'
        : 'A suggestion for your channel'
  return (
    <span
      title={hint}
      className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${style}`}
    >
      {findingClass}
    </span>
  )
}
