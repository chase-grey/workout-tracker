import { describe, it, expect } from 'vitest'
import {
  ALL_EXERCISES,
  CABLE_STACK,
  LOAD_SCALE_SINCE,
  COPENHAGEN_HOLD_SEC,
  DAY_TYPES,
  DEFAULT_PLAN,
  DUMBBELL_MAX_LBS,
  INCLINE_DUMBBELL_CURL,
  PREACHER_CURL_KEY,
  MAT_SITUP_KEY,
  STRETCH_CORE,
  TODAY_DAY_ORDER,
  PLAN_REVISION,
  absExerciseKeys,
  dayOrder,
  exerciseName,
  sideOrderedExercises,
  unslugKey,
  variantExercises,
  defaultWeightCap,
  withCircuitRest,
  withCircuitRoundRest,
  withDayOrder,
  shortExercises,
  withPlanDefaults,
  withRemovedFrom,
  type DayPlan,
  type Plan,
  type PlannedExercise,
} from './plan'
import { buildSetOrder } from '../lib/circuit'
import { nextTarget } from '../lib/progression'
import { restBeforeNextSet } from '../lib/rest'
import type { WorkoutRow } from '../types'

describe('TODAY_DAY_ORDER', () => {
  it('offers every day exactly once', () => {
    expect([...TODAY_DAY_ORDER].sort()).toEqual([...DAY_TYPES].sort())
  })

  it('puts full body ahead of pull + legs', () => {
    expect(TODAY_DAY_ORDER.indexOf('fullbody')).toBeLessThan(TODAY_DAY_ORDER.indexOf('pull'))
  })
})

describe('dayOrder', () => {
  it('falls back to the shipped order for a plan nobody has reordered', () => {
    expect(dayOrder(DEFAULT_PLAN)).toEqual(TODAY_DAY_ORDER)
  })

  it('follows the order the user saved', () => {
    const reordered = withDayOrder(DEFAULT_PLAN, ['pull', 'fullbody', 'push'])
    expect(dayOrder(reordered)).toEqual(['pull', 'fullbody', 'push'])
  })

  it('survives the round trip through storage', () => {
    const reordered = withDayOrder(DEFAULT_PLAN, ['pull', 'push', 'fullbody'])
    const loaded = withPlanDefaults(JSON.parse(JSON.stringify(reordered)) as Plan, PLAN_REVISION)
    expect(dayOrder(loaded)).toEqual(['pull', 'push', 'fullbody'])
  })

  it('keeps a saved arrangement through a shipped restructure', () => {
    // A revision bump re-adopts the shipped exercises; where the user put the days
    // is their arrangement, not part of that programming change.
    const reordered = withDayOrder(DEFAULT_PLAN, ['fullbody', 'pull', 'push'])
    const loaded = withPlanDefaults(JSON.parse(JSON.stringify(reordered)) as Plan, 0)
    expect(dayOrder(loaded)).toEqual(['fullbody', 'pull', 'push'])
  })

  it('offers every day exactly once even with duplicate or missing numbers', () => {
    const messy = {
      ...DEFAULT_PLAN,
      push: { ...DEFAULT_PLAN.push, order: 5 },
      pull: { ...DEFAULT_PLAN.pull, order: 5 },
    }
    const order = dayOrder(messy)
    expect([...order].sort()).toEqual([...DAY_TYPES].sort())
    // fullbody has no number, so it sorts by where it ships — ahead of both here.
    expect(order[0]).toBe('fullbody')
    // The tie between push and pull breaks the shipped way round.
    expect(order.indexOf('push')).toBeLessThan(order.indexOf('pull'))
  })

  it('numbers every day, so no leftover position outranks the new one', () => {
    const reordered = withDayOrder(DEFAULT_PLAN, ['pull'])
    expect(DAY_TYPES.every((t) => typeof reordered[t].order === 'number')).toBe(true)
    expect(dayOrder(reordered)[0]).toBe('pull')
  })
})

