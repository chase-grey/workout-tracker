import { useMemo } from 'react'
import { bulkGrade, PARTITION_BANDS } from '../../lib/bulkGrade'
import type { MassTrend } from '../../lib/massSplit'
import { PACE_BANDS, type PhaseDirection, type PhasePace } from '../../lib/phasePace'

/**
 * One reading on a four-band track: the band it falls in lit in the accent, a
 * marker at the exact spot inside it, and the band names ruled underneath so
 * the distance to the next one — to dirty, to too fast — is there to see.
 */
function Track({
  value,
  bands,
  at,
  active,
}: {
  value: string
  bands: readonly string[]
  at: number | null
  active: string | null
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="w-20 shrink-0 pt-0.5 text-sm font-medium tabular-nums">{value}</div>
      <div className="min-w-0 flex-1">
        <div className="relative flex h-2.5 gap-0.5">
          {bands.map((b) => (
            <div key={b} className={`flex-1 rounded-sm ${b === active ? 'bg-accent' : 'bg-surface-2'}`} />
          ))}
          {at != null && (
            <div
              className="absolute top-1/2 h-4 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-on-accent ring-2 ring-accent"
              style={{ left: `${Math.min(98, Math.max(2, at * 100))}%` }}
            />
          )}
        </div>
        <div className="mt-1 flex text-[10px] leading-none">
          {bands.map((b) => (
            <span
              key={b}
              className={`flex-1 text-center ${b === active ? 'font-semibold text-neutral-200' : 'text-neutral-500'}`}
            >
              {b}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** "19 weeks, since jul 20": how long a track's reading covers, and from when. */
function spanLabel(days: number, since?: string): string {
  const weeks = Math.round(days / 7)
  const span = `${weeks} ${weeks === 1 ? 'week' : 'weeks'}`
  if (!since) return span
  const [, month, day] = since.split('-').map(Number)
  return `${span}, since ${MONTHS[month - 1]} ${day}`
}

/** Pounds a week as the scale moved: bare on a bulk, signed on a cut, where either way can show. */
function rateLabel(lbsPerWeek: number, direction: PhaseDirection): string {
  const n = lbsPerWeek.toFixed(1)
  const sign = direction === 'lose' && lbsPerWeek > 0 ? '+' : ''
  return `${sign}${n} lb/wk`
}

/**
 * How the bulk or cut is going, judged on the two things the trials measure:
 * how fast the weight is moving (lib/phasePace), and how much of what went on
 * is muscle (lib/bulkGrade). Two tracks, each with the marker sat where this
 * one falls, so a reading drifting toward the dirty end is visible weeks
 * before it gets there.
 *
 * Each track says what it covers, because they cover different stretches: the
 * pace needs only the scale and runs from where the weight last turned, the
 * share needs body fat and runs from the first reading. With no reading at
 * all the pace stands alone, which is the panel anyone who weighs in gets.
 *
 * No headline over them: a one-word call rolled up from two readings only
 * ever argued with the track it was summarising (see the note in
 * lib/bulkGrade).
 */
export function BulkGradePanel({ trend, pace }: { trend: MassTrend | null; pace: PhasePace | null }) {
  const grade = useMemo(() => bulkGrade(trend), [trend])
  if (!trend && !pace) return null

  const phase = pace?.direction === 'lose' ? 'cut' : 'bulk'
  if (!grade.ready && !pace?.ready) {
    return (
      <div className="flex items-center justify-between rounded-2xl bg-surface px-4 py-3 text-sm">
        <span className="font-semibold">too soon to grade</span>
        <span className="text-neutral-500">{pace?.days ?? grade.days} days in</span>
      </div>
    )
  }

  const shareLabel = !grade.ready
    ? ''
    : grade.share == null
      ? 'none'
      : grade.share >= 1
        ? 'all muscle'
        : grade.share <= 0
          ? 'all fat'
          : `${Math.round(grade.share * 100)}% muscle`

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-surface px-4 py-3">
      {grade.ready && (
        <div className="flex flex-col gap-2">
          <span className="text-xs text-neutral-500">muscle vs fat · {spanLabel(grade.days)}</span>
          <Track value={shareLabel} bands={PARTITION_BANDS} at={grade.partitionAt} active={grade.partition} />
        </div>
      )}
      {pace?.ready && (
        <div className="flex flex-col gap-2">
          <span className="text-xs text-neutral-500">
            {phase} · {spanLabel(pace.days, pace.start)}
          </span>
          <Track
            value={rateLabel(pace.lbsPerWeek, pace.direction)}
            bands={PACE_BANDS}
            at={pace.paceAt}
            active={pace.pace}
          />
        </div>
      )}
    </div>
  )
}
