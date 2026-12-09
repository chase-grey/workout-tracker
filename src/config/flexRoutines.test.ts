import { buildCoreSteps, buildFlexSteps, buildSessionSteps, carriedReps, carriedWeight, heldSets, loadedExerciseOf, loadedTarget, loggedExerciseOf, stepWorkSec } from '../lib/flexSteps'
import { toISODate } from '../lib/dates'
import type { WorkoutRow } from '../types'
import { settleInSec } from '../lib/settleIn'
import { describe, expect, it } from 'vitest'
import { FLEX_ROUTINES, FLEX_ROUTINE_KEYS, flexRoutineOf } from './flexRoutines'
import { DEFAULT_FLEX_ROUTINE } from './flexPlan'
import { parseTempo } from '../lib/tempo'
import {
  cycleCloses,
  motionForPhases,
  phaseDepths,
  phaseDrives,
  phaseEfforts,
} from '../lib/rhythmMotion'
import { PHOTO_SHOT, coldGate } from '../lib/photoSteps'

const HEAD_TO_TOE = FLEX_ROUTINES.head_to_toe
const exercises = HEAD_TO_TOE.blocks.flatMap((b) => b.exercises)
const byKey = (key: string) => {
  const ex = exercises.find((e) => e.key === key)
  if (!ex) throw new Error(`no exercise ${key}`)
  return ex
}

describe('the routine registry', () => {
  it('covers every key, keyed by itself', () => {
    for (const key of FLEX_ROUTINE_KEYS) expect(FLEX_ROUTINES[key].key).toBe(key)
  })

  it('keeps the side split pointed at the shipped default blocks', () => {
    expect(FLEX_ROUTINES.side_split.blocks).toBe(DEFAULT_FLEX_ROUTINE)
  })

  it('falls back to the side split for an unset key', () => {
    expect(flexRoutineOf(undefined)).toBe(FLEX_ROUTINES.side_split)
    expect(flexRoutineOf('head_to_toe')).toBe(HEAD_TO_TOE)
  })

  it('offers only shots that exist, and no shot to both routines', () => {
    const seen = new Set<string>()
    for (const key of FLEX_ROUTINE_KEYS) {
      const r = FLEX_ROUTINES[key]
      for (const shot of [...r.coldShots, ...r.warmShots]) {
        expect(PHOTO_SHOT[shot]).toBeDefined()
        expect(seen.has(shot)).toBe(false)
        seen.add(shot)
      }
    }
  })

  it('offers each routine its cold shots warm as well', () => {
    for (const key of FLEX_ROUTINE_KEYS) {
      const r = FLEX_ROUTINES[key]
      expect(r.coldShots.every((s) => PHOTO_SHOT[s].cold)).toBe(true)
      expect(r.warmShots.some((s) => PHOTO_SHOT[s].cold)).toBe(false)
      // Posture doesn't warm up: a plain shot is taken once, at the top.
      expect(r.warmShots.map((s) => PHOTO_SHOT[s].mode).sort()).toEqual(
        r.coldShots.filter((s) => !PHOTO_SHOT[s].plain).map((s) => PHOTO_SHOT[s].mode).sort(),
      )
    }
  })

  it('ships the pelvic tilt corrective as posted but for its plank: five moves, the thrust the one that is loaded', () => {
    const r = FLEX_ROUTINES.pelvic_tilt
    expect(r.weeklyDays).toEqual([{ from: '2026-11-23', days: 4 }])
    const moves = r.blocks.flatMap((b) => b.exercises)
    expect(moves.map((e) => [e.key, e.maxSets, e.holdSec ?? e.reps, !!e.perSide])).toEqual([
      ['lying_pelvic_tilt', 1, 10, false],
      ['standing_pelvic_tilt', 1, 10, false],
      ['hip_thrust', 3, 10, false],
      // The one departure from the post: a single ninety seconds a side for each.
      ['lunge_stretch', 1, 90, true],
      ['rectus_femoris_stretch', 1, 90, true],
    ])
    expect(moves.filter((e) => e.load).map((e) => e.key)).toEqual(['hip_thrust'])
    expect(r.coldShots).toEqual(['pelvic-tilt'])
    expect(coldGate('pelvic_tilt')).toMatchObject({ id: 'posture', title: 'posture photo' })
  })
})