describe('withPlanDefaults', () => {
  it('migrates pull day to the ab block first, with no other ab exercises', () => {
    // A day stored at revision 16: the sit-up alone opening it at three sets, the
    // crunch retired from the day, and a pulldown the user had hung on to.
    const stored = {
      ...DEFAULT_PLAN,
      pull: {
        ...DEFAULT_PLAN.pull,
        exercises: DEFAULT_PLAN.pull.exercises
          .filter((e) => e.key !== 'cable_crunch')
          .map((e) => (e.key === 'weighted_situp' ? { ...e, sets: 3 } : e))
          .concat([
            { key: 'cable_pulldown', name: 'cable pull down', sets: 3, repMin: 10, repMax: 15, restSec: 90, group: 'back' },
          ])
          .map((e) => e.key === 'leg_press' ? { ...e, sets: 5 } : e),
      },
    }
    const merged = withPlanDefaults(stored, 16)
    const keys = merged.pull.exercises.map((e) => e.key)
    expect(keys.slice(0, 2)).toEqual(['cable_crunch', 'weighted_situp'])
    expect(keys).not.toContain('cable_pulldown')
    expect(merged.pull.exercises.filter((e) => /^(abs|core)$/i.test(e.group)).map((e) => e.sets))
      .toEqual([4, 4])
    expect(withPlanDefaults(merged, PLAN_REVISION)).toEqual(merged)
  })

  it('carries the short counts from the defaults onto a stored day', () => {
    // Stored before short forms existed, and with the user's own set counts.
    const stored = {
      ...DEFAULT_PLAN,
      push: {
        ...DEFAULT_PLAN.push,
        exercises: DEFAULT_PLAN.push.exercises.map((e) => {
          const { shortSets: _drop, ...rest } = e
          return e.key === 'flat_bench' ? { ...rest, sets: 1 } : rest
        }),
      },
    }
    const merged = withPlanDefaults(stored, PLAN_REVISION)
    const bench = merged.push.exercises.find((e) => e.key === 'flat_bench')!
    expect(bench.sets).toBe(1)
    expect(bench.shortSets).toBe(2)
    expect(merged.push.exercises.find((e) => e.key === 'tricep_pushdown')?.shortSets).toBe(2)
    // The ab block has no short count: four sets whichever length the day runs.
    expect(merged.push.exercises.find((e) => e.key === 'cable_crunch')?.shortSets).toBeUndefined()
    // The short form reads the stored count as the ceiling, not the shipped one.
    expect(shortExercises(merged.push.exercises, 'short').find((e) => e.key === 'flat_bench')?.sets).toBe(1)
  })

  it('keeps only the current day types and fills any missing one from the defaults', () => {
    const stored = { push: DEFAULT_PLAN.push } as Partial<Plan>
    const merged = withPlanDefaults(stored)
    expect(Object.keys(merged).sort()).toEqual([...DAY_TYPES].sort())
    expect(merged.pull.exercises.length).toBeGreaterThan(0)
  })

  it('drops a stored day type that no longer exists (the removed Core/abs day)', () => {
    // A plan saved back when the standalone Core day still shipped.
    const stored = {
      ...DEFAULT_PLAN,
      abs: { type: 'abs', label: 'Abs / Core', required: false, exercises: [] },
    } as unknown as Partial<Plan>
    const merged = withPlanDefaults(stored)
    expect('abs' in merged).toBe(false)
    expect(Object.keys(merged).sort()).toEqual([...DAY_TYPES].sort())
  })

  it('merges newly shipped exercises into a stored day near their neighbour', () => {
    // A stored push day from before Lateral Raise shipped, with a user edit.
    const defaultKeys = DEFAULT_PLAN.push.exercises.map((e) => e.key)
    // Derived rather than hard-coded, so reordering the day doesn't fail this test
    // for a reason that has nothing to do with the merge.
    const predecessor = defaultKeys[defaultKeys.indexOf('lateral_raise_l') - 1]
    const storedPush = {
      ...DEFAULT_PLAN.push,
      exercises: DEFAULT_PLAN.push.exercises
        .filter((e) => e.key !== 'lateral_raise_l')
        .map((e) => (e.key === 'flat_bench' ? { ...e, sets: 5 } : e)),
    }
    const merged = withPlanDefaults({ ...DEFAULT_PLAN, push: storedPush }, PLAN_REVISION)
    const keys = merged.push.exercises.map((e) => e.key)
    expect(keys).toContain('lateral_raise_l')
    // Inserted right after the default exercise it follows in the shipped day.
    expect(keys.indexOf('lateral_raise_l')).toBe(keys.indexOf(predecessor) + 1)
  })

  it('drops a retired default exercise from a stored day', () => {
    // The optional lat-pulldown finisher, retired now that pull + legs exists.
    const storedPush = {
      ...DEFAULT_PLAN.push,
      exercises: [
        ...DEFAULT_PLAN.push.exercises,
        { key: 'pullups_or_pulldown', name: 'weighted pull-ups or lat pulldown', sets: 3, repMin: 6, repMax: 10, restSec: 90, bodyweight: true, optional: true, group: 'pull finisher (optional)' },
      ],
    }
    const merged = withPlanDefaults({ ...DEFAULT_PLAN, push: storedPush }, PLAN_REVISION)
    expect(merged.push.exercises.map((e) => e.key)).not.toContain('pullups_or_pulldown')
  })

  it('re-adopts a renamed default exercise a stored day still calls by its old name', () => {
    const storedPull = {
      ...DEFAULT_PLAN.pull,
      exercises: DEFAULT_PLAN.pull.exercises.map((e) =>
        e.key === 'weighted_situp' ? { ...e, name: 'weighted sit-up' } : e,
      ),
    }
    const merged = withPlanDefaults({ ...DEFAULT_PLAN, pull: storedPull }, PLAN_REVISION)
    expect(merged.pull.exercises.find((e) => e.key === 'weighted_situp')?.name).toBe(
      'incline weighted sit-up',
    )
  })

  it('retires a movement from one day without touching the days that keep it', () => {
    // The neck extension left pull + legs and nothing else; the hanging raise and
    // the dumbbell press have now left every day, and a stored full body that
    // still has them lets them go. So does one stored during the day revision 22
    // had the preacher curl machine there under a key of its own.
    const storedFull = {
      ...DEFAULT_PLAN.fullbody,
      exercises: [
        { key: 'hanging_leg_raise', name: 'hanging knee raise', sets: 3, repMin: 10, repMax: 20, restSec: 60, bodyweight: true, repsOnly: true, group: 'core' },
        ...DEFAULT_PLAN.fullbody.exercises,
        { key: 'db_overhead_press', name: 'dumbbell overhead press', sets: 3, repMin: 8, repMax: 12, restSec: 120, increment: 10, group: 'shoulders' },
        { key: 'prayer_curls', name: 'preacher curl machine', sets: 3, repMin: 8, repMax: 12, restSec: 60, increment: 5, group: 'arms circuit' },
      ],
    }
    const merged = withPlanDefaults({ ...DEFAULT_PLAN, fullbody: storedFull }, PLAN_REVISION)
    expect(merged.push.exercises.map((e) => e.key)).not.toContain('hanging_leg_raise')
    expect(merged.fullbody.exercises.map((e) => e.key)).not.toContain('hanging_leg_raise')
    expect(merged.push.exercises.map((e) => e.key)).not.toContain('db_overhead_press')
    expect(merged.fullbody.exercises.map((e) => e.key)).not.toContain('db_overhead_press')
    expect(merged.fullbody.exercises.map((e) => e.key)).not.toContain('prayer_curls')
    // The hammer curl has the arm pair back, and is still on pull + legs.
    expect(merged.fullbody.exercises.map((e) => e.key)).toContain('hammer_curl')
    expect(merged.pull.exercises.map((e) => e.key)).toContain('hammer_curl')
  })

  it('hands a plan saved at revision 22 the machine on pull + legs and the hammer curl back on full body', () => {
    // Revision 22 as a device stored it: the pull day's curl still named for the
    // dumbbells and capped at the rack, the machine on full body under its
    // guessed key.
    const pull22 = DEFAULT_PLAN.pull.exercises.map((e) =>
      e.key === 'incline_db_curl'
        ? { ...e, name: 'incline dumbbell curl', dumbbellPair: true, weightCapLbs: 100 }
        : e.key === 'hammer_curl' ? { ...e, shortSets: 2 } : e,
    )
    const full22 = DEFAULT_PLAN.fullbody.exercises.map((e) =>
      e.key === 'hammer_curl' ? { ...e, key: 'prayer_curls', name: 'preacher curl machine', increment: 5, dumbbellPair: undefined, weightCapLbs: undefined } : e,
    )
    const stored = {
      ...DEFAULT_PLAN,
      pull: { ...DEFAULT_PLAN.pull, exercises: pull22 },
      fullbody: { ...DEFAULT_PLAN.fullbody, exercises: full22 },
    }
    for (const revision of [22, PLAN_REVISION]) {
      const merged = withPlanDefaults(stored, revision)
      const machine = merged.pull.exercises.find((e) => e.key === 'incline_db_curl')
      expect(machine).toMatchObject({ name: 'preacher curl machine', increment: 10 })
      expect(machine?.dumbbellPair).toBeUndefined()
      expect(machine?.weightCapLbs).toBeUndefined()
      expect(merged.fullbody.exercises.map((e) => e.key)).not.toContain('prayer_curls')
      expect(merged.fullbody.exercises.filter((e) => e.circuit === 'arms').map((e) => e.key)).toEqual(['hammer_curl', 'overhead_tricep_ext'])
    }
    expect(withPlanDefaults(stored, 22).pull.exercises.find((e) => e.key === 'hammer_curl')?.shortSets).toBe(0)
  })

  it('hands a full body saved at revision 21 the new day whole, keeping only what was added by hand', () => {
    // The day as revision 21 shipped it, in its old order, plus a movement of the
    // user's own.
    const old = [
      { key: 'cable_crunch', name: 'cable crunch', sets: 4, repMin: 12, repMax: 15, restSec: 60, increment: 1, group: 'abs' },
      { key: 'weighted_situp', name: 'incline weighted sit-up', sets: 4, repMin: 10, repMax: 15, restSec: 60, increment: 5, group: 'abs' },
      { key: 'leg_press', name: 'leg press', sets: 4, repMin: 6, repMax: 10, restSec: 120, increment: 10, group: 'legs' },
      { key: 'flat_bench', name: 'flat bench press', sets: 3, repMin: 6, repMax: 10, restSec: 120, increment: 10, group: 'chest' },
      { key: 'weighted_pullups', name: 'weighted pull-ups', sets: 4, repMin: 6, repMax: 10, restSec: 120, bodyweight: true, group: 'back' },
      { key: 'db_overhead_press', name: 'dumbbell overhead press', sets: 3, repMin: 8, repMax: 12, restSec: 120, increment: 10, group: 'shoulders' },
      { key: 'hammer_curl', name: 'hammer curl', sets: 3, repMin: 10, repMax: 15, restSec: 60, increment: 10, group: 'arms circuit' },
      { key: 'overhead_tricep_ext', name: 'overhead tricep extension', sets: 3, repMin: 10, repMax: 15, restSec: 60, increment: 1, group: 'arms circuit' },
      { key: 'neck_flexion', name: 'neck flexion', sets: 3, repMin: 12, repMax: 20, restSec: 45, increment: 2.5, group: 'neck' },
      { key: 'farmer_carry', name: 'farmer carry', sets: 2, repMin: 1, repMax: 1, restSec: 60, group: 'grip' },
    ]
    const merged = withPlanDefaults({ ...DEFAULT_PLAN, fullbody: { ...DEFAULT_PLAN.fullbody, exercises: old } }, 21)
    expect(merged.fullbody.exercises.map((e) => e.key)).toEqual([
      ...DEFAULT_PLAN.fullbody.exercises.map((e) => e.key),
      'farmer_carry',
    ])
    expect(merged.fullbody.exercises.slice(0, 2).map((e) => [e.sets, e.restSec])).toEqual([[3, 90], [3, 90]])
    // And the same plan at the current revision is left as it was stored, bar the
    // one movement the day retired.
    const kept = withPlanDefaults({ ...DEFAULT_PLAN, fullbody: { ...DEFAULT_PLAN.fullbody, exercises: old } }, PLAN_REVISION)
    const oldKeys = old.map((e) => e.key)
    expect(kept.fullbody.exercises.map((e) => e.key).filter((k) => oldKeys.includes(k))).toEqual(
      oldKeys.filter((k) => k !== 'db_overhead_press'),
    )
    expect(kept.fullbody.exercises.find((e) => e.key === 'cable_crunch')?.restSec).toBe(60)
  })

  it('adopts structural fields (circuit, variants) the plan editor cannot set', () => {
    // A stored day saved before the arm circuit and the A/B split shipped.
    const storedPush = {
      ...DEFAULT_PLAN.push,
      exercises: DEFAULT_PLAN.push.exercises.map(({ circuit: _c, byVariant: _v, ...rest }) => rest),
    }
    const merged = withPlanDefaults({ ...DEFAULT_PLAN, push: storedPush }, PLAN_REVISION)
    expect(merged.push.exercises.find((e) => e.key === 'tricep_pushdown')?.circuit).toBe('arms')
    expect(merged.push.exercises.find((e) => e.key === 'flat_bench')?.byVariant?.B?.sets).toBe(4)
  })

  it('raises a stored 5-lb step on a two-dumbbell movement to a real one', () => {
    // What every device saved before the pair was accounted for: half a step, since
    // moving up swaps both dumbbells.
    const storedPull = {
      ...DEFAULT_PLAN.pull,
      exercises: DEFAULT_PLAN.pull.exercises.map((e) =>
        e.dumbbellPair ? { ...e, increment: 5 } : e,
      ),
    }
    const merged = withPlanDefaults({ ...DEFAULT_PLAN, pull: storedPull }, PLAN_REVISION)
    expect(merged.pull.exercises.find((e) => e.key === 'hammer_curl')?.increment).toBe(10)
  })

  it('leaves a 5-lb step chosen for the preacher curl machine alone', () => {
    // It was raised to 10 while the slot was taken for a pair of dumbbells. A
    // machine's stack can step in 5s, so a 5 here is a choice now.
    const storedPull = {
      ...DEFAULT_PLAN.pull,
      exercises: DEFAULT_PLAN.pull.exercises.map((e) =>
        e.key === 'incline_db_curl' ? { ...e, increment: 5 } : e,
      ),
    }
    const merged = withPlanDefaults({ ...DEFAULT_PLAN, pull: storedPull }, PLAN_REVISION)
    expect(merged.pull.exercises.find((e) => e.key === 'incline_db_curl')?.increment).toBe(5)
  })

  it('leaves a weight step the user chose themselves alone', () => {
    const storedPull = {
      ...DEFAULT_PLAN.pull,
      exercises: DEFAULT_PLAN.pull.exercises.map((e) =>
        e.key === 'hammer_curl' ? { ...e, increment: 20 } : e,
      ),
    }
    const merged = withPlanDefaults({ ...DEFAULT_PLAN, pull: storedPull }, PLAN_REVISION)
    expect(merged.pull.exercises.find((e) => e.key === 'hammer_curl')?.increment).toBe(20)
  })

  it('adopts the pair flag on a day stored before it existed', () => {
    const storedPull = {
      ...DEFAULT_PLAN.pull,
      exercises: DEFAULT_PLAN.pull.exercises.map(({ dumbbellPair: _p, ...rest }) => rest),
    }
    const merged = withPlanDefaults({ ...DEFAULT_PLAN, pull: storedPull }, PLAN_REVISION)
    expect(merged.pull.exercises.find((e) => e.key === 'hammer_curl')?.dumbbellPair).toBe(true)
  })

  it('never clobbers a user-customized exercise', () => {
    const storedPush = {
      ...DEFAULT_PLAN.push,
      exercises: DEFAULT_PLAN.push.exercises.map((e) =>
        e.key === 'flat_bench' ? { ...e, sets: 5, restSec: 200 } : e,
      ),
    }
    const merged = withPlanDefaults({ ...DEFAULT_PLAN, push: storedPush }, PLAN_REVISION)
    const flat = merged.push.exercises.find((e) => e.key === 'flat_bench')
    expect(flat?.sets).toBe(5)
    expect(flat?.restSec).toBe(200)
  })

  it('retires the neck extension and runs flexion plain on a stored day that still has the pair', () => {
    const pair = { repMin: 12, repMax: 20, restSec: 30, increment: 2.5, group: 'neck circuit', circuit: 'neck', circuitRoundRestSec: 45, roundScreen: true, sets: 3, shortSets: 2 }
    const storedPull = {
      ...DEFAULT_PLAN.pull,
      exercises: [
        ...DEFAULT_PLAN.pull.exercises.filter((e) => e.key !== 'neck_flexion'),
        { key: 'neck_extension', name: 'neck extension', ...pair },
        { key: 'neck_flexion', name: 'neck flexion', ...pair },
      ],
    }
    const merged = withPlanDefaults({ ...DEFAULT_PLAN, pull: storedPull }, PLAN_REVISION - 1)
    expect(merged.pull.exercises.map((e) => e.key)).not.toContain('neck_extension')
    const flexion = merged.pull.exercises.find((e) => e.key === 'neck_flexion')
    expect(flexion).toMatchObject({ sets: 3, restSec: 45, group: 'neck' })
    expect(flexion?.circuit).toBeUndefined()
    expect(flexion?.roundScreen).toBeUndefined()
    // Retired, the extension still has a name to chart its history under.
    expect(exerciseName('neck_extension')).toBe('neck extension')
    expect(ALL_EXERCISES.some((e) => e.key === 'neck_extension')).toBe(true)
  })

  it('drops the retired calf raise from a stored day that still lists it', () => {
    const calf = { key: 'calf_raise', name: 'calf raise', sets: 3, repMin: 20, repMax: 20, restSec: 60, group: 'legs' }
    const storedPull = { ...DEFAULT_PLAN.pull, exercises: [...DEFAULT_PLAN.pull.exercises, calf] }
    for (const revision of [PLAN_REVISION, 0]) {
      const merged = withPlanDefaults({ ...DEFAULT_PLAN, pull: storedPull }, revision)
      expect(merged.pull.exercises.map((e) => e.key)).not.toContain('calf_raise')
    }
  })

  describe('a shipped exercise the user deleted', () => {
    const GONE = ['hamstring_curl', 'neck_flexion']

    /** A stored pull day with the two movements deleted, as the editor would save it. */
    const storedPull: DayPlan = {
      ...DEFAULT_PLAN.pull,
      exercises: DEFAULT_PLAN.pull.exercises.filter((e) => !GONE.includes(e.key)),
      removed: [...GONE],
    }

    /** Through storage and back, since that's where the list has to survive. */
    const load = (day: DayPlan, revision: number) =>
      withPlanDefaults(
        JSON.parse(JSON.stringify({ ...DEFAULT_PLAN, pull: day })) as Plan,
        revision,
      )

    it('stays gone on the next load instead of being spliced back in', () => {
      const keys = load(storedPull, PLAN_REVISION).pull.exercises.map((e) => e.key)
      expect(keys).not.toContain('hamstring_curl')
      expect(keys).not.toContain('neck_flexion')
    })

    it('stays gone through a shipped restructure', () => {
      // A revision bump re-adopts the shipped day wholesale. Deleting a movement is
      // an answer about that movement, not a stale copy of the programming.
      const keys = load(storedPull, 0).pull.exercises.map((e) => e.key)
      expect(keys).not.toContain('hamstring_curl')
      expect(keys).not.toContain('neck_flexion')
      // The rest of the restructure still lands.
      expect(keys).toContain('leg_press')
    })

    it('carries the list forward so the next load can honour it too', () => {
      expect(load(storedPull, PLAN_REVISION).pull.removed).toEqual(GONE)
    })

    it('comes back once the exercise is added again', () => {
      const readded: DayPlan = { ...storedPull, exercises: DEFAULT_PLAN.pull.exercises, removed: [] }
      const merged = load(readded, PLAN_REVISION)
      expect(merged.pull.exercises.map((e) => e.key)).toContain('hamstring_curl')
      expect(merged.pull.removed).toBeUndefined()
    })

    it('forgets a deletion the defaults have since retired anyway', () => {
      const stale: DayPlan = { ...DEFAULT_PLAN.pull, removed: ['barbell_squat'] }
      expect(load(stale, PLAN_REVISION).pull.removed).toBeUndefined()
    })

    it('leaves no empty list on a plan that has never deleted anything', () => {
      const merged = withPlanDefaults(DEFAULT_PLAN, PLAN_REVISION)
      expect(DAY_TYPES.every((t) => merged[t].removed === undefined)).toBe(true)
    })
  })

  describe('a plan that predates a shipped restructure', () => {
    /** A stored push day as it looked before this revision: old order and volume. */
    const legacyPush = {
      type: 'push' as const,
      label: 'push',
      required: true,
      exercises: [
        { key: 'cable_crunch', name: 'cable crunch', sets: 3, repMin: 12, repMax: 15, restSec: 60, increment: 5, group: 'abs' },
        { key: 'hanging_leg_raise', name: 'hanging leg raise', sets: 3, repMin: 10, repMax: 15, restSec: 60, bodyweight: true, group: 'abs' },
        { key: 'incline_bench', name: 'incline bench press', sets: 4, repMin: 6, repMax: 10, restSec: 150, increment: 5, group: 'chest' },
        { key: 'flat_bench', name: 'flat bench press', sets: 3, repMin: 8, repMax: 12, restSec: 120, increment: 5, group: 'chest' },
        { key: 'iso_chest', name: 'chest fly / pec deck', sets: 3, repMin: 12, repMax: 15, restSec: 75, increment: 2.5, group: 'chest' },
        { key: 'db_overhead_press', name: 'dumbbell overhead press', sets: 3, repMin: 8, repMax: 12, restSec: 120, increment: 5, group: 'shoulders & triceps' },
        { key: 'lateral_raise', name: 'lateral raise', sets: 3, repMin: 12, repMax: 20, restSec: 60, increment: 2.5, group: 'shoulders & triceps' },
        { key: 'tricep_pushdown', name: 'tricep pushdown', sets: 3, repMin: 10, repMax: 15, restSec: 60, increment: 2.5, group: 'shoulders & triceps' },
        { key: 'overhead_tricep_ext', name: 'overhead tricep extension', sets: 3, repMin: 10, repMax: 15, restSec: 60, increment: 2.5, group: 'shoulders & triceps' },
        { key: 'pullups_or_pulldown', name: 'weighted pull-ups or lat pulldown', sets: 3, repMin: 6, repMax: 10, restSec: 90, bodyweight: true, optional: true, group: 'pull finisher (optional)' },
      ],
    }
    // No revision recorded: the device saved this plan before revisions existed.
    const merged = withPlanDefaults({ ...DEFAULT_PLAN, push: legacyPush })

    it('adopts the shipped order, so the arm circuit really alternates', () => {
      const keys = merged.push.exercises.map((e) => e.key)
      // A raise between the two tricep movements, and a tricep movement between
      // the two arms — the stored day had all three moves in a row instead.
      expect(keys.indexOf('lateral_raise_l')).toBeGreaterThan(keys.indexOf('tricep_pushdown'))
      expect(keys.indexOf('lateral_raise_l')).toBeLessThan(keys.indexOf('overhead_tricep_ext'))
      expect(keys.indexOf('lateral_raise_r')).toBeGreaterThan(keys.indexOf('overhead_tricep_ext'))
    })

    it('replaces the both-arms lateral raise with the left/right pair', () => {
      const keys = merged.push.exercises.map((e) => e.key)
      expect(keys).not.toContain('lateral_raise')
      expect(keys).toContain('lateral_raise_l')
      expect(keys).toContain('lateral_raise_r')
    })

    it('adopts the shipped volume, so core reaches four sets', () => {
      expect(merged.push.exercises.find((e) => e.key === 'cable_crunch')?.sets).toBe(4)
      expect(merged.push.exercises.find((e) => e.key === 'weighted_situp')?.sets).toBe(4)
    })

    it('swaps in the current movements for the ones the day has retired', () => {
      const keys = merged.push.exercises.map((e) => e.key)
      expect(keys).not.toContain('hanging_leg_raise')
      expect(keys).toContain('weighted_situp')
      expect(keys).not.toContain('db_overhead_press')
      expect(keys).toContain('machine_overhead_press')
    })

    it('retires the chest fly along with the other movements this day dropped', () => {
      expect(merged.push.exercises.map((e) => e.key)).not.toContain('iso_chest')
    })

    it('drops the retired finisher and refreshes the day label', () => {
      expect(merged.push.exercises.map((e) => e.key)).not.toContain('pullups_or_pulldown')
      expect(merged.push.label).toBe('push + core')
    })

    it('keeps an exercise the user added themselves', () => {
      const withCustom = {
        ...legacyPush,
        exercises: [
          ...legacyPush.exercises,
          { key: 'ex_custom', name: 'face pull', sets: 3, repMin: 12, repMax: 15, restSec: 60, group: 'custom' },
        ],
      }
      const out = withPlanDefaults({ ...DEFAULT_PLAN, push: withCustom })
      expect(out.push.exercises.map((e) => e.key)).toContain('ex_custom')
    })
  })

  describe('a hand-added copenhagen plank', () => {
    /**
     * The pull day as it was before the pair shipped: one entry for the movement,
     * added by name and so counted in reps, with both sides folded into it.
     */
    const storedPull = (key: string): DayPlan => ({
      ...DEFAULT_PLAN.pull,
      exercises: [
        ...DEFAULT_PLAN.pull.exercises.filter((e) => !e.key.startsWith('copenhagen_plank')),
        { key, name: 'copenhagen plank', sets: 3, repMin: 8, repMax: 12, restSec: 60, group: 'core' },
      ],
    })

    it('gives way to the shipped left/right pair', () => {
      const out = withPlanDefaults({ ...DEFAULT_PLAN, pull: storedPull('copenhagen_plank') })
      const keys = out.pull.exercises.map((e) => e.key)
      expect(keys).not.toContain('copenhagen_plank')
      expect(keys).toContain('copenhagen_plank_l')
      expect(keys).toContain('copenhagen_plank_r')
    })

    it('gives way whichever plausible name it was added under', () => {
      for (const key of ['copenhagen_planks', 'copenhagen', 'copenhagen_side_plank']) {
        const out = withPlanDefaults({ ...DEFAULT_PLAN, pull: storedPull(key) })
        expect(out.pull.exercises.map((e) => e.key)).not.toContain(key)
      }
    })

    it('arrives as a timed hold rather than a rep count', () => {
      const out = withPlanDefaults({ ...DEFAULT_PLAN, pull: storedPull('copenhagen_plank') })
      for (const e of out.pull.exercises.filter((x) => x.key.startsWith('copenhagen_plank'))) {
        expect(e.timed).toBe(true)
        expect(e.repMax).toBe(COPENHAGEN_HOLD_SEC)
      }
    })

    it('picks up that it is a hold even on a stored copy of the pair itself', () => {
      // The ordinary merge path: a device that saved the pair before `timed` shipped
      // keeps its own numbers, but what the number MEANS is program design and
      // always comes from the defaults.
      const stale = {
        ...DEFAULT_PLAN.pull,
        exercises: DEFAULT_PLAN.pull.exercises.map((e) =>
          e.key.startsWith('copenhagen_plank') ? { ...e, timed: undefined } : e,
        ),
      }
      const out = withPlanDefaults({ ...DEFAULT_PLAN, pull: stale }, PLAN_REVISION)
      for (const e of out.pull.exercises.filter((x) => x.key.startsWith('copenhagen_plank'))) {
        expect(e.timed).toBe(true)
      }
    })
  })

  describe('a hand-added sideways leg raise', () => {
    /**
     * The pull day as it was before the pair shipped: one entry for the movement,
     * both sides folded into it, and — being hand-added — with a rep range and a
     * weight step it was never going to use.
     */
    const storedPull = (key: string): DayPlan => ({
      ...DEFAULT_PLAN.pull,
      exercises: [
        ...DEFAULT_PLAN.pull.exercises.filter((e) => !e.key.startsWith('sideways_leg_raise')),
        { key, name: 'sideways leg raise', sets: 3, repMin: 12, repMax: 15, restSec: 60, increment: 5, group: 'legs' },
      ],
    })

    it('gives way to the shipped left/right pair', () => {
      const out = withPlanDefaults({ ...DEFAULT_PLAN, pull: storedPull('sideways_leg_raise') })
      const keys = out.pull.exercises.map((e) => e.key)
      expect(keys).not.toContain('sideways_leg_raise')
      expect(keys).toContain('sideways_leg_raise_l')
      expect(keys).toContain('sideways_leg_raise_r')
    })

    it('gives way whichever plausible name it was added under', () => {
      for (const key of ['sideways_leg_raises', 'side_leg_raise', 'side_leg_raises', 'lateral_leg_raise', 'hip_abduction']) {
        const out = withPlanDefaults({ ...DEFAULT_PLAN, pull: storedPull(key) })
        expect(out.pull.exercises.map((e) => e.key)).not.toContain(key)
      }
    })

    it('arrives taking no weight, with the reps as its ladder', () => {
      const out = withPlanDefaults({ ...DEFAULT_PLAN, pull: storedPull('sideways_leg_raise') })
      for (const e of out.pull.exercises.filter((x) => x.key.startsWith('sideways_leg_raise'))) {
        expect(e.repsOnly).toBe(true)
        expect(e.bodyweight).toBe(true)
        expect(e.repLadder).toBe(true)
      }
    })

    it('picks up the rep ladder even on a stored copy of the pair itself', () => {
      // A device that saved the pair before the flag shipped keeps its own numbers,
      // but whether the movement can be loaded at all is program design and always
      // comes from the defaults.
      const stale = {
        ...DEFAULT_PLAN.pull,
        exercises: DEFAULT_PLAN.pull.exercises.map((e) =>
          e.key.startsWith('sideways_leg_raise') ? { ...e, repLadder: undefined } : e,
        ),
      }
      const out = withPlanDefaults({ ...DEFAULT_PLAN, pull: stale }, PLAN_REVISION)
      for (const e of out.pull.exercises.filter((x) => x.key.startsWith('sideways_leg_raise'))) {
        expect(e.repLadder).toBe(true)
      }
    })
  })

  it('leaves the defaults themselves intact when nothing is stored', () => {
    const merged = withPlanDefaults(null)
    expect(merged.push.exercises.map((e) => e.key)).toEqual(
      DEFAULT_PLAN.push.exercises.map((e) => e.key),
    )
  })

  describe('slug-as-name repair', () => {
    const custom = (key: string, name: string): PlannedExercise => ({
      key,
      name,
      sets: 3,
      repMin: 12,
      repMax: 20,
      restSec: 60,
      group: 'custom',
    })
    /** The stored plan that results from saving `extra` onto the pull day. */
    const storedWith = (...extra: PlannedExercise[]) => ({
      ...DEFAULT_PLAN,
      pull: { ...DEFAULT_PLAN.pull, exercises: [...DEFAULT_PLAN.pull.exercises, ...extra] },
    })
    const nameOf = (plan: Plan, key: string) => plan.pull.exercises.find((e) => e.key === key)?.name

    it('spaces out a stored name that is really just the key', () => {
      // What the assistant saves when it's asked to add a lift by key alone.
      const out = withPlanDefaults(storedWith(custom('lateral_raise', 'lateral_raise')), PLAN_REVISION)
      expect(nameOf(out, 'lateral_raise')).toBe('lateral raise')
    })

    it('fills a blank stored name from the key', () => {
      const out = withPlanDefaults(storedWith(custom('cable_crossover', '  ')), PLAN_REVISION)
      expect(nameOf(out, 'cable_crossover')).toBe('cable crossover')
    })

    it('leaves a name the user chose alone', () => {
      const out = withPlanDefaults(storedWith(custom('ex_custom', 'my funny raise')), PLAN_REVISION)
      expect(nameOf(out, 'ex_custom')).toBe('my funny raise')
      // A one-word key that matches its name has nothing to repair.
      const single = withPlanDefaults(storedWith(custom('shrugs', 'shrugs')), PLAN_REVISION)
      expect(nameOf(single, 'shrugs')).toBe('shrugs')
    })
  })
})

