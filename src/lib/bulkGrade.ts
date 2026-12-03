import type { MassTrend } from './massSplit'

/**
 * How clean a bulk has been: what share of the weight gained was lean. How
 * fast it went on is the other thing the research measures, and needs no body
 * fat reading, so it is read on its own over the whole bulk (see
 * lib/phasePace); the panel draws the two as two tracks.
 *
 * The share bands follow Nuckols' reading of the five rate-of-gain trials
 * (Rozenek, Garthe, Helms, Smith, Sanchez — macrofactor.com/bulking-calculator):
 * a well-run surplus should land two thirds to three quarters of the gain as
 * fat-free mass; trained lifters gaining at ~0.16 %/week put on ~85 % lean,
 * at ~0.38 %/week ~65 %, and the "very aggressive" end is defined there as
 * accepting fat as half of what you gain. So three quarters and up is as lean as
 * a surplus gets, two thirds is the clean band, better than even is a little
 * loose, and more fat than muscle is the dirty bulk.
 *
 * The share is read off the chart (see massSplit.massTrend), over the span
 * from the first week with a body-fat reading, on the trends, to the latest
 * weigh-in and reading as logged, which is where the chart ends. So it is the
 * same gain as the figures in the chart's header, and moves with a weigh-in
 * the way they do. A couple of weeks is too short to grade — a pound of water
 * either way swamps the signal — so under {@link MIN_GRADE_DAYS} there is no
 * reading yet.
 *
 * There is deliberately no one-word verdict rolled up from the share and the
 * pace. An earlier cut printed one — "leaning dirty" over a track lit at
 * "clean" whenever the pace was the thing drifting — and the headline
 * contradicted the evidence under it more often than it summed it up. The two
 * tracks are the grade.
 */

export const MIN_GRADE_DAYS = 14

/** Where muscle's share of the gain falls, best first. */
export const PARTITION_BANDS = ['lean', 'clean', 'loose', 'dirty'] as const
export type PartitionBand = (typeof PARTITION_BANDS)[number]

/** Share of the gain that is muscle at the bottom of each band but the last. */
export const PARTITION_FLOORS = [0.75, 2 / 3, 0.5] as const

export type BulkGrade =
  | { ready: false; days: number }
  | {
      ready: true
      days: number
      /** Muscle's share of the weight gained, 0–1; over 1 on a recomp, null when nothing went on. */
      share: number | null
      partition: PartitionBand | null
      /** Where in the partition track the marker sits, 0 (leanest) to 1 (dirtiest). */
      partitionAt: number | null
    }

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n))

/** Which band `share` lands in, and how far along the whole track it sits. */
export function partitionOf(share: number): { band: PartitionBand; at: number } {
  // Each band is a quarter of the track; the marker slides within its quarter.
  const edges = [1, ...PARTITION_FLOORS, 0]
  for (let i = 0; i < PARTITION_BANDS.length; i++) {
    const top = edges[i]
    const floor = edges[i + 1]
    if (share >= floor || i === PARTITION_BANDS.length - 1) {
      const within = clamp01((top - share) / (top - floor))
      return { band: PARTITION_BANDS[i], at: (i + within) / PARTITION_BANDS.length }
    }
  }
  return { band: 'dirty', at: 1 }
}

export function bulkGrade(trend: MassTrend | null): BulkGrade {
  if (!trend) return { ready: false, days: 0 }
  const { days } = trend
  if (days < MIN_GRADE_DAYS) return { ready: false, days }

  // On a recomp — fat down, muscle up — muscle is more than all of the gain, and
  // the marker pins to the lean end rather than running off the track.
  const share = trend.weightPerWeek > 0 ? trend.leanPerWeek / trend.weightPerWeek : null
  const split = share != null ? partitionOf(Math.min(1, share)) : null

  return {
    ready: true,
    days,
    share,
    partition: split?.band ?? null,
    partitionAt: split?.at ?? null,
  }
}
