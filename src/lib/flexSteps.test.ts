import { describe, expect, it } from 'vitest'
import {
  SEC_PER_REP,
  buildCoreSteps,
  buildFlexSteps,
  buildSessionSteps,
  flexRoundKey,
  stepWorkSec,
  switchesSides,
  withSideSwitchSec,
  withoutMistakenSideSwitches,
  withoutRkcPlank,
  withLongHipFlexorHolds,
} from './flexSteps'
import type { FlexBlock } from '../config/flexPlan'
import { STRETCH_CORE } from '../config/plan'
import { FLEX_ROUTINES } from '../config/flexRoutines'

const ex = (key: string, maxSets: number): FlexBlock['exercises'][number] => ({
  key,
  name: key,
  sets: `${maxSets}`,
  maxSets,
  reps: 8,
  tempo: '2s down · 1s up',
  restSec: 90,
})

describe('buildFlexSteps', () => {
  it('puts the switch after the leading right side and round rest after the left', () => {
    const plan: FlexBlock[] = [{ label: 'B', exercises: [
      { ...ex('floss', 2), perSide: true, restAfterSides: true, sideSwitchSec: 7 },
    ] }]
    const steps = buildFlexSteps(plan, 'right')
    expect(steps.map((s) => [s.side, s.restSec, s.sideSwitchSec])).toEqual([
      ['right', 0, 7], ['left', 90, undefined],
      ['right', 0, 7], ['left', 90, undefined],
    ])
    expect(steps.map((s) => s.stepKey).sort()).toEqual(
      buildFlexSteps(plan, 'left').map((s) => s.stepKey).sort(),
    )
  })
  it('interleaves a superset round-robin', () => {
    const plan: FlexBlock[] = [
      { label: 'Superset', superset: true, exercises: [ex('tailors', 3), ex('horse', 3)] },
      { label: 'Pancake', exercises: [ex('pancake', 2)] },
    ]
    const steps = buildFlexSteps(plan)
    expect(steps.map((s) => `${s.exKey}#${s.round}`)).toEqual([
      'tailors#0',
      'horse#0',
      'tailors#1',
      'horse#1',
      'tailors#2',
      'horse#2',
      'pancake#0',
      'pancake#1',
    ])
  })

  it('handles uneven superset set counts', () => {
    const plan: FlexBlock[] = [
      { label: 'S', superset: true, exercises: [ex('a', 3), ex('b', 1)] },
    ]
    expect(buildFlexSteps(plan).map((s) => `${s.exKey}#${s.round}`)).toEqual([
      'a#0',
      'b#0',
      'a#1',
      'a#2',
    ])
  })

  it('runs a non-superset block sequentially', () => {
    const plan: FlexBlock[] = [{ label: 'B', exercises: [ex('a', 2), ex('b', 2)] }]
    expect(buildFlexSteps(plan).map((s) => `${s.exKey}#${s.round}`)).toEqual([
      'a#0',
      'a#1',
      'b#0',
      'b#1',
    ])
  })
})

describe('buildCoreSteps', () => {
  it('produces one core step per configured core set', () => {
    const steps = buildCoreSteps()
    expect(steps).toHaveLength(STRETCH_CORE.sets)
    expect(steps.every((s) => s.kind === 'core' && s.exKey === STRETCH_CORE.key)).toBe(true)
    expect(steps.map((s) => s.round)).toEqual([0, 1, 2, 3])
  })

  it("carries the core movement's own rep range and rest", () => {
    const [first] = buildCoreSteps()
    expect(first.repMin).toBe(STRETCH_CORE.repMin)
    expect(first.repMax).toBe(STRETCH_CORE.repMax)
    expect(first.restSec).toBe(STRETCH_CORE.restSec)
  })
})

describe('buildSessionSteps', () => {
  it('appends the core block after the mobility flow', () => {
    const plan: FlexBlock[] = [{ label: 'B', exercises: [ex('a', 2)] }]
    const steps = buildSessionSteps(plan)
    expect(steps).toHaveLength(2 + STRETCH_CORE.sets)
    expect(steps.slice(0, 2).every((s) => s.kind === 'flex')).toBe(true)
    expect(steps.slice(2).every((s) => s.kind === 'core')).toBe(true)
  })
})