describe('withCircuitRest', () => {
  const day = DEFAULT_PLAN.push
  const station = (d: DayPlan, key: string) => d.exercises.find((e) => e.key === key)

  it('sets one station rest and leaves the rest of the day alone', () => {
    const next = withCircuitRest(day, 'lateral_raise_l', 90)
    expect(station(next, 'lateral_raise_l')?.circuitRestSec).toBe(90)
    expect(next.exercises.map((e) => e.key)).toEqual(day.exercises.map((e) => e.key))
    for (const e of next.exercises) {
      if (e.key !== 'lateral_raise_l') {
        expect(e.circuitRestSec).toBe(station(day, e.key)?.circuitRestSec)
      }
    }
  })

  it('keeps a zero, which is the whole point of the field', () => {
    // "no rest after this move" has to survive as a real setting rather than
    // reading as unset and falling back to the built-in station change.
    expect(station(withCircuitRest(day, 'tricep_pushdown', 0), 'tricep_pushdown')?.circuitRestSec).toBe(0)
  })

  it('clears the field rather than storing a number for the default', () => {
    const set = withCircuitRest(day, 'tricep_pushdown', 0)
    const cleared = withCircuitRest(set, 'tricep_pushdown', null)
    expect(station(cleared, 'tricep_pushdown')).not.toHaveProperty('circuitRestSec')
  })

  it('rests only after the stations asked for, across a whole circuit', () => {
    // The reported case: rest after each lateral raise, roll straight on from the
    // two tricep stations.
    const wanted: Record<string, number> = {
      tricep_pushdown: 0,
      lateral_raise_l: 60,
      overhead_tricep_ext: 0,
      lateral_raise_r: 60,
    }
    const next = Object.entries(wanted).reduce((d, [key, sec]) => withCircuitRest(d, key, sec), day)
    for (const [key, sec] of Object.entries(wanted)) {
      expect(station(next, key)?.circuitRestSec).toBe(sec)
    }
  })

  it('leaves the day untouched when no exercise matches', () => {
    expect(withCircuitRest(day, 'not_an_exercise', 30)).toEqual(day)
  })

  it('does not mutate the day it was given', () => {
    const before = station(day, 'lateral_raise_l')?.circuitRestSec
    withCircuitRest(day, 'lateral_raise_l', 45)
    expect(station(day, 'lateral_raise_l')?.circuitRestSec).toBe(before)
  })
})

