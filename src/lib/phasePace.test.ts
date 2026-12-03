import { describe, it, expect } from 'vitest'
import type { Point } from './progress'
import { toISODate } from './dates'
import { MIN_PACE_DAYS, paceOf, phasePace, phaseStart } from './phasePace'

/** One weigh-in every `everyDays`, from a Monday, walking through `legs` of [weeks, lbs a week]. */
function weighIns(from: number, legs: [weeks: number, perWeek: number][], everyDays = 2): Point[] {
  const out: Point[] = []
  const day = new Date(2026, 0, 5)
  let weight = from
  for (const [weeks, perWeek] of legs) {
    for (let d = 0; d < weeks * 7; d += everyDays) {
      out.push({ date: toISODate(day), value: Math.round(weight * 10) / 10 })
      day.setDate(day.getDate() + everyDays)
      weight += (perWeek * everyDays) / 7
    }
  }
  return out
}

describe('paceOf', () => {
  it('bands a bulk around the intermediate rates of gain', () => {
    expect(paceOf(0.1).band).toBe('slow')
    expect(paceOf(0.3).band).toBe('steady')
    expect(paceOf(0.6).band).toBe('fast')
    expect(paceOf(1).band).toBe('too fast')
  })

  it('bands a cut at half, one and one and a half percent a week', () => {
    expect(paceOf(0.3, 'lose').band).toBe('slow')
    expect(paceOf(0.7, 'lose').band).toBe('steady')
    expect(paceOf(1.2, 'lose').band).toBe('fast')
    expect(paceOf(1.6, 'lose').band).toBe('too fast')
  })

  it('slides the marker from standing still to twice the top rate', () => {
    expect(paceOf(0).at).toBe(0)
    expect(paceOf(0.2).at).toBeCloseTo(0.25)
    expect(paceOf(0.8).at).toBeCloseTo(0.75)
    expect(paceOf(5).at).toBe(1)
    expect(paceOf(1, 'lose').at).toBeCloseTo(0.5)
  })
})

describe('phaseStart', () => {
  it('is the first weigh-in when the weight has only gone one way', () => {
    const w = weighIns(160, [[12, 0.8]])
    expect(phaseStart(w, 'gain')).toBe(w[0].date)
    expect(phaseStart(weighIns(200, [[12, -1.5]]), 'lose')).toBe(w[0].date)
  })

  it('is the low a bulk climbed from, not the months before it', () => {
    // Up, down through a cut, then the bulk: the low is at week 20.
    const w = weighIns(167, [
      [12, 0.5],
      [8, -1.2],
      [18, 0.9],
    ])
    const low = w.reduce((a, b) => (b.value < a.value ? b : a))
    const start = phaseStart(w, 'gain')!
    expect(start <= low.date).toBe(true)
    expect(start > w[60].date).toBe(true)
  })

  it('is the high a cut came down from', () => {
    const w = weighIns(170, [
      [10, 1],
      [8, -1.5],
    ])
    const high = w.reduce((a, b) => (b.value > a.value ? b : a))
    const start = phaseStart(w, 'lose')!
    expect(Math.abs(new Date(start).getTime() - new Date(high.date).getTime())).toBeLessThanOrEqual(7 * 86400000)
  })

  it('stays put when a plateau dips a little under where the bulk began', () => {
    const w = weighIns(170, [
      [3, 0],
      [6, 0.3],
      [4, -0.5],
    ])
    expect(phaseStart(w, 'gain')).toBe(w[0].date)
  })

  it('has nothing to say with no weigh-ins', () => {
    expect(phaseStart([], 'gain')).toBeNull()
    expect(phasePace([], 'gain')).toBeNull()
  })
})

describe('phasePace', () => {
  it('reads a bulk over every week since it began, with no body fat reading at all', () => {
    const p = phasePace(weighIns(165, [[16, 0.6]]), 'gain')!
    expect(p.ready).toBe(true)
    if (!p.ready) return
    expect(p.days).toBeGreaterThan(100)
    expect(p.lbsPerWeek).toBeCloseTo(0.6, 1)
    expect(p.pctPerWeek).toBeCloseTo(0.36, 1)
    expect(p.pace).toBe('steady')
  })

  it('reads a cut as pounds lost, banded on the cut’s own rates', () => {
    const p = phasePace(weighIns(200, [[10, -3.4]]), 'lose')!
    if (!p.ready) throw new Error('not ready')
    expect(p.lbsPerWeek).toBeCloseTo(-3.4, 1)
    expect(p.pace).toBe('too fast')
    const steady = phasePace(weighIns(200, [[10, -1.5]]), 'lose')!
    expect(steady.ready && steady.pace).toBe('steady')
  })

  it('leaves the weeks before the bulk out of the rate', () => {
    const p = phasePace(
      weighIns(167, [
        [12, 0.5],
        [8, -1.2],
        [18, 0.9],
      ]),
      'gain',
    )!
    if (!p.ready) throw new Error('not ready')
    expect(p.lbsPerWeek).toBeGreaterThan(0.75)
    expect(p.days).toBeLessThan(20 * 7)
  })

  it('never puts a weight going the wrong way below standing still', () => {
    const p = phasePace(weighIns(170, [[8, 0.2]]), 'lose')!
    if (!p.ready) throw new Error('not ready')
    expect(p.lbsPerWeek).toBeGreaterThan(0)
    expect(p.pace).toBe('slow')
    expect(p.paceAt).toBe(0)
  })

  it('has no reading inside the first two weeks', () => {
    const p = phasePace(weighIns(170, [[1.5, 1]]), 'gain')!
    expect(p.ready).toBe(false)
    expect(p.days).toBeLessThan(MIN_PACE_DAYS)
  })
})