describe('buildFlexSteps — per-side stretches', () => {
  const perSide = (over: Partial<FlexBlock['exercises'][number]> = {}) => ({
    ...ex('floss', 3),
    perSide: true,
    ...over,
  })

  it('expands each round into a left step then a right one', () => {
    const steps = buildFlexSteps([{ label: 'B', exercises: [perSide()] }])
    expect(steps.map((s) => `${s.round}:${s.side}`)).toEqual([
      '0:left',
      '0:right',
      '1:left',
      '1:right',
      '2:left',
      '2:right',
    ])
  })

  // Every round leads with the same leg: the second side is done in the shape the
  // first one just set, and swapping the lead makes the two legs' logs harder to
  // read against each other.
  it('leads with the left leg every round rather than trading', () => {
    const steps = buildFlexSteps([{ label: 'B', exercises: [perSide()] }])
    expect(steps.filter((s) => s.round === 2)[0].side).toBe('left')
  })

  it('gives the two sides of a round separate step keys', () => {
    const steps = buildFlexSteps([{ label: 'B', exercises: [perSide()] }])
    expect(new Set(steps.map((s) => s.stepKey)).size).toBe(steps.length)
    expect(steps[0].stepKey).toBe('0:floss:0:left')
    expect(steps[1].stepKey).toBe('0:floss:0:right')
  })

  it('groups both sides for one animation, but not the next round', () => {
    const steps = buildFlexSteps([{ label: 'B', exercises: [perSide()] }])
    expect(flexRoundKey(steps[0])).toBe(flexRoundKey(steps[1]))
    expect(flexRoundKey(steps[2])).not.toBe(flexRoundKey(steps[0]))
  })

  it('leaves a two-sided stretch as one step per round, with no side', () => {
    const steps = buildFlexSteps([{ label: 'B', exercises: [ex('pancake', 2)] }])
    expect(steps.map((s) => s.side)).toEqual([undefined, undefined])
    expect(steps[0].stepKey).toBe('0:pancake:0')
  })

  describe('where the rest lands', () => {
    it('puts it on the second side when the round rests after both', () => {
      const steps = buildFlexSteps([
        { label: 'B', exercises: [perSide({ restSec: 60, restAfterSides: true })] },
      ])
      expect(steps.map((s) => s.restSec)).toEqual([0, 60, 0, 60, 0, 60])
    })

    it('puts it on each side when the stretch rests after every one', () => {
      const steps = buildFlexSteps([{ label: 'B', exercises: [perSide({ restSec: 60 })] }])
      expect(steps.map((s) => s.restSec)).toEqual([60, 60, 60, 60, 60, 60])
    })
  })

  describe('the side switch', () => {
    it('sits on the side a switch follows, when no real rest already does', () => {
      const steps = buildFlexSteps([
        { label: 'B', exercises: [perSide({ restSec: 60, restAfterSides: true })] },
      ])
      expect(steps.map((s) => s.sideSwitchSec)).toEqual([5, undefined, 5, undefined, 5, undefined])
    })

    it('takes the stretch’s own switch time over the default', () => {
      const steps = buildFlexSteps([
        { label: 'B', exercises: [perSide({ restSec: 0, sideSwitchSec: 12 })] },
      ])
      expect(steps[0].sideSwitchSec).toBe(12)
    })

    // The feet and calf holds prescribe no rest at all, so the switch is the only
    // thing between the two sides.
    it('is there for a stretch that never rests', () => {
      const steps = buildFlexSteps([{ label: 'B', exercises: [perSide({ restSec: 0 })] }])
      expect(steps.map((s) => s.sideSwitchSec)).toEqual([5, undefined, 5, undefined, 5, undefined])
    })

    it('can be set per exercise, in whole seconds, and never to nothing', () => {
      const plan = [{ label: 'B', exercises: [perSide({ restSec: 0 }), { ...perSide({ restSec: 0 }), key: 'other' }] }]
      const [mine, other] = withSideSwitchSec(plan, perSide({}).key, 9.6)[0].exercises
      expect(mine.sideSwitchSec).toBe(10)
      expect(other.sideSwitchSec).toBeUndefined()
      expect(withSideSwitchSec(plan, mine.key, 0)[0].exercises[0].sideSwitchSec).toBe(1)
      expect(withSideSwitchSec(plan, mine.key, 999)[0].exercises[0].sideSwitchSec).toBe(120)
      expect(buildFlexSteps(withSideSwitchSec(plan, mine.key, 20))[0].sideSwitchSec).toBe(20)
    })

    // The session counts what the routine says, not a flat five: the rectus
    // femoris stretch asks for ten, the lunge stretch beside it for nothing.
    it('gives the rectus femoris stretch ten seconds to change sides, and the lunge stretch five', () => {
      const steps = buildFlexSteps(FLEX_ROUTINES.pelvic_tilt.blocks)
      for (const [key, sec] of [['lunge_stretch', 5], ['rectus_femoris_stretch', 10]] as const) {
        const first = steps.find((s) => s.exKey === key)!
        expect(first.sideSwitchSec).toBe(sec)
        expect(switchesSides(FLEX_ROUTINES.pelvic_tilt.blocks.flatMap((b) => b.exercises).find((e) => e.key === key)!)).toBe(true)
      }
    })

    // A routine kept on a device is a copy, so the tens that shipped by mistake
    // have to be taken out of the copy too.
    it('takes the mistaken ten seconds out of a saved routine, and leaves any other number', () => {
      const saved = [{ label: 'B', exercises: [
        perSide({ key: 'sciatic_floss', sideSwitchSec: 10 }),
        perSide({ key: 'lunge_stretch', sideSwitchSec: 20 }),
        perSide({ key: 'rectus_femoris_stretch', sideSwitchSec: 10 }),
      ] }]
      const [floss, lunge, rectus] = withoutMistakenSideSwitches(saved)[0].exercises
      expect(floss.sideSwitchSec).toBeUndefined()
      expect(lunge.sideSwitchSec).toBe(20)
      expect(rectus.sideSwitchSec).toBe(10)
    })

    // A real rest between the sides is time enough to switch legs in.
    it('is absent when a rest already sits between the sides', () => {
      const steps = buildFlexSteps([{ label: 'B', exercises: [perSide({ restSec: 60 })] }])
      expect(steps.every((s) => s.sideSwitchSec === undefined)).toBe(true)
    })
  })

  describe('withoutRkcPlank', () => {
    const plank = { ...ex('rkc_plank', 2), holdSec: 30, openHold: true }

    it('takes the plank out of a saved routine, and its block when that is all it held', () => {
      const saved = [
        { label: 'glutes', exercises: [ex('hip_thrust', 3)] },
        { label: 'abs', exercises: [plank] },
        { label: 'hip flexors', exercises: [ex('lunge_stretch', 2)] },
      ]
      expect(withoutRkcPlank(saved)).toEqual([saved[0], saved[2]])
    })

    it('keeps a block that holds something else beside it', () => {
      const saved = [{ label: 'abs', exercises: [plank, ex('dead_bug', 2)] }]
      expect(withoutRkcPlank(saved)).toEqual([{ label: 'abs', exercises: [ex('dead_bug', 2)] }])
    })

    it('hands back the same routine when there is no plank in it', () => {
      expect(withoutRkcPlank(FLEX_ROUTINES.pelvic_tilt.blocks)).toBe(FLEX_ROUTINES.pelvic_tilt.blocks)
    })
  })

  describe('withLongHipFlexorHolds', () => {
    const hold = (key: string, sets: number, holdSec: number) => ({ ...perSide({ key }), sets: String(sets), maxSets: sets, holdSec })

    it('moves the stretches a saved routine still holds as shipped to one ninety seconds a side', () => {
      const saved = [
        { label: 'glutes', exercises: [ex('hip_thrust', 3)] },
        { label: 'hip flexors', exercises: [hold('lunge_stretch', 2, 30), { ...hold('rectus_femoris_stretch', 1, 60), sideSwitchSec: 15 }] },
      ]
      const out = withLongHipFlexorHolds(saved)
      expect(out[0]).toEqual(saved[0])
      expect(out[1].exercises.map((e) => [e.sets, e.maxSets, e.holdSec, e.sideSwitchSec])).toEqual([
        ['1', 1, 90, undefined],
        ['1', 1, 90, 15],
      ])
      expect(withLongHipFlexorHolds([{ label: 'B', exercises: [hold('rectus_femoris_stretch', 2, 30)] }])[0].exercises[0])
        .toMatchObject({ maxSets: 1, holdSec: 90 })
    })

    it('leaves sets or seconds someone chose for themselves', () => {
      const saved = [{ label: 'B', exercises: [hold('lunge_stretch', 3, 30), hold('rectus_femoris_stretch', 1, 45), hold('couch_stretch', 2, 30)] }]
      expect(withLongHipFlexorHolds(saved)).toBe(saved)
    })

    it('matches what the routine ships, and has nothing to do to it', () => {
      const shipped = FLEX_ROUTINES.pelvic_tilt.blocks
      expect(withLongHipFlexorHolds(shipped)).toBe(shipped)
      const holds = buildFlexSteps(shipped).filter((s) => s.exKey === 'lunge_stretch' || s.exKey === 'rectus_femoris_stretch')
      expect(holds.map((s) => [s.exKey, s.side, s.holdSec])).toEqual([
        ['lunge_stretch', 'left', 90],
        ['lunge_stretch', 'right', 90],
        ['rectus_femoris_stretch', 'left', 90],
        ['rectus_femoris_stretch', 'right', 90],
      ])
    })
  })

  it('interleaves a per-side superset round-robin, both sides together', () => {
    const steps = buildFlexSteps([
      {
        label: 'S',
        superset: true,
        exercises: [perSide({ key: 'a', maxSets: 2 }), perSide({ key: 'b', maxSets: 2 })],
      },
    ])
    expect(steps.map((s) => `${s.exKey}#${s.round}:${s.side}`)).toEqual([
      'a#0:left',
      'a#0:right',
      'b#0:left',
      'b#0:right',
      'a#1:left',
      'a#1:right',
      'b#1:left',
      'b#1:right',
    ])
  })
})