describe('withCircuitRoundRest', () => {
  const day = DEFAULT_PLAN.pull
  const station = (d: DayPlan, key: string) => d.exercises.find((e) => e.key === key)
  const sides = ['copenhagen_plank_l', 'copenhagen_plank_r']

  it('sets every station of the circuit, since any of them can be the one that wraps', () => {
    const next = withCircuitRoundRest(day, 'copenhagen', 120)
    for (const key of sides) {
      expect(station(next, key)?.circuitRoundRestSec).toBe(120)
    }
  })

  it('leaves the stations of other circuits alone', () => {
    const next = withCircuitRoundRest(day, 'copenhagen', 120)
    expect(station(next, 'sideways_leg_raise_l')?.circuitRoundRestSec).toBe(station(day, 'sideways_leg_raise_l')?.circuitRoundRestSec)
    expect(next.exercises.map((e) => e.key)).toEqual(day.exercises.map((e) => e.key))
  })

  it('leaves the switch between the sides untouched', () => {
    const next = withCircuitRoundRest(day, 'copenhagen', 120)
    for (const key of sides) {
      expect(station(next, key)?.circuitRestSec).toBe(station(day, key)?.circuitRestSec)
    }
  })

  it('clears the field rather than storing a number for the default', () => {
    const cleared = withCircuitRoundRest(day, 'copenhagen', null)
    for (const key of sides) {
      expect(station(cleared, key)).not.toHaveProperty('circuitRoundRestSec')
    }
  })

  it('leaves the day untouched when no station matches', () => {
    expect(withCircuitRoundRest(day, 'not_a_circuit', 120)).toEqual(day)
  })

  it('does not mutate the day it was given', () => {
    const before = station(day, 'copenhagen_plank_l')?.circuitRoundRestSec
    withCircuitRoundRest(day, 'copenhagen', 60)
    expect(station(day, 'copenhagen_plank_l')?.circuitRoundRestSec).toBe(before)
  })
})

