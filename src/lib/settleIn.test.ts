import { describe, expect, it } from 'vitest'
import { FLEX_ROUTINES } from '../config/flexRoutines'
import { buildSessionSteps } from './flexSteps'
import { CORE_ENTRY_GET_READY_SEC, POST_PHOTO_GET_READY_SEC, holdsOnReady, settleInSec, settleInTapStartsCount, settleInWaitsForTap } from './settleIn'

describe('settleInSec', () => {
  it('gives tailor’s pose fifteen seconds and other stretches five, including repeat sets and side changes', () => {
    for (const routine of Object.values(FLEX_ROUTINES)) {
      const steps = buildSessionSteps(routine.blocks)
      steps.forEach((step, index) => {
        if (step.kind !== 'flex') return
        const expected = step.exKey === 'tailors_pose' ? 15 : 5
        expect(settleInSec(step, steps[index - 1])).toBe(expected)
        expect(settleInSec(step)).toBe(expected)
      })
    }
  })

  it('gives core entry and post-photo positioning five seconds', () => {
    expect(CORE_ENTRY_GET_READY_SEC).toBe(5)
    expect(POST_PHOTO_GET_READY_SEC).toBe(5)
    const core = buildSessionSteps(FLEX_ROUTINES.head_to_toe.blocks)
      .filter((step) => step.kind === 'core')
    expect(core.length).toBeGreaterThan(1)
    expect(settleInSec(core[0])).toBe(5)
    expect(settleInSec(core[1], core[0])).toBe(0)
  })
})

describe('settleInWaitsForTap', () => {
  const steps = buildSessionSteps(FLEX_ROUTINES.head_to_toe.blocks)

  it('waits on the way from rolling feet into the sciatic floss, and nowhere else', () => {
    const waiting = steps.filter((step, index) => settleInWaitsForTap(step, steps[index - 1]))
    expect(waiting).toHaveLength(1)
    expect(waiting[0]).toMatchObject({ exKey: 'sciatic_floss', round: 0 })
    const index = steps.indexOf(waiting[0])
    expect(steps[index - 1].exKey).toBe('rolling_feet')
  })

  it('never waits in the side split', () => {
    const side = buildSessionSteps(FLEX_ROUTINES.side_split.blocks)
    side.forEach((step, index) => expect(settleInWaitsForTap(step, side[index - 1])).toBe(false))
  })

  it('waits at every new exercise of the pelvic tilt routine, the typed-in one included, and at none of its side switches or later sets', () => {
    // Built the way the session builds it: with no sit-up block on the end.
    const tilt = buildSessionSteps(FLEX_ROUTINES.pelvic_tilt.blocks, { core: false })
    const waiting = tilt.filter((step, index) => settleInWaitsForTap(step, tilt[index - 1], 'pelvic_tilt'))
    expect(waiting.map((step) => step.exKey)).toEqual([
      // Asked of the head of the routine only when a skip put it there.
      'lying_pelvic_tilt',
      'standing_pelvic_tilt',
      'hip_thrust',
      'lunge_stretch',
      'rectus_femoris_stretch',
    ])
    // The first exercise opens on the routine's preview, which is its own tap.
    expect(holdsOnReady(tilt[0], undefined, 'pelvic_tilt', { tappedIn: true, handsFreeNewExercise: false })).toBe(false)
    // The thrust asks once, on the way in. Its later sets come off a rest.
    expect(tilt.filter((step) => step.exKey === 'hip_thrust').length).toBeGreaterThan(1)
    // The tap off "ready?" starts the count for everything that runs on a clock,
    // and puts the card up for the one set that is typed in.
    expect(waiting.filter((step) => !settleInTapStartsCount(step)).map((step) => step.exKey)).toEqual(['hip_thrust'])
  })

  it('leaves the other routines their counts when told which routine it is', () => {
    const waiting = steps.filter((step, index) => settleInWaitsForTap(step, steps[index - 1], 'head_to_toe'))
    expect(waiting.map((step) => step.exKey)).toEqual(['sciatic_floss'])
    expect(settleInTapStartsCount(waiting[0])).toBe(true)
  })
})