describe('buildFlexSteps — holds and set labels', () => {
  it('carries the hold onto every step of a held stretch', () => {
    const steps = buildFlexSteps([
      { label: 'B', exercises: [{ ...ex('calf', 2), tempo: '', holdSec: 90, perSide: true }] },
    ])
    expect(steps.every((s) => s.holdSec === 90)).toBe(true)
  })

  it('leaves holdSec off a rep-paced stretch entirely', () => {
    const steps = buildFlexSteps([{ label: 'B', exercises: [ex('pancake', 1)] }])
    expect('holdSec' in steps[0]).toBe(false)
  })

  it('labels each round from setLabels, and both its sides alike', () => {
    const steps = buildFlexSteps([
      {
        label: 'B',
        exercises: [
          { ...ex('calf', 3), perSide: true, setLabels: ['straight on', 'feet out', 'feet in'] },
        ],
      },
    ])
    expect(steps.map((s) => s.setLabel)).toEqual([
      'straight on',
      'straight on',
      'feet out',
      'feet out',
      'feet in',
      'feet in',
    ])
  })

  it('leaves the label off rounds the list does not reach', () => {
    const steps = buildFlexSteps([
      { label: 'B', exercises: [{ ...ex('calf', 3), setLabels: ['only one'] }] },
    ])
    expect(steps.map((s) => s.setLabel)).toEqual(['only one', undefined, undefined])
  })
})