describe('the arm circuit as it ships', () => {
  /** The circuit's stations in the order a session led by the left arm rotates them. */
  const stations = sideOrderedExercises(variantExercises(DEFAULT_PLAN.push, 'A'), 'left').filter(
    (e) => e.circuit === 'arms',
  )

  /** Every hop inside the circuit — station change and new round alike — and its rest. */
  const hops = (() => {
    const order = buildSetOrder(
      stations,
      stations.map((e) => e.sets),
    )
    return order.slice(0, -1).map((step, i) => {
      const next = order[i + 1]
      const from = stations[step.exIndex]
      const to = stations[next.exIndex]
      return {
        from: from.key,
        sec: restBeforeNextSet({
          currentRestSec: from.restSec,
          sameExercise: to.key === from.key,
          nextRestSec: to.restSec,
          sameCircuit: true,
          newCircuitRound: next.setIndex > step.setIndex,
          circuitRestSec: from.circuitRestSec,
          circuitRoundRestSec: from.circuitRoundRestSec,
          roundScreen: from.roundScreen,
        }),
        newRound: next.setIndex > step.setIndex,
      }
    })
  })()

  it('is run a round at a time', () => {
    expect(stations).toHaveLength(4)
    expect(stations.every((e) => e.roundScreen)).toBe(true)
  })

  it('rests after the round and nowhere inside it', () => {
    const wraps = hops.filter((h) => h.newRound)
    // Both rounds that have one after them, or the assertion proves little.
    expect(wraps).toHaveLength(2)
    for (const { newRound, sec } of hops) expect(sec).toBe(newRound ? 120 : 0)
  })
})