describe('a loaded exercise in a routine', () => {
  const steps = buildSessionSteps(FLEX_ROUTINES.pelvic_tilt.blocks, { core: false })

  it('stands where the plan put it, as typed-in sets', () => {
    expect(steps.map((s) => `${s.kind}:${s.exKey}`).filter((k, i, all) => k !== all[i - 1])).toEqual([
      'flex:lying_pelvic_tilt',
      'flex:standing_pelvic_tilt',
      'core:hip_thrust',
      'flex:lunge_stretch',
      'flex:rectus_femoris_stretch',
    ])
    const thrusts = steps.filter((s) => s.kind === 'core')
    expect(thrusts).toHaveLength(3)
    expect(thrusts[0]).toMatchObject({ repMin: 10, repMax: 20, restSec: 45, round: 0 })
    expect(new Set(steps.map((s) => s.stepKey)).size).toBe(steps.length)
  })

  it('names the exercise the session logs its sets under', () => {
    expect(loadedExerciseOf(steps)).toMatchObject({ key: 'hip_thrust', repMin: 10, repMax: 20 })
    expect(loadedExerciseOf(buildSessionSteps(FLEX_ROUTINES.head_to_toe.blocks, { core: false }))).toBeNull()
  })

  describe('the thrust never asks for more than the 35 lbs there is', () => {
    const yesterday = toISODate(new Date(Date.now() - 86_400_000))
    /** Three sets of the thrust at one weight and rep count, logged yesterday. */
    const thrusts = (weight: number | null, reps: number): WorkoutRow[] =>
      [1, 2, 3].map((n) => ({
        session_id: 's1',
        date: yesterday,
        day_type: 'push',
        exercise: 'hip_thrust',
        set_number: n,
        weight_lbs: weight,
        reps,
        notes: '',
        is_historical: false,
      }))
    const loaded = loadedExerciseOf(steps)!

    it('carries the cap from the routine to the session', () => {
      expect(loaded.weightCapLbs).toBe(35)
    })

    it('lands the last step on 35 rather than past it', () => {
      expect(loadedTarget(thrusts(30, 20), loaded).weightLbs).toBe(35)
      expect(loadedTarget(thrusts(25, 20), loaded).weightLbs).toBe(35)
    })

    it('adds a rep at 35, and keeps adding them past the top of the range', () => {
      expect(loadedTarget(thrusts(35, 14), loaded)).toEqual({ weightLbs: 35, reps: 15 })
      expect(loadedTarget(thrusts(35, 20), loaded)).toEqual({ weightLbs: 35, reps: 21 })
      expect(loadedTarget(thrusts(35, 31), loaded)).toEqual({ weightLbs: 35, reps: 32 })
    })

    it('brings a heavier set in the history back down to 35', () => {
      expect(loadedTarget(thrusts(45, 12), loaded).weightLbs).toBe(35)
    })

    it('leaves a set done without a plate without one', () => {
      expect(loadedTarget(thrusts(null, 12), loaded).weightLbs).toBeNull()
    })
  })

  it('runs an open hold until it is ended, and logs what each one ran to', () => {
    // No routine ships one since the RKC plank left the pelvic tilt routine
    // (2026-12-04); this is that plank as it stood.
    const withPlank = buildSessionSteps([
      { label: 'abs', exercises: [{ key: 'rkc_plank', name: 'RKC plank', sets: '2', maxSets: 2, reps: 1, tempo: '', holdSec: 30, openHold: true, restSec: 45 }] },
    ], { core: false })
    const planks = withPlank.filter((s) => s.exKey === 'rkc_plank')
    expect(planks.map((s) => s.kind === 'flex' && s.openHold)).toEqual([true, true])
    const [a, b] = planks.map((s) => s.stepKey)
    expect(heldSets(withPlank, new Set([a, b]), { [a]: 34, [b]: 29 })).toEqual([
      { exercise: 'rkc_plank', sets: [{ reps: 34, weightLbs: null }, { reps: 29, weightLbs: null }] },
    ])
    // One not finished, or with no time on its clock, isn't logged.
    expect(heldSets(withPlank, new Set([a]), { [a]: 34, [b]: 29 })[0].sets).toHaveLength(1)
    expect(heldSets(withPlank, new Set([a, b]), { [a]: 0 })).toEqual([])
    expect(planks.map((s) => loggedExerciseOf(s))).toEqual([
      { key: 'rkc_plank', name: 'RKC plank', unit: 'sec' },
      { key: 'rkc_plank', name: 'RKC plank', unit: 'sec' },
    ])
  })

  it('ships no plank and no open hold in any routine', () => {
    for (const key of FLEX_ROUTINE_KEYS) {
      const all = buildSessionSteps(FLEX_ROUTINES[key].blocks, { core: true })
      expect(all.filter((s) => s.exKey === 'rkc_plank' || (s.kind === 'flex' && s.openHold)), key).toEqual([])
    }
  })

  it('offers past attempts on every set that is logged, in every routine', () => {
    const everySession = [
      ...FLEX_ROUTINE_KEYS.map((k) => buildSessionSteps(FLEX_ROUTINES[k].blocks, { core: true })),
      buildCoreSteps(),
    ]
    for (const session of everySession) {
      for (const s of session) {
        // What finishing writes as workout rows: typed-in sets and open holds.
        const logs = s.kind === 'core' || !!s.openHold
        expect(loggedExerciseOf(s)?.key, s.stepKey).toBe(logs ? s.exKey : undefined)
      }
      // Whatever heldSets would file has a history to open.
      const all = new Set(session.map((s) => s.stepKey))
      const secs = Object.fromEntries(session.map((s) => [s.stepKey, 30]))
      const withHistory = new Set(session.map((s) => loggedExerciseOf(s)?.key))
      for (const h of heldSets(session, all, secs)) expect(withHistory.has(h.exercise), h.exercise).toBe(true)
    }
    expect(steps.map((s) => loggedExerciseOf(s)).filter((l) => l).map((l) => `${l!.key}:${l!.unit}`))
      .toEqual(['hip_thrust:rep', 'hip_thrust:rep', 'hip_thrust:rep'])
  })

  it('is left out of the stretch-only steps', () => {
    expect(buildFlexSteps(FLEX_ROUTINES.pelvic_tilt.blocks).some((s) => s.exKey === 'hip_thrust')).toBe(false)
  })

  it('carries the weight forward from the last set it was changed on', () => {
    // Untouched: the progression's target.
    expect(carriedWeight({}, 0, 45)).toBe(45)
    expect(carriedWeight({}, 2, null)).toBeNull()
    // Cleared on the first set of a day with no plate: the rest follow.
    expect(carriedWeight({ 0: null }, 1, 45)).toBeNull()
    expect(carriedWeight({ 0: null }, 2, 45)).toBeNull()
    // Changed again later: from there on.
    expect(carriedWeight({ 0: 25, 2: 35 }, 1, 45)).toBe(25)
    expect(carriedWeight({ 0: 25, 2: 35 }, 2, 45)).toBe(35)
  })

  it('carries the reps forward from the last set that has any', () => {
    // Untouched: the progression's target.
    expect(carriedReps({}, 0, 12)).toBe(12)
    expect(carriedReps({}, 2, 12)).toBe(12)
    // Fifteen done on the first set: the sets after it ask for fifteen.
    expect(carriedReps({ 0: 15 }, 1, 12)).toBe(15)
    expect(carriedReps({ 0: 15 }, 2, 12)).toBe(15)
    // Changed again later: from there on.
    expect(carriedReps({ 0: 15, 1: 13 }, 2, 12)).toBe(13)
    // A set's own field can be emptied to type in; an earlier one left empty
    // is looked past.
    expect(carriedReps({ 0: 15, 1: 0 }, 1, 12)).toBe(0)
    expect(carriedReps({ 0: 15, 1: 0 }, 2, 12)).toBe(15)
    expect(carriedReps({ 0: 0 }, 1, 12)).toBe(12)
  })
})