describe('stepWorkSec', () => {
  const workOf = (over: Partial<FlexBlock['exercises'][number]>) =>
    stepWorkSec(buildFlexSteps([{ label: 'B', exercises: [{ ...ex('x', 1), ...over }] }])[0])

  it('skips only the last rep rest for pike lifts', () => {
    expect(workOf({
      key: 'pike_lift', tempo: '5s press down; 5s rest; 5s pull up; 5s rest', reps: 5,
    })).toBe(95)
  })

  it('skips the last rep rest for the pike block crush too', () => {
    expect(workOf({ key: 'pike_block_crush', tempo: '10s press down · 5s rest', reps: 3 })).toBe(40)
  })

  it('counts a hold as its seconds, not its reps', () => {
    expect(workOf({ tempo: '', holdSec: 90 })).toBe(90)
  })

  it('prices a rep at the pace its tempo states', () => {
    // 2s down + 1s up = 3s a rep, so eight reps is 24 seconds, not 40.
    expect(workOf({ tempo: '2s down · 1s up', reps: 8 })).toBe(24)
  })

  // The pike lift: five reps of twenty seconds is a hundred, and the flat
  // five-a-rep assumption would have called it twenty-five.
  it('prices a long tempo at its real length', () => {
    expect(workOf({ tempo: '5s contract down · 5s rest · 5s lift · 5s rest', reps: 5 })).toBe(100)
  })

  it('falls back to the flat assumption when the tempo says nothing usable', () => {
    expect(workOf({ tempo: '', reps: 8 })).toBe(8 * SEC_PER_REP)
    expect(workOf({ tempo: 'nice and slow', reps: 8 })).toBe(8 * SEC_PER_REP)
  })

  it('takes the hold over the tempo when a stretch somehow has both', () => {
    expect(workOf({ tempo: '2s down · 1s up', holdSec: 90 })).toBe(90)
  })
})

describe('buildSessionSteps — the core block', () => {
  const plan: FlexBlock[] = [{ label: 'B', exercises: [ex('pancake', 2)] }]

  it('appends core by default', () => {
    const steps = buildSessionSteps(plan)
    expect(steps.filter((s) => s.kind === 'core')).toHaveLength(STRETCH_CORE.sets)
  })

  // The second stretch of a day: the first one already did the sit-ups.
  it('leaves it off when asked, closing the session on a stretch', () => {
    const steps = buildSessionSteps(plan, { core: false })
    expect(steps.every((s) => s.kind === 'flex')).toBe(true)
    expect(steps).toHaveLength(2)
    expect(steps[steps.length - 1].kind).toBe('flex')
  })

  it('appends it when the flag says so outright', () => {
    expect(buildSessionSteps(plan, { core: true })).toEqual(buildSessionSteps(plan))
  })
})