describe('the two-dumbbell movements as they ship', () => {
  const paired = DAY_TYPES.flatMap((t) =>
    DEFAULT_PLAN[t].exercises.filter((e) => e.dumbbellPair).map((e) => ({ day: t, ex: e })),
  )

  it('steps every one of them in 10s, on every day it appears', () => {
    // A pair only changes 10 lbs at a time: the rack moves in 5s and both hands
    // change together, so 5 is a step that doesn't exist.
    expect(paired.length).toBeGreaterThan(0)
    for (const { day, ex } of paired) {
      expect(ex.increment, `${ex.key} on ${day}`).toBe(10)
    }
  })

  it('covers the hammer curl and both bench presses', () => {
    expect(new Set(paired.map((p) => p.ex.key))).toEqual(
      new Set(['hammer_curl', 'flat_bench', 'incline_bench']),
    )
  })

  it('leaves the preacher curl machine out: a stack in 10s, with no rack to run out of', () => {
    const machine = DEFAULT_PLAN.pull.exercises.find((e) => e.key === PREACHER_CURL_KEY)
    expect(PREACHER_CURL_KEY).toBe('incline_db_curl')
    expect(machine).toMatchObject({ name: 'preacher curl machine', increment: 10, group: 'biceps' })
    expect(machine?.dumbbellPair).toBeUndefined()
    expect(machine?.weightCapLbs).toBeUndefined()
    expect(machine?.stackSetting).toBeUndefined()
    expect(defaultWeightCap(PREACHER_CURL_KEY)).toBeUndefined()
    expect(exerciseName('incline_db_curl')).toBe('preacher curl machine')
  })

  it('keeps the incline dumbbell curl as a movement of its own, on a key the machine has no history under', () => {
    expect(DAY_TYPES.flatMap((t) => DEFAULT_PLAN[t].exercises.map((e) => e.key))).not.toContain(INCLINE_DUMBBELL_CURL.key)
    expect(INCLINE_DUMBBELL_CURL.key).not.toBe(PREACHER_CURL_KEY)
    expect(ALL_EXERCISES.find((e) => e.key === 'incline_dumbbell_curl')).toMatchObject({
      name: 'incline dumbbell curl', dumbbellPair: true, increment: 10, weightCapLbs: DUMBBELL_MAX_LBS * 2,
    })
  })

  it('keeps the retired overhead press a pair that ends where the rack does', () => {
    expect(DEFAULT_PLAN.fullbody.exercises.map((e) => e.key)).not.toContain('db_overhead_press')
    const press = ALL_EXERCISES.find((e) => e.key === 'db_overhead_press')
    expect(press).toMatchObject({ name: 'dumbbell overhead press', dumbbellPair: true, increment: 10, weightCapLbs: DUMBBELL_MAX_LBS * 2 })
  })

  it('tops every one of them out at a pair of the heaviest dumbbell', () => {
    // The rack ends at 50s. Nothing done with two of them can be asked for more
    // than 100, and from there the progression is reps (see DUMBBELL_PAIR).
    expect(DUMBBELL_MAX_LBS).toBe(50)
    for (const { day, ex } of paired) {
      expect(ex.weightCapLbs, `${ex.key} on ${day}`).toBe(DUMBBELL_MAX_LBS * 2)
    }
  })

  it('never asks a bench at the heaviest pair for a heavier pair', () => {
    const flat = DEFAULT_PLAN.push.exercises.find((e) => e.key === 'flat_bench')!
    const set = (date: string, reps: number): WorkoutRow => ({
      session_id: date,
      date,
      day_type: 'push',
      exercise: 'flat_bench',
      set_number: 1,
      weight_lbs: 100,
      reps,
      notes: '',
      is_historical: false,
    })
    // Topped the range at the cap: the ordinary bump to 110 doesn't exist, so the
    // ask is one more rep at 100 instead.
    const rows = [set('2026-10-26', 12), { ...set('2026-10-26', 12), set_number: 2 }, { ...set('2026-10-26', 12), set_number: 3 }]
    const next = nextTarget(rows, 'flat_bench', { ...flat, variant: 'B', today: new Date(2026, 9, 29) })
    expect(next).toEqual({ weightLbs: 100, reps: 13 })
  })

  it('brings a stored barbell-sized step on the presses up to the pair step', () => {
    // Both presses shipped stepping in 5s before they were marked as dumbbell
    // lifts. A saved 5 is that old default and follows the defaults to 10.
    const stored: Plan = {
      ...DEFAULT_PLAN,
      push: {
        ...DEFAULT_PLAN.push,
        exercises: DEFAULT_PLAN.push.exercises.map((e) =>
          e.key === 'flat_bench' || e.key === 'incline_bench' ? { ...e, increment: 5 } : e,
        ),
      },
    }
    const merged = withPlanDefaults(stored)
    for (const key of ['flat_bench', 'incline_bench']) {
      const ex = merged.push.exercises.find((e) => e.key === key)!
      expect(ex.increment, key).toBe(10)
      expect(ex.weightCapLbs, key).toBe(100)
    }
  })

  it('leaves the one-arm lateral raise out: it is pinned on the cable stack', () => {
    const raise = DEFAULT_PLAN.push.exercises.find((e) => e.key === 'lateral_raise_l')
    expect(raise?.dumbbellPair).toBeUndefined()
    expect(raise?.stackSetting).toBe(true)
  })
})

