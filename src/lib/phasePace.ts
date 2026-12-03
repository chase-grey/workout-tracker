import type { Point } from './progress'
import { daysBetween, weekStartISO } from './dates'
import { localTrend } from './fitLine'
import { TREND_HALF_WIDTH_DAYS } from './massSplit'

/**
 * How fast a bulk or a cut is going, from the weigh-ins alone.
 *
 * Pace needs no body fat reading: it is pounds a week against bodyweight, and
 * the trials that set the bands measured exactly that. So anyone who weighs in
 * and has said which way they are going gets it, and it covers the whole bulk
 * or cut, not only the weeks since body fat was first read (Chase, 2026-12-03:
 * his bulk began in July, the readings in late September, and the pace was
 * being measured over the second half only).
 *
 * **Where a bulk or cut starts** is where the weight last turned: for a bulk,
 * the low the weight has climbed from; for a cut, the high it has come down
 * from. Read on weekly averages, walking back from the newest week until the
 * weight stands {@link TURN_PCT} percent on the wrong side of the lowest
 * (highest) week passed on the way, which is an earlier cut or bulk and not
 * part of this one. Within that stretch the start is the lowest week, the
 * newest {@link MIN_PACE_DAYS} days left out while there are older weeks to
 * choose from, so a plateau that dips a few ounces under where it began does
 * not move the start to the dip and leave nothing to read. Nobody is asked
 * for a date: the profile says only which way, and the scale already knows
 * when.
 *
 * **The rate** is measured the way the muscle and fat split measures its own
 * (see massSplit.massTrend): from the trend through the mornings at the first
 * week to the latest weigh-in as logged, over the weeks between. Under
 * {@link MIN_PACE_DAYS} a pound of water either way swamps it and there is no
 * reading yet.
 *
 * **The bulk's bands** are the intermediate row of Nuckols' table from the
 * five rate-of-gain trials (macrofactor.com/bulking-calculator): conservative
 * 0.15, happy medium 0.325, aggressive 0.575, very aggressive 0.8 percent of
 * bodyweight a week, which brackets the 0.25 to 0.5 that Iraki et al. (2019,
 * Sports 7:154) give novice and intermediate bodybuilders. Past the aggressive
 * mark the extra weight was mostly fat.
 *
 * **The cut's bands** are Helms, Aragon and Fitschen's (2014, JISSN 11:20)
 * half to one percent of bodyweight a week, the range that held on to lean
 * mass; Garthe et al. (2011) lost at 0.7 and at 1.4 percent, and only the slow
 * group kept, and added to, its muscle. So under half a percent is slow, half
 * to one steady, one to one and a half fast, and past that too fast.
 */

export type PhaseDirection = 'gain' | 'lose'

export const MIN_PACE_DAYS = 14

/** Percent of bodyweight the weight must stand on the wrong side of the turn to be an earlier phase. */
export const TURN_PCT = 4

/** Where the pace falls, slowest first. */
export const PACE_BANDS = ['slow', 'steady', 'fast', 'too fast'] as const
export type PaceBand = (typeof PACE_BANDS)[number]

/** Percent of bodyweight a week at the top of each band but the last. */
export const PACE_CEILINGS: Record<PhaseDirection, readonly [number, number, number]> = {
  gain: [0.2, 0.45, 0.8],
  lose: [0.5, 1, 1.5],
}

export type PhasePace =
  | { ready: false; direction: PhaseDirection; start: string; days: number }
  | {
      ready: true
      direction: PhaseDirection
      /** The first day of the week the bulk or cut is counted from. */
      start: string
      /** From there to the latest weigh-in. */
      days: number
      /** The weight trend at the start, lbs. */
      startWeight: number
      /** Pounds a week the weight has changed, signed, and that as a percent of the starting weight. */
      lbsPerWeek: number
      pctPerWeek: number
      pace: PaceBand
      /** Where in the track the marker sits, 0 (slowest) to 1 (fastest). */
      paceAt: number
    }

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n))
const byDate = (a: Point, b: Point): number => a.date.localeCompare(b.date)

