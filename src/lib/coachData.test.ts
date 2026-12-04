/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COACH_DATA, COACH_DATA_KINDS, coachData, type CoachLogs } from './coachData'

const logs: CoachLogs = {
  workouts: [
    { session_id: 's1', date: '2026-11-04', day_type: 'push', exercise: 'bench_press', set_number: 2, weight_lbs: 180, reps: 5, notes: '' },
    { session_id: 's1', date: '2026-11-04', day_type: 'push', exercise: 'bench_press', set_number: 1, weight_lbs: 180, reps: 6, notes: '' },
    { session_id: 's2', date: '2025-03-01', day_type: 'pull', exercise: 'pull_up', set_number: 1, weight_lbs: null, reps: 8, notes: '' },
  ] as CoachLogs['workouts'],
  bodyWeights: [
    { date: '2026-12-01', weightLbs: 179.6 },
    { date: '2026-11-30', weightLbs: 179.9 },
  ],
  measurements: [{ date: '2026-12-01', bodyFatPct: 14.4, note: '' }],
  calorieEntries: [
    { date: '2026-12-02', calories: 4310, protein: 182 },
    { date: '2026-12-03', calories: 4520, protein: 190, carbs: 560, fat: 150 },
  ] as CoachLogs['calorieEntries'],
  flexEntries: [
    { date: '2026-12-02', splitDeg: null, tailorsLeftDeg: null, tailorsRightDeg: null, warmSplitDeg: 131, routines: ['side_split'] },
  ] as unknown as CoachLogs['flexEntries'],
  cardioEntries: [{ id: 'c1', date: '2026-11-29', kind: 'run', minutes: 30, distanceMi: 3 }] as CoachLogs['cardioEntries'],
  durations: [{ date: '2026-12-03', kind: 'workout', dayType: 'pull', totalSec: 3120, restSec: 1500 }] as CoachLogs['durations'],
  streakHistory: [],
  lockedGoals: undefined,
}

describe('coachData', () => {
  // The two the complaint named, in its own terms: ask, and the numbers come back.
  it('answers with the calories eaten, the macros and the goal that day', () => {
    const out = coachData('calories', {}, logs)
    expect(out).toContain('2026-12-03: calories=4520, protein=190, carbs=560, fat=150, goal=')
    expect(out.indexOf('2026-12-02')).toBeLessThan(out.indexOf('2026-12-03'))
  })

  it('answers with the stretch log: the routines done and the angles measured', () => {
    const out = coachData('stretch_log', {}, logs)
    expect(out).toContain('2026-12-02: warmSplitDeg=131, routines=["side_split"]')
    // A reading that was not taken is not a reading of nothing.
    expect(out).not.toContain('splitDeg=null')
  })

  it('reaches back past the ninety days the prompt carries', () => {
    expect(coachData('workouts', { to: '2025-12-31' }, logs)).toContain('2025-03-01: day=pull, sets=')
    expect(coachData('workouts', { to: '2025-12-31' }, logs)).toContain('BWx8')
    expect(coachData('workouts', { to: '2025-12-31' }, logs)).not.toContain('2026-11-04')
  })

  it('lists a day’s sets in the order they were done', () => {
    expect(coachData('workouts', { from: '2026-01-01' }, logs)).toMatch(/180x6, 180x5/)
  })

  it('keeps to the dates asked for, and says when there is nothing in them', () => {
    expect(coachData('body_weight', { from: '2026-12-01' }, logs)).not.toContain('2026-11-30')
    expect(coachData('cardio', { from: '2026-12-01' }, logs)).toBe('cardio from 2026-12-01 to today: nothing logged.')
    // A date that is not one is no filter at all, rather than an empty answer.
    expect(coachData('body_weight', { from: 'last week' }, logs)).toContain('2026-11-30')
  })

  it('names the kinds when asked for one it has not got', () => {
    expect(coachData('sleep', {}, logs)).toContain('no such data: sleep')
    expect(coachData('sleep', {}, logs)).toContain('calories')
  })

  it('keeps the newest rows of a long history and says how to get the rest', () => {
    const years = Array.from({ length: 2000 }, (_, i) => {
      const d = new Date(Date.UTC(2021, 0, 1 + i)).toISOString().slice(0, 10)
      return { date: d, weightLbs: 170 + (i % 10) }
    })
    const out = coachData('body_weight', {}, { ...logs, bodyWeights: years }, 5000)
    expect(out.length).toBeLessThan(5400)
    expect(out).toContain(years[years.length - 1].date)
    expect(out).not.toContain(`\n${years[0].date}:`)
    expect(out).toMatch(/older rows left out to keep this short; ask again with to=\d{4}-\d{2}-\d{2}/)
  })

  it('answers every kind without throwing, on logs with nothing in them', () => {
    const empty: CoachLogs = {
      workouts: [], bodyWeights: [], measurements: [], calorieEntries: [], flexEntries: [],
      cardioEntries: [], durations: [], streakHistory: [], lockedGoals: undefined,
    }
    for (const kind of COACH_DATA_KINDS) expect(coachData(kind, {}, empty)).toBe(`${kind}: nothing logged.`)
  })
})

// "Anything else i'm logging": a log the app starts keeping is either handed to
// the coach or named here as not being one, when it is added and not when it is
// next asked about.
const NOT_LOGS = [
  'Settings', 'ActiveSession', 'Issues', 'Signups', 'ExerciseAverages', 'LastSync', 'BackendVersion', 'Queue',
  'Plan', 'PlanRevision', 'FlexPlans', 'ActiveStep', 'ActiveStepKey', 'ActiveRest', 'RestTally',
  'ActiveExerciseTimes', 'OffClock', 'SetClock', 'FastMode', 'Skipped', 'Stretch',
]

it('gives the coach every log the app stores', () => {
  const storage = readFileSync(join(process.cwd(), 'src/services/storage.ts'), 'utf8')
  const stored = [...storage.matchAll(/^\s*load([A-Z]\w*)\s*:/gm)].map((m) => m[1])
  expect(stored.length).toBeGreaterThan(10)
  const given = Object.values(COACH_DATA).flatMap((d) => d.stores)
  expect(stored.filter((name) => !given.includes(name) && !NOT_LOGS.includes(name))).toEqual([])
  // And nothing here reads a store that is gone.
  expect(given.filter((name) => !stored.includes(name))).toEqual([])
})