describe('the cable pulldown machine as it ships', () => {
  const CABLE_KEYS = ['cable_crunch', 'tricep_pushdown', 'overhead_tricep_ext', 'lateral_raise_l', 'lateral_raise_r']
  const onTheStack = DAY_TYPES.flatMap((d) =>
    DEFAULT_PLAN[d].exercises.filter((e) => CABLE_KEYS.includes(e.key)).map((ex) => ({ day: d, ex })),
  )

  it('is the only machine with a numbered stack', () => {
    const flagged = ALL_EXERCISES.filter((e) => e.stackSetting).map((e) => e.key)
    expect(new Set(flagged)).toEqual(new Set(CABLE_KEYS))
  })

  // The stack was logged in pounds before it was read as pins, and a movement
  // with no date reads those pounds as settings (the pushdown was asked for 35).
  it('dates the day each movement on it stopped being logged in pounds', () => {
    expect(new Set(Object.keys(LOAD_SCALE_SINCE))).toEqual(new Set(CABLE_KEYS))
    for (const date of Object.values(LOAD_SCALE_SINCE)) expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('steps every movement on it by one setting, with 15 as the top, on every day it appears', () => {
    expect(onTheStack.length).toBeGreaterThanOrEqual(CABLE_KEYS.length)
    for (const { ex } of onTheStack) {
      expect(ex).toMatchObject(CABLE_STACK)
    }
  })

  it('never prescribes a setting past 15, and climbs reps from there', () => {
    const ex = DEFAULT_PLAN.push.exercises.find((e) => e.key === 'tricep_pushdown')!
    const opts = { repMin: ex.repMin, repMax: ex.repMax, increment: ex.increment, weightCapLbs: ex.weightCapLbs }
    const session = (weight: number, reps: number) =>
      Array.from({ length: 3 }, (_, i) => ({
        date: '2026-10-20',
        session_id: 's',
        exercise: ex.key,
        set_number: i + 1,
        weight_lbs: weight,
        reps,
      })) as unknown as Parameters<typeof nextTarget>[0]
    const today = new Date(2026, 9, 27)
    // A clean top-of-range session at 12 earns exactly one setting, not a pound step.
    expect(nextTarget(session(12, ex.repMax), ex.key, { ...opts, today })).toEqual({ weightLbs: 13, reps: 13 })
    // The last step lands on 15 and no further.
    expect(nextTarget(session(14, ex.repMax), ex.key, { ...opts, today })).toEqual({ weightLbs: 15, reps: 14 })
    // At 15 there is nothing left to add, so the ask is one more rep.
    expect(nextTarget(session(15, ex.repMax), ex.key, { ...opts, today })).toEqual({ weightLbs: 15, reps: ex.repMax + 1 })
  })

  it('moves a stored plan off the old pound steps onto the setting step', () => {
    const stored: Plan = {
      ...DEFAULT_PLAN,
      push: {
        ...DEFAULT_PLAN.push,
        exercises: DEFAULT_PLAN.push.exercises.map((e) => {
          if (!CABLE_KEYS.includes(e.key)) return e
          const { weightCapLbs: _cap, stackSetting: _flag, ...rest } = e
          return { ...rest, increment: e.key === 'cable_crunch' ? 5 : 2.5 }
        }),
      },
    }
    const merged = withPlanDefaults(stored, PLAN_REVISION)
    for (const key of CABLE_KEYS) {
      expect(merged.push.exercises.find((e) => e.key === key)).toMatchObject(CABLE_STACK)
    }
    // A step the user set themselves is not one of the shipped values, so it stays.
    const custom = { ...stored, push: { ...stored.push, exercises: stored.push.exercises.map((e) => (e.key === 'cable_crunch' ? { ...e, increment: 2 } : e)) } }
    expect(withPlanDefaults(custom, PLAN_REVISION).push.exercises.find((e) => e.key === 'cable_crunch')?.increment).toBe(2)
  })
})

describe('a max and unit set in the plan editor', () => {
  const withCrunch = (fields: Partial<PlannedExercise>): Plan => ({
    ...DEFAULT_PLAN,
    push: {
      ...DEFAULT_PLAN.push,
      exercises: DEFAULT_PLAN.push.exercises.map((e) => (e.key === 'cable_crunch' ? { ...e, ...fields } : e)),
    },
  })
  const crunch = (p: Plan) => p.push.exercises.find((e) => e.key === 'cable_crunch')

  it('is kept by the merge instead of the defaults', () => {
    const stored = withCrunch({ weightCapLbs: 12, stackSetting: undefined, increment: 2, loadSetByUser: true })
    expect(crunch(withPlanDefaults(stored, PLAN_REVISION))).toMatchObject({ weightCapLbs: 12, increment: 2, loadSetByUser: true })
    expect(crunch(withPlanDefaults(stored, PLAN_REVISION))?.stackSetting).toBeUndefined()
  })

  it('holds through a shipped restructure', () => {
    const stored = withCrunch({ weightCapLbs: 12, increment: 2, loadSetByUser: true })
    expect(crunch(withPlanDefaults(stored, 0))).toMatchObject({ weightCapLbs: 12, increment: 2, stackSetting: true })
  })

  it('a cleared max stays cleared', () => {
    const stored = withCrunch({ weightCapLbs: undefined, loadSetByUser: true })
    expect(crunch(withPlanDefaults(stored, PLAN_REVISION))?.weightCapLbs).toBeUndefined()
  })

  it('without the flag, still follows the defaults', () => {
    const stored = withCrunch({ weightCapLbs: 12 })
    expect(crunch(withPlanDefaults(stored, PLAN_REVISION))?.weightCapLbs).toBe(CABLE_STACK.weightCapLbs)
  })

  it('never has a suggestion past the max, and the reps climb at it', () => {
    const opts = { repMin: 12, repMax: 15, increment: 2, weightCapLbs: 9 }
    const today = new Date(2026, 9, 27)
    const session = (weight: number, reps: number) =>
      [1, 2, 3, 4].map((set) => ({
        session_id: 's1',
        date: '2026-10-20',
        exercise: 'cable_crunch',
        set_number: set,
        weight_lbs: weight,
        reps,
      })) as unknown as Parameters<typeof nextTarget>[0]
    expect(nextTarget(session(8, 15), 'cable_crunch', { ...opts, today })?.weightLbs).toBe(9)
    expect(nextTarget(session(9, 15), 'cable_crunch', { ...opts, today })).toEqual({ weightLbs: 9, reps: 16 })
  })
})

describe('the two weighted sit-ups', () => {
  it('trains them as separate movements under separate keys', () => {
    const incline = DEFAULT_PLAN.push.exercises.find((e) => e.key === 'weighted_situp')
    expect(incline?.name).toBe('incline weighted sit-up')
    expect(STRETCH_CORE.key).toBe(MAT_SITUP_KEY)
    expect(STRETCH_CORE.key).not.toBe(incline?.key)
  })

  it('names the mat one, which no day of the plan prescribes', () => {
    expect(DEFAULT_PLAN.push.exercises.some((e) => e.key === MAT_SITUP_KEY)).toBe(false)
    expect(exerciseName(MAT_SITUP_KEY)).toBe('mat weighted sit-up')
  })

  it('offers both to chart, the mat one last', () => {
    const keys = ALL_EXERCISES.map((e) => e.key)
    expect(keys).toContain('weighted_situp')
    expect(keys.at(-1)).toBe(MAT_SITUP_KEY)
  })

  it('counts the mat one as core work wherever the plan is edited', () => {
    // It's on no day, so nothing derived from the plan would find it.
    expect(absExerciseKeys(DEFAULT_PLAN).has(MAT_SITUP_KEY)).toBe(true)
  })

  it('renames a stored push day to say which bench its sit-up is done on', () => {
    const stored: Plan = {
      ...DEFAULT_PLAN,
      push: {
        ...DEFAULT_PLAN.push,
        exercises: DEFAULT_PLAN.push.exercises.map((e) =>
          e.key === 'weighted_situp' ? { ...e, name: 'weighted sit-up' } : e,
        ),
      },
    }
    // Stamped with the current revision, so nothing is re-adopted wholesale: the
    // rename has to reach the day through LEGACY_EXERCISE_NAMES to reach it at all.
    const merged = withPlanDefaults(stored, PLAN_REVISION)
    expect(merged.push.exercises.find((e) => e.key === 'weighted_situp')?.name).toBe(
      'incline weighted sit-up',
    )
  })

  it("leaves a name the user chose for it alone", () => {
    const stored: Plan = {
      ...DEFAULT_PLAN,
      push: {
        ...DEFAULT_PLAN.push,
        exercises: DEFAULT_PLAN.push.exercises.map((e) =>
          e.key === 'weighted_situp' ? { ...e, name: 'decline sit-up' } : e,
        ),
      },
    }
    expect(
      withPlanDefaults(stored, PLAN_REVISION).push.exercises.find((e) => e.key === 'weighted_situp')
        ?.name,
    ).toBe('decline sit-up')
  })
})

describe('exerciseName', () => {
  it('names a planned exercise', () => {
    expect(exerciseName('lateral_raise_l')).toBe('lateral raise (left)')
  })

  it('still names a retired exercise whose history remains', () => {
    // The both-arms raise, retired when it split into a left and a right station.
    expect(exerciseName('lateral_raise')).toBe('lateral raise')
    expect(exerciseName('pullups_or_pulldown')).toBe('weighted pull-ups or lat pulldown')
  })

  it('never shows an unknown key with its underscores', () => {
    expect(exerciseName('face_pull')).toBe('face pull')
    expect(exerciseName('side-bend')).toBe('side bend')
  })
})

describe('withRemovedFrom', () => {
  const deleted = (day: DayPlan, keys: string[]): DayPlan => ({
    ...day,
    exercises: day.exercises.filter((e) => !keys.includes(e.key)),
    removed: keys,
  })

  it('keeps a deletion the fetched copy knows nothing about', () => {
    // What the sheet holds after a push from a device that predates the list.
    const local = { ...DEFAULT_PLAN, pull: deleted(DEFAULT_PLAN.pull, ['hamstring_curl']) }
    const fetched = { ...DEFAULT_PLAN, pull: { ...DEFAULT_PLAN.pull } }
    const merged = withPlanDefaults(withRemovedFrom(fetched, local), PLAN_REVISION)
    expect(merged.pull.exercises.map((e) => e.key)).not.toContain('hamstring_curl')
  })

  it('takes a deletion made on another device', () => {
    const fetched = { ...DEFAULT_PLAN, pull: deleted(DEFAULT_PLAN.pull, ['neck_flexion']) }
    const merged = withPlanDefaults(withRemovedFrom(fetched, DEFAULT_PLAN), PLAN_REVISION)
    expect(merged.pull.exercises.map((e) => e.key)).not.toContain('neck_flexion')
  })

  it('unions the two rather than letting either side win', () => {
    const local = { ...DEFAULT_PLAN, pull: deleted(DEFAULT_PLAN.pull, ['hamstring_curl']) }
    const fetched = { ...DEFAULT_PLAN, pull: deleted(DEFAULT_PLAN.pull, ['neck_flexion']) }
    const merged = withPlanDefaults(withRemovedFrom(fetched, local), PLAN_REVISION)
    const keys = merged.pull.exercises.map((e) => e.key)
    expect(keys).not.toContain('hamstring_curl')
    expect(keys).not.toContain('neck_flexion')
  })

  it('leaves a plan alone when neither copy has deleted anything', () => {
    const merged = withRemovedFrom(DEFAULT_PLAN, DEFAULT_PLAN)
    expect(DAY_TYPES.every((t) => merged[t]?.removed === undefined)).toBe(true)
  })
})

describe('unslugKey', () => {
  it('spaces a key back out into words', () => {
    expect(unslugKey('lateral_raise')).toBe('lateral raise')
    expect(unslugKey('overhead-tricep__ext')).toBe('overhead tricep ext')
    expect(unslugKey('_squat_')).toBe('squat')
  })
})