describe('the head-to-toe routine', () => {
  it('runs its five exercises, every one of them a side at a time', () => {
    expect(exercises.map((e) => e.key)).toEqual([
      'rolling_feet',
      'sciatic_floss',
      'pike_block_crush',
      'pike_lift',
      'calf_stretch',
    ])
    expect(exercises.every((e) => e.perSide)).toBe(true)
  })

  it('holds the feet and the calves, and paces the rest', () => {
    expect(byKey('rolling_feet').holdSec).toBe(90)
    expect(byKey('calf_stretch').holdSec).toBe(30)
    for (const key of ['sciatic_floss', 'pike_block_crush', 'pike_lift']) {
      expect(byKey(key).holdSec).toBeUndefined()
      expect(byKey(key).tempo).not.toBe('')
    }
  })

  // A hold has nothing for the rhythm guide to animate, so the two must not both
  // be set on one exercise — see FlexExercise.holdSec.
  it('never sets a hold and a tempo on the same stretch', () => {
    for (const e of exercises) expect(e.holdSec && e.tempo).toBeFalsy()
  })

  it('alternates feet for three 30-second angles with only positioning time', () => {
    for (const startSide of ['left', 'right'] as const) {
      const steps = buildFlexSteps(HEAD_TO_TOE.blocks, startSide).filter(s => s.exKey === 'calf_stretch')
      const other = startSide === 'left' ? 'right' : 'left'
      expect(steps.map(s => [s.side, s.setLabel])).toEqual([
        [startSide, 'foot straight'], [other, 'foot straight'],
        [startSide, 'foot in'], [other, 'foot in'],
        [startSide, 'foot out'], [other, 'foot out'],
      ])
      expect(steps.every(s => s.holdSec === 30 && s.restSec === 0 && settleInSec(s) === 5)).toBe(true)
      expect(steps.filter(s => s.side === startSide).reduce((sum, s) => sum + stepWorkSec(s), 0)).toBe(90)
    }
  })

  it('gives every set-labelled stretch a label per set', () => {
    for (const e of exercises) {
      if (e.setLabels) expect(e.setLabels).toHaveLength(e.maxSets)
    }
  })

  // The rests are scaled to what the set actually costs rather than set to one
  // number: a nerve glide barely earns thirty, three press-and-release reps earn
  // forty-five, and only the pike lift still earns a full minute.
  it('rests only after both sides, and only as long as the set is worth', () => {
    expect(byKey('rolling_feet').restSec).toBe(0)
    expect(byKey('calf_stretch').restSec).toBe(0)
    expect(byKey('sciatic_floss').restSec).toBe(30)
    expect(byKey('pike_block_crush').restSec).toBe(45)
    expect(byKey('pike_lift').restSec).toBe(60)
    for (const key of ['sciatic_floss', 'pike_block_crush', 'pike_lift']) {
      expect(byKey(key).restAfterSides).toBe(true)
    }
  })

  // The measured work goes before the calves, and the calves close the routine
  // out warm — see the ordering note in flexRoutines. Pinned because the warm
  // photo gate anchors to the last pike set on the strength of it (see
  // lib/photoSteps.gateAfterStep).
  it('ends on the calves, with the pike work ahead of them', () => {
    expect(HEAD_TO_TOE.blocks.map((b) => b.label)).toEqual([
      'feet',
      'nerve floss',
      'pike',
      'calves',
    ])
  })

  it('leaves every stretch on the default five seconds to change legs', () => {
    for (const key of ['rolling_feet', 'sciatic_floss', 'calf_stretch', 'pike_block_crush', 'pike_lift']) {
      expect(byKey(key).sideSwitchSec).toBeUndefined()
    }
  })

  // Chase asked for ten on the rectus femoris stretch alone (2026-11-25), and
  // honouring the routines' own numbers gave it to five others he hadn't.
  it('ships a longer side switch on the rectus femoris stretch and nowhere else', () => {
    const longer = FLEX_ROUTINE_KEYS.flatMap((routine) =>
      FLEX_ROUTINES[routine].blocks.flatMap((b) => b.exercises)
        .filter((e) => e.sideSwitchSec != null)
        .map((e) => [e.key, e.sideSwitchSec]))
    expect(longer).toEqual([['rectus_femoris_stretch', 10]])
  })

  it('gives the floss two sets, the block crush one, and the pike lift three', () => {
    expect(byKey('sciatic_floss').maxSets).toBe(2)
    expect(byKey('pike_block_crush').maxSets).toBe(1)
    expect(byKey('pike_lift').maxSets).toBe(3)
  })
})