/**
 * Which band a rate lands in, and how far along the whole track it sits.
 * `pctPerWeek` is the rate in the phase's own direction: gained on a bulk,
 * lost on a cut.
 */
export function paceOf(pctPerWeek: number, direction: PhaseDirection = 'gain'): { band: PaceBand; at: number } {
  const ceilings = PACE_CEILINGS[direction]
  const edges = [0, ...ceilings, ceilings[2] * 2]
  for (let i = 0; i < PACE_BANDS.length; i++) {
    const floor = edges[i]
    const top = edges[i + 1]
    if (pctPerWeek < top || i === PACE_BANDS.length - 1) {
      const within = clamp01((pctPerWeek - floor) / (top - floor))
      return { band: PACE_BANDS[i], at: (i + within) / PACE_BANDS.length }
    }
  }
  return { band: 'too fast', at: 1 }
}

/** The first day of the week this bulk or cut is counted from; null with no weigh-ins. */
export function phaseStart(weights: Point[], direction: PhaseDirection): string | null {
  const sums = new Map<string, { sum: number; n: number }>()
  for (const w of weights) {
    const week = sums.get(weekStartISO(w.date)) ?? { sum: 0, n: 0 }
    week.sum += w.value
    week.n += 1
    sums.set(weekStartISO(w.date), week)
  }
  // Turned over for a cut, so both directions look for a low.
  const sign = direction === 'gain' ? 1 : -1
  const weeks = [...sums.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, { sum, n }]) => ({ date, value: (sign * sum) / n }))
  if (weeks.length === 0) return null

  let low = weeks[weeks.length - 1].value
  let from = weeks.length - 1
  for (let i = weeks.length - 1; i >= 0; i--) {
    if (weeks[i].value - low >= (TURN_PCT / 100) * Math.abs(low)) break
    low = Math.min(low, weeks[i].value)
    from = i
  }
  const stretch = weeks.slice(from)
  const newest = weeks[weeks.length - 1].date
  const settled = stretch.filter((w) => daysBetween(w.date, newest) >= MIN_PACE_DAYS)
  // The earliest of equals: reduce keeps the first week it met at the low.
  return (settled.length ? settled : stretch).reduce((a, b) => (b.value < a.value ? b : a)).date
}

export function phasePace(weights: Point[], direction: PhaseDirection): PhasePace | null {
  const start = phaseStart(weights, direction)
  if (!start) return null
  const used = weights.filter((w) => w.date >= start).sort(byDate)
  const last = used[used.length - 1]
  const days = daysBetween(start, last.date)
  const notYet: PhasePace = { ready: false, direction, start, days }
  if (days < MIN_PACE_DAYS) return notYet

  const x = (date: string) => daysBetween(start, date)
  const trend = localTrend(
    used.map((w) => x(w.date)),
    used.map((w) => w.value),
    TREND_HALF_WIDTH_DAYS,
  )
  if (!trend) return notYet

  // The first week is read where its weigh-ins were, on average, as the split's is.
  const firstWeek = used.filter((w) => weekStartISO(w.date) === start)
  const startDay = firstWeek.reduce((s, w) => s + x(w.date), 0) / firstWeek.length
  const startWeight = trend.at(startDay).value
  const weeks = (x(last.date) - startDay) / 7
  const lbsPerWeek = weeks > 0 ? (last.value - startWeight) / weeks : 0
  const pctPerWeek = (100 * lbsPerWeek) / startWeight
  const inDirection = direction === 'gain' ? pctPerWeek : -pctPerWeek
  const { band, at } = paceOf(Math.max(0, inDirection), direction)

  return {
    ready: true,
    direction,
    start,
    days,
    startWeight: Math.round(startWeight * 10) / 10,
    lbsPerWeek: Math.round(lbsPerWeek * 100) / 100,
    pctPerWeek: Math.round(pctPerWeek * 100) / 100,
    pace: band,
    paceAt: at,
  }
}