describe('an exercise skipped off the front of the routine', () => {
  const all = buildSessionSteps(FLEX_ROUTINES.head_to_toe.blocks)

  it('leaves the floss asking "ready?" when rolling feet is skipped and it becomes the first stretch', () => {
    expect(all[0].exKey).toBe('rolling_feet')
    const left = all.filter((step) => step.exKey !== 'rolling_feet')
    expect(left[0].exKey).toBe('sciatic_floss')
    // The skip is not the tap that says the strap is in hand.
    expect(holdsOnReady(left[0], undefined, 'head_to_toe', { tappedIn: false, handsFreeNewExercise: false })).toBe(true)
    expect(settleInTapStartsCount(left[0])).toBe(true)
    // Its other leg and later sets still count in.
    left
      .filter((step) => step.exKey === 'sciatic_floss')
      .slice(1)
      .forEach((step) => {
        const prev = left[left.indexOf(step) - 1]
        expect(holdsOnReady(step, prev, 'head_to_toe', { tappedIn: false, handsFreeNewExercise: false })).toBe(false)
      })
  })

  it('asks at whichever pelvic tilt exercise is left at the front', () => {
    const tilt = buildSessionSteps(FLEX_ROUTINES.pelvic_tilt.blocks, { core: false })
    const left = tilt.filter((step) => step.exKey !== tilt[0].exKey)
    expect(holdsOnReady(left[0], undefined, 'pelvic_tilt', { tappedIn: false, handsFreeNewExercise: false })).toBe(true)
  })

  it('still counts in a routine that never waits', () => {
    const side = buildSessionSteps(FLEX_ROUTINES.side_split.blocks)
    const left = side.filter((step) => step.exKey !== side[0].exKey)
    expect(holdsOnReady(left[0], undefined, 'side_split', { tappedIn: false, handsFreeNewExercise: false })).toBe(false)
  })
})

describe('holdsOnReady', () => {
  const tilt = buildSessionSteps(FLEX_ROUTINES.pelvic_tilt.blocks, { core: false })
  const crossings = tilt
    .map((step, index) => ({ step, prev: tilt[index - 1] }))
    .filter(({ step, prev }) => prev != null && prev.exKey !== step.exKey)

  it('never asks after a tap that got you there: a rest tapped away, the preview, a checklist row', () => {
    for (const routine of Object.values(FLEX_ROUTINES)) {
      const steps = buildSessionSteps(routine.blocks)
      steps.forEach((step, index) => {
        for (const handsFreeNewExercise of [false, true]) {
          expect(holdsOnReady(step, steps[index - 1], routine.key, { tappedIn: true, handsFreeNewExercise })).toBe(false)
        }
      })
    }
    // The lunge stretch comes off the thrust's rest, which waits for a tap.
    for (const key of ['lunge_stretch']) {
      const at = crossings.find(({ step }) => step.exKey === key)!
      expect(at.prev!.restSec).toBeGreaterThan(5)
      expect(holdsOnReady(at.step, at.prev, 'pelvic_tilt', { tappedIn: true, handsFreeNewExercise: false })).toBe(false)
    }
  })

  it('still asks where nothing was tapped: a set that ended on its own clock, a rest hands-free rolled out', () => {
    for (const { step, prev } of crossings) {
      expect(holdsOnReady(step, prev, 'pelvic_tilt', { tappedIn: false, handsFreeNewExercise: false })).toBe(true)
    }
    const side = buildSessionSteps(FLEX_ROUTINES.side_split.blocks)
    expect(holdsOnReady(side[1], side[0], 'side_split', { tappedIn: false, handsFreeNewExercise: false })).toBe(false)
    expect(holdsOnReady(side[1], side[0], 'side_split', { tappedIn: false, handsFreeNewExercise: true })).toBe(true)
  })
})