// The tempo strings are read by word-boundary regexes, so a rename would change
// the animation silently. These pin the shape each one is meant to produce.
describe('the head-to-toe tempos, as lib/rhythmMotion reads them', () => {
  const phasesOf = (key: string) => parseTempo(byKey(key).tempo)

  it('paces the nerve floss forward and back for three seconds each', () => {
    const phases = phasesOf('sciatic_floss')
    expect(phases.map((p) => p.seconds)).toEqual([3, 3])
    expect(phases.map((p) => p.label)).toEqual(['forward', 'back'])
  })

  // Ten seconds of hard press and five of rest, three times through: the rest half
  // is what gives the descent something to loop back from, instead of a lone press
  // phase that freezes deep and has to be faded back to the top.
  it('gives the block crush a hard press and a rest that keeps the pose', () => {
    const phases = phasesOf('pike_block_crush')
    expect(phases.map((p) => p.seconds)).toEqual([10, 5])
    expect(motionForPhases(phases)).toBe('descent')
    expect(phaseDepths(phases)).toEqual([1, 0.3])
    expect(phaseEfforts(phases)).toEqual([1, 0])
    expect(cycleCloses(phases)).toBe(true)
    expect(byKey('pike_block_crush').reps).toBe(3)
  })

  // Press, rest, pull, rest — two opposite efforts, not one trip down and back.
  // Reading it as a breath is what made the four phases blur into each other: a
  // breath's depth puts pulling up at neutral, the same place as resting.
  it('gives the pike lift a push down, a pull up, and a rest after each', () => {
    const phases = phasesOf('pike_lift')
    expect(phases.map((p) => p.seconds)).toEqual([5, 5, 5, 5])
    expect(motionForPhases(phases)).toBe('pushpull')
    expect(phaseDrives(phases)).toEqual([1, 0, -1, 0])
    expect(phaseEfforts(phases)).toEqual([1, 0, 1, 0])
  })

  it('leaves the held stretches with nothing to parse', () => {
    expect(phasesOf('rolling_feet')).toEqual([])
    expect(phasesOf('calf_stretch')).toEqual([])
  })
})
