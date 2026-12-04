import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FlexBlock } from '../config/flexPlan'

/**
 * These tests run in the node environment, which has no localStorage — so one
 * goes in before the module under test is imported. It has to be installed
 * before the import rather than inside `beforeEach`, since `storage` closes over
 * the global at call time and a missing one is swallowed as "nothing stored".
 */
const backing = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => backing.get(k) ?? null,
  setItem: (k: string, v: string) => void backing.set(k, v),
  removeItem: (k: string) => void backing.delete(k),
  clear: () => backing.clear(),
  key: (i: number) => [...backing.keys()][i] ?? null,
  get length() {
    return backing.size
  },
})

const { storage } = await import('./storage')
const { DEFAULT_FLEX_ROUTINE } = await import('../config/flexPlan')
const { FLEX_ROUTINES, defaultFlexPlans } = await import('../config/flexRoutines')

it('does not report an outbox write as durable when browser storage is full', () => {
  const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError') })
  try {
    expect(() => storage.updateQueue(() => [])).toThrow('QuotaExceededError')
  } finally { spy.mockRestore() }
})

describe('in-progress exercise timing', () => {
  beforeEach(() => backing.clear())
  it('retains completed samples across reloads and clears them after logging', () => {
    const saved = { sessionId: 'workout-1', samples: { 'squat:0': [
      { exercise: 'workout:squat:reps:8', totalActiveSec: 42, sets: 1 },
    ] } }
    storage.saveActiveExerciseTimes(saved)
    expect(storage.loadActiveExerciseTimes()).toEqual(saved)
    storage.saveActiveExerciseTimes(null)
    expect(storage.loadActiveExerciseTimes()).toBeNull()
  })
  it('keeps stretch samples with the completed checklist and rest observations', () => {
    const saved = { step: 1, done: ['hang:0'], timingSamples: { 'hang:0':
      { exercise: 'stretch:pancake_hang:60', totalActiveSec: 60, sets: 1 } },
      restLearning: { totalSec: 52, prescribedSec: 55, count: 1 } }
    storage.saveStretch(saved)
    expect(storage.loadStretch()).toEqual(saved)
  })
})

/** A routine that isn't either shipped default, standing in for a coach edit. */
const CUSTOM: FlexBlock[] = [
  {
    label: 'my own block',
    exercises: [
      { key: 'frog', name: 'frog stretch', sets: '5', maxSets: 5, reps: 6, tempo: '', restSec: 30 },
    ],
  },
]

describe('loadFlexPlans', () => {
  beforeEach(() => backing.clear())

  it('ships both defaults on a device that has stored nothing', () => {
    const plans = storage.loadFlexPlans()
    expect(plans.side_split).toEqual(DEFAULT_FLEX_ROUTINE)
    expect(plans.head_to_toe).toEqual(FLEX_ROUTINES.head_to_toe.blocks)
  })

  // The migration that matters: a device that customised its one routine before
  // there were two must not have that work thrown away.
  it('carries a customised single routine over as the side split', () => {
    backing.set('wt.flexplan', JSON.stringify(CUSTOM))
    const plans = storage.loadFlexPlans()
    expect(plans.side_split).toEqual(CUSTOM)
    expect(plans.head_to_toe).toEqual(FLEX_ROUTINES.head_to_toe.blocks)
  })

  it('leaves the old key in place, so a rollback still finds the edit', () => {
    backing.set('wt.flexplan', JSON.stringify(CUSTOM))
    storage.saveFlexPlans(storage.loadFlexPlans())
    expect(JSON.parse(backing.get('wt.flexplan')!)).toEqual(CUSTOM)
  })

  it('prefers the stored map once there is one', () => {
    backing.set('wt.flexplan', JSON.stringify(CUSTOM))
    storage.saveFlexPlans({ ...defaultFlexPlans(), side_split: DEFAULT_FLEX_ROUTINE, head_to_toe: CUSTOM })
    const plans = storage.loadFlexPlans()
    expect(plans.side_split).toEqual(DEFAULT_FLEX_ROUTINE)
    expect(plans.head_to_toe).toEqual(CUSTOM)
  })

  // A map stored by a build that knew fewer routines than this one.
  it('fills in a routine the stored map has never heard of', () => {
    backing.set('wt.flexplans', JSON.stringify({ side_split: CUSTOM }))
    const plans = storage.loadFlexPlans()
    expect(plans.side_split).toEqual(CUSTOM)
    expect(plans.head_to_toe).toEqual(FLEX_ROUTINES.head_to_toe.blocks)
  })

  it('falls back to the defaults on unreadable storage', () => {
    backing.set('wt.flexplans', 'not json')
    backing.set('wt.flexplan', 'not json either')
    const plans = storage.loadFlexPlans()
    expect(plans.side_split).toEqual(DEFAULT_FLEX_ROUTINE)
    expect(plans.head_to_toe).toEqual(FLEX_ROUTINES.head_to_toe.blocks)
  })

  it('updates saved calf stretches while preserving the other exercises', () => {
    const blocks = [{ label: 'calves', exercises: [
      { key: 'calf_stretch', name: 'calf stretch', sets: '2', maxSets: 2, reps: 1,
        tempo: '', holdSec: 90, perSide: true, restSec: 60, setLabels: ['knee straight', 'knee bent'] },
      ...CUSTOM[0].exercises,
    ] }]
    storage.saveFlexPlans({ ...defaultFlexPlans(), side_split: CUSTOM, head_to_toe: blocks })
    const plans = storage.loadFlexPlans()
    expect(plans.head_to_toe[0].exercises[0]).toMatchObject({
      holdSec: 30, maxSets: 3, restSec: 0, sideSwitchSec: 5,
      setLabels: ['foot straight', 'foot in', 'foot out'],
    })
    expect(plans.head_to_toe[0].exercises[1]).toEqual(CUSTOM[0].exercises[0])
    expect(plans.side_split).toEqual(CUSTOM)
  })

  // The floss, the lunge stretch and the front split's three shipped with ten
  // seconds to change sides for a few hours on 2026-11-25; a saved routine
  // carries its own copy of that number.
  it('takes the mistaken ten-second side switch out of a saved routine, once', () => {
    const floss = { ...CUSTOM[0].exercises[0], key: 'sciatic_floss', perSide: true, sideSwitchSec: 10 }
    const saved = [{ label: 'nerve floss', exercises: [floss] }]
    storage.saveFlexPlans({ ...defaultFlexPlans(), head_to_toe: saved })
    expect(storage.loadFlexPlans().head_to_toe[0].exercises[0].sideSwitchSec).toBeUndefined()
    // A ten set after that is someone's own.
    storage.saveFlexPlans({ ...defaultFlexPlans(), head_to_toe: saved })
    expect(storage.loadFlexPlans().head_to_toe[0].exercises[0].sideSwitchSec).toBe(10)
  })

  // The RKC plank left the pelvic tilt routine on 2026-12-04; a saved routine
  // carries its own copy of it.
  it('takes the RKC plank out of a saved pelvic tilt routine, once', () => {
    const plank = { ...CUSTOM[0].exercises[0], key: 'rkc_plank', holdSec: 30, openHold: true }
    const saved = [...CUSTOM, { label: 'abs', exercises: [plank] }]
    storage.saveFlexPlans({ ...defaultFlexPlans(), pelvic_tilt: saved })
    expect(storage.loadFlexPlans().pelvic_tilt).toEqual(CUSTOM)
    // One put back after that is someone's own.
    storage.saveFlexPlans({ ...defaultFlexPlans(), pelvic_tilt: saved })
    expect(storage.loadFlexPlans().pelvic_tilt).toEqual(saved)
  })

  it('round-trips a saved map', () => {
    storage.saveFlexPlans({ ...defaultFlexPlans(), side_split: CUSTOM, head_to_toe: CUSTOM })
    expect(storage.loadFlexPlans()).toEqual({ ...defaultFlexPlans(), side_split: CUSTOM, head_to_toe: CUSTOM })
  })
})

describe('the stretch session snapshot', () => {
  beforeEach(() => backing.clear())

  it('remembers the routine, core decision, and skipped exercises and sets across a reload', () => {
    storage.saveStretch({
      step: 3,
      done: ['a'],
      routine: 'head_to_toe',
      core: false,
      skipped: ['calf_stretch'],
      skippedSteps: ['hamstring:1'],
    })
    const saved = storage.loadStretch()!
    expect(saved.routine).toBe('head_to_toe')
    expect(saved.core).toBe(false)
    expect(saved.skipped).toEqual(['calf_stretch'])
    expect(saved.skippedSteps).toEqual(['hamstring:1'])
  })

  // A session that predates the two routines carries neither field; the callers
  // read that as a side split with its core intact.
  it('leaves both absent on a session saved before they existed', () => {
    storage.saveStretch({ step: 0, done: [] })
    const saved = storage.loadStretch()!
    expect(saved.routine).toBeUndefined()
    expect(saved.core).toBeUndefined()
  })

  it('clears the snapshot when the session ends', () => {
    storage.saveStretch({ step: 0, done: [], routine: 'head_to_toe' })
    storage.saveStretch(null)
    expect(storage.loadStretch()).toBeNull()
  })
})
