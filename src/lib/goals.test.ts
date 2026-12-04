import { describe, it, expect } from 'vitest'
import {
  attemptReps,
  attemptWeight,
  BARBELL_SQUAT_KEY,
  BENCH_GAIN_CAP,
  BODYWEIGHT_GAIN_CAP,
  buildGoals,
  GOAL_IDS,
  goalCapLbs,
  type GoalSpec,
  goalsHitInWeek,
  isReached,
  isReadyToAttempt,
  LEG_PRESS_KEY,
  projectGoal,
  PULLUP_GAIN_CAP,
  PULLUP_GOAL_REPS,
  PULLUP_GOAL_SETS,
  PULLUP_KEY,
  reachedDate,
  SPLIT_GAIN_CAP,
  SQUAT_GAIN_CAP,
  STRENGTH_GAIN_DECAY,
  TAILORS_GAIN_CAP,
  TOE_TOUCH_GAIN_CAP,
  LEG_LIFT_GAIN_CAP,
} from './goals'
import { INCLINE_TO_FLAT, LEG_PRESS_TO_SQUAT } from './liftRatios'
import { MAX_ATTEMPT_NOTE } from './maxAttempt'
import { LEG_LIFT_GOALS, SPLIT_GOALS, TAILORS_GOALS, TOE_TOUCH_GOALS } from './flexPredict'
import type { FlexEntry } from './flex'
import type { WorkoutRow } from '../types'
import { isPaceCapped, project } from './predictions'
import { currentPaceSeries, paceAgainstLock, type LockedProjection } from './goalLock'

/** A fortnight of weigh-ins climbing 3 lbs a week — a good run, plus water. */
const HOT_FORTNIGHT = [
  { date: '2026-01-31', weightLbs: 164 },
  { date: '2026-02-07', weightLbs: 167 },
  { date: '2026-02-14', weightLbs: 170 },
]

const toISO = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const inputs = (bodyWeights: typeof HOT_FORTNIGHT) => ({
  workouts: [],
  bodyWeights,
  measurements: [],
  heightIn: 70,
})

describe('bodyweight goals cap the pace they project against', () => {
  const goals = buildGoals(inputs(HOT_FORTNIGHT))
  const bodyweightGoals = goals.filter(
    (g) => g.id === GOAL_IDS.weight180 || g.id === GOAL_IDS.weight190,
  )

  it('caps both of them at a pound a week', () => {
    expect(bodyweightGoals).toHaveLength(2)
    for (const g of bodyweightGoals) expect(g.capPerWeek).toBe(BODYWEIGHT_GAIN_CAP)
  })

  it('projects 180 ten weeks out, not three', () => {
    const g = goals.find((x) => x.id === GOAL_IDS.weight180)!
    const p = project(g.points, g.target, new Date(2026, 1, 14), { capPerWeek: g.capPerWeek })

    expect(p.observedSlopePerWeek).toBe(3)
    expect(p.slopePerWeek).toBe(1)
    expect(p.etaWeeks).toBe(10)
  })

  it('caps the lift goals too — the taper alone scales with the fit', () => {
    for (const g of goals.filter((x) => x.exerciseKey != null)) {
      expect(g.capPerWeek).toBeDefined()
    }
  })
})

describe('lift goals cap the pace they project against', () => {
  /** One top set of five, a week apart, climbing 20 lbs a session. */
  const squatSet = (date: string, weight: number): WorkoutRow => ({
    session_id: date,
    date,
    day_type: 'fullbody',
    exercise: 'barbell_squat',
    set_number: 1,
    weight_lbs: weight,
    reps: 5,
    notes: '',
    is_historical: false,
  })
  const HOT_SQUATS = [
    squatSet('2026-02-01', 155),
    squatSet('2026-02-08', 175),
    squatSet('2026-02-15', 195),
  ]

  const goals = buildGoals({ ...inputs(HOT_FORTNIGHT), workouts: HOT_SQUATS })
  const today = new Date(2026, 1, 15)

  it('caps squat harder than bench, in line with what each adds', () => {
    expect(goals.find((g) => g.id === GOAL_IDS.squatBodyweight)!.capPerWeek).toBe(SQUAT_GAIN_CAP)
    expect(goals.find((g) => g.id === GOAL_IDS.squatOneAndAHalf)!.capPerWeek).toBe(SQUAT_GAIN_CAP)
    expect(goals.find((g) => g.id === GOAL_IDS.benchBodyweight)!.capPerWeek).toBe(BENCH_GAIN_CAP)
  })

  it('projects 1.5× bodyweight weeks out, not days', () => {
    // Three sessions of +20 lbs fit 23 lbs of estimated 1RM a week. Tapered but
    // uncapped, that reads as arriving inside a fortnight; held to five a week,
    // the same climb takes a couple of months.
    const g = goals.find((x) => x.id === GOAL_IDS.squatOneAndAHalf)!
    const uncapped = project(g.points, g.target, today, { decayPerWeek: g.decayPerWeek })
    const capped = project(g.points, g.target, today, {
      decayPerWeek: g.decayPerWeek,
      capPerWeek: g.capPerWeek,
    })

    expect(capped.observedSlopePerWeek).toBeCloseTo(23.35, 2)
    expect(capped.slopePerWeek).toBe(SQUAT_GAIN_CAP)
    expect(uncapped.etaWeeks).toBeLessThan(2)
    expect(capped.etaWeeks).toBeGreaterThan(6)
  })

  it('reports the pace as capped so the panel can say so', () => {
    const g = goals.find((x) => x.id === GOAL_IDS.squatOneAndAHalf)!
    const p = project(g.points, g.target, today, {
      decayPerWeek: g.decayPerWeek,
      capPerWeek: g.capPerWeek,
    })
    expect(isPaceCapped(p)).toBe(true)
  })
})

describe('the pull-up ladder', () => {
  /** One session of `reps.length` pull-up sets. */
  const pullups = (date: string, reps: number[]): WorkoutRow[] =>
    reps.map((n, i) => ({
      session_id: date,
      date,
      day_type: 'pull' as const,
      exercise: PULLUP_KEY,
      set_number: i + 1,
      weight_lbs: null,
      reps: n,
      notes: '',
      is_historical: false,
    }))

  const ladder = (workouts: WorkoutRow[]) =>
    buildGoals({ ...inputs(HOT_FORTNIGHT), workouts }).filter((g) =>
      g.id.startsWith(`pullups_${PULLUP_GOAL_SETS}x`),
    )

  it('lists a rung per rep target, ascending', () => {
    expect(ladder([]).map((g) => g.target)).toEqual([...PULLUP_GOAL_REPS])
    expect(ladder([]).map((g) => g.title)).toEqual([
      '5 pull-ups',
      '10 pull-ups',
      '15 pull-ups',
      '20 pull-ups',
    ])
    expect(ladder([]).map((g) => g.id)).toEqual(['pullups_1x5', 'pullups_1x10', 'pullups_1x15', 'pullups_1x20'])
  })

  it('measures a rung on one set: the best of the session', () => {
    // One set of ten is ten pull-ups, whatever the sets after it came to.
    const goals = ladder(pullups('2026-02-01', [10, 6, 5, 4]))
    expect(goals[0].points).toEqual([{ date: '2026-02-01', value: 10 }])
    expect(isReached(goals[1])).toBe(true) // 10
    expect(isReached(goals[2])).toBe(false) // 15
  })

  it('does not clear a rung on sets that only add up to it', () => {
    // 9, 9, 9, 9 is thirty-six pull-ups and not one set of ten.
    const goals = ladder(pullups('2026-02-01', [9, 9, 9, 9]))
    expect(goals[0].points).toEqual([{ date: '2026-02-01', value: 9 }])
    expect(isReached(goals[1])).toBe(false)
  })

  it('reads a session of a single set', () => {
    expect(ladder(pullups('2026-02-01', [20]))[0].points).toEqual([{ date: '2026-02-01', value: 20 }])
  })

  it('counts a rung done with added weight', () => {
    const weighted = pullups('2026-02-01', [10, 10, 10, 10]).map((r) => ({ ...r, weight_lbs: 45 }))
    expect(isReached(ladder(weighted)[1])).toBe(true)
  })

  it('keeps a cleared rung cleared after a tired session', () => {
    const goals = ladder([...pullups('2026-02-01', [10, 10, 10, 10]), ...pullups('2026-02-08', [8, 7, 6, 6])])
    expect(isReached(goals[1])).toBe(true)
    expect(reachedDate(goals[1])).toBe('2026-02-01')
  })

  it('caps the pace at half a rep a week, so a hot pair of sessions is not a ladder', () => {
    // 6 → 9 → 12 across a fortnight fits three reps a week; straight off that,
    // twenty lands inside a couple of months.
    const hot = [
      ...pullups('2026-02-01', [6, 6, 6, 6]),
      ...pullups('2026-02-08', [9, 9, 9, 9]),
      ...pullups('2026-02-15', [12, 12, 12, 12]),
    ]
    const twenty = ladder(hot).find((g) => g.target === 20)!
    expect(twenty.capPerWeek).toBe(PULLUP_GAIN_CAP)
    expect(twenty.decayPerWeek).toBe(STRENGTH_GAIN_DECAY)

    const p = projectGoal(twenty, new Date(2026, 1, 15))
    expect(p.observedSlopePerWeek).toBe(3)
    expect(p.slopePerWeek).toBe(PULLUP_GAIN_CAP)
    expect(isPaceCapped(p)).toBe(true)
    expect(p.etaWeeks).toBeGreaterThan(8)
  })
})

describe('flexibility goals join the goal set', () => {
  /** Improving split (70→100) and improving tailor's (60→80) across four sessions. */
  const flexEntries: FlexEntry[] = [
    { date: '2026-01-01', splitDeg: 70, tailorsLeftDeg: 58, tailorsRightDeg: 62 },
    { date: '2026-01-08', splitDeg: 80, tailorsLeftDeg: 63, tailorsRightDeg: 67 },
    { date: '2026-01-15', splitDeg: 90, tailorsLeftDeg: 68, tailorsRightDeg: 72 },
    { date: '2026-01-22', splitDeg: 100, tailorsLeftDeg: 78, tailorsRightDeg: 82 },
  ]
  const goals = buildGoals({ ...inputs(HOT_FORTNIGHT), flexEntries })

  it('adds one milestone goal per split and per tailors angle', () => {
    for (const deg of SPLIT_GOALS) {
      const g = goals.find((x) => x.id === `split_${deg}`)!
      expect(g).toBeDefined()
      expect(g.title).toBe(`${deg}° split`)
      expect(g.unit).toBe('°')
      expect(g.exerciseKey).toBeNull()
      expect(g.milestone).toBe(true)
    }
    for (const deg of TAILORS_GOALS) {
      const g = goals.find((x) => x.id === `tailors_${deg}`)!
      expect(g).toBeDefined()
      expect(g.title).toBe(`${deg}° tailor's pose`)
      expect(g.milestone).toBe(true)
    }
  })

  it('puts a rung at 110° between the first one and 120°', () => {
    // The ladder's low end is where the log is, so it gets the closer spacing.
    expect(goals.find((x) => x.id === 'split_110')!.title).toBe('110° split')
    expect([...SPLIT_GOALS]).toEqual([...SPLIT_GOALS].sort((a, b) => a - b))
  })

  it('caps every ladder rung and tapers none of them', () => {
    // A ceiling does what the taper was there for, and does it the same on a new
    // log as an old one (see SPLIT_GAIN_CAP), so the ladders project straight.
    for (const deg of SPLIT_GOALS) {
      const g = goals.find((x) => x.id === `split_${deg}`)!
      expect(g.capPerWeek).toBe(SPLIT_GAIN_CAP)
      expect(g.decayPerWeek).toBeUndefined()
    }
    for (const deg of TAILORS_GOALS) {
      const g = goals.find((x) => x.id === `tailors_${deg}`)!
      expect(g.capPerWeek).toBe(TAILORS_GAIN_CAP)
      expect(g.decayPerWeek).toBeUndefined()
    }
  })

  it('projects an improving split on track toward a far goal', () => {
    const g = goals.find((x) => x.id === 'split_180')!
    const p = projectGoal(g, new Date(2026, 0, 22))
    expect(p.onTrack).toBe(true)
    expect(p.etaDate! > '2026-01-22').toBe(true)
  })

  it('holds the far rung back to the ceiling rather than the fitted pace', () => {
    // 10°/week off the recent window, 80° short of a full split: at face value
    // that's eight weeks away. Held to half a degree a week it is three years,
    // which is what 80° of split costs.
    const g = goals.find((x) => x.id === 'split_180')!
    const unbounded = project(g.points, g.target, new Date(2026, 0, 22))
    const capped = projectGoal(g, new Date(2026, 0, 22))

    expect(unbounded.etaWeeks).toBeCloseTo(8, 5)
    expect(capped.observedSlopePerWeek).toBe(10)
    expect(capped.slopePerWeek).toBe(SPLIT_GAIN_CAP)
    expect(capped.etaWeeks).toBeCloseTo(160, 5)
    expect(isPaceCapped(capped)).toBe(true)
  })

  it('dates the far rungs a modest pace only reaches years out', () => {
    // 1.5°/week from 110°, held to the ceiling's half a degree: 120 is a few
    // months, 150 is a year and a half of this, 180 nearly three — each a date,
    // because "a long way off" is what the rung should say, not a blank.
    const creeping: FlexEntry[] = [
      { date: '2026-01-08', splitDeg: 107, tailorsLeftDeg: null, tailorsRightDeg: null },
      { date: '2026-01-15', splitDeg: 108.5, tailorsLeftDeg: null, tailorsRightDeg: null },
      { date: '2026-01-22', splitDeg: 110, tailorsLeftDeg: null, tailorsRightDeg: null },
    ]
    const slow = buildGoals({ ...inputs(HOT_FORTNIGHT), flexEntries: creeping })
    const at = (id: string) => projectGoal(slow.find((g) => g.id === id)!, new Date(2026, 0, 22))

    expect(at('split_120').etaWeeks!).toBeLessThan(24)
    expect(at('split_150').etaWeeks!).toBeGreaterThan(52 * 1.5)
    expect(at('split_180').etaWeeks!).toBeGreaterThan(at('split_150').etaWeeks!)
    for (const id of ['split_120', 'split_150', 'split_180']) {
      expect(at(id).onTrack).toBe(true)
      expect(at(id).etaDate).not.toBeNull()
    }
  })

  it('refuses to price the ladder off a good three weeks', () => {
    // Eight months of honest creeping — 95° to 118° — and then three weeks that
    // ran hot: warm room, long warm-up, hips cooperating. A six-week window sees
    // half of that streak and fits well over a degree a week off it.
    //
    // Uncapped and drawn straight, that fit put a full 180° side split under a
    // year out and a 90° tailor's pose inside six months. Both are held to the
    // ceiling now, so a good three weeks moves the near rungs and leaves the
    // claim about the far ones where the training put it.
    const entries: FlexEntry[] = []
    for (let day = 238; day >= 0; day -= 3) {
      const t = (238 - day) / 238
      const hot = day <= 21 ? 1 - day / 21 : 0
      const settle = ((day * 37) % 7) - 3
      const at = (from: number, span: number, bonus: number) =>
        Math.round(from + span * (1 - Math.exp(-2.2 * t)) + bonus * hot + settle * 0.5)
      entries.push({
        date: toISO(new Date(2026, 1, 14 - day)),
        splitDeg: null,
        warmSplitDeg: at(95, 23, 6),
        tailorsLeftDeg: null,
        tailorsRightDeg: null,
        tailorsWarmLeftDeg: at(52, 16, 4),
        tailorsWarmRightDeg: at(52, 16, 4) - 1,
      })
    }
    const hot = buildGoals({ ...inputs(HOT_FORTNIGHT), flexEntries: entries })
    const at = (id: string) => projectGoal(hot.find((g) => g.id === id)!, new Date(2026, 1, 14))

    expect(at('split_180').observedSlopePerWeek).toBeGreaterThan(1)
    expect(at('split_180').slopePerWeek).toBe(SPLIT_GAIN_CAP)
    expect(at('tailors_90').slopePerWeek).toBe(TAILORS_GAIN_CAP)
    // Years, not months — and still a date on every rung.
    expect(at('split_180').etaWeeks!).toBeGreaterThan(52 * 2)
    expect(at('tailors_90').etaWeeks!).toBeGreaterThan(40)
    expect(at('split_180').etaDate).not.toBeNull()
    // The near rungs are the ones a good three weeks is allowed to move.
    expect(at('split_135').etaWeeks!).toBeLessThan(30)
  })

  it('lists the flex goals with empty series when no entries are given', () => {
    const bare = buildGoals(inputs(HOT_FORTNIGHT))
    for (const deg of SPLIT_GOALS) {
      expect(bare.find((x) => x.id === `split_${deg}`)!.points).toHaveLength(0)
    }
  })
})

/** A head-to-toe entry: one warm fold, one warm lift a side. */
const h2t = (
  date: string,
  toeTouch: number,
  liftLeft: number,
  liftRight: number,
): FlexEntry => ({
  date,
  splitDeg: null,
  tailorsLeftDeg: null,
  tailorsRightDeg: null,
  warmToeTouchDeg: toeTouch,
  warmLegLiftLeftDeg: liftLeft,
  warmLegLiftRightDeg: liftRight,
})

describe('buildGoals — the head-to-toe ladders', () => {
  /** A deepening fold (118→100) and a rising lift (58→72 a side) over four sessions. */
  const flexEntries: FlexEntry[] = [
    h2t('2026-01-01', 118, 56, 60),
    h2t('2026-01-08', 112, 60, 64),
    h2t('2026-01-15', 106, 64, 68),
    h2t('2026-01-22', 100, 70, 74),
  ]
  const goals = buildGoals({ ...inputs(HOT_FORTNIGHT), flexEntries })
  const at = (id: string) => goals.find((x) => x.id === id)!

  it('adds one milestone goal per fold and per lift angle', () => {
    for (const deg of TOE_TOUCH_GOALS) {
      const g = at(`toeTouch_${deg}`)
      expect(g).toBeDefined()
      expect(g.title).toBe(`${deg}° toe touch`)
      expect(g.unit).toBe('°')
      expect(g.exerciseKey).toBeNull()
      expect(g.milestone).toBe(true)
      expect(g.capPerWeek).toBe(TOE_TOUCH_GAIN_CAP)
      expect(g.decayPerWeek).toBeUndefined()
    }
    for (const deg of LEG_LIFT_GOALS) {
      const g = at(`legLift_${deg}`)
      expect(g).toBeDefined()
      expect(g.title).toBe(`${deg}° leg lift`)
      expect(g.milestone).toBe(true)
      expect(g.capPerWeek).toBe(LEG_LIFT_GAIN_CAP)
      expect(g.decayPerWeek).toBeUndefined()
    }
  })

  it('declares the fold as the one ladder that descends', () => {
    for (const deg of TOE_TOUCH_GOALS) expect(at(`toeTouch_${deg}`).direction).toBe('down')
    for (const deg of LEG_LIFT_GOALS) expect(at(`legLift_${deg}`).direction).toBe('up')
  })

  it('orders each ladder easiest rung first', () => {
    // The fold's easiest rung is its biggest number, every other pose's is its
    // smallest — which is the whole reason the arrays carry an order at all.
    expect([...TOE_TOUCH_GOALS]).toEqual([...TOE_TOUCH_GOALS].sort((a, b) => b - a))
    expect([...LEG_LIFT_GOALS]).toEqual([...LEG_LIFT_GOALS].sort((a, b) => a - b))
    const ids = goals.map((g) => g.id)
    expect(ids.indexOf('toeTouch_90')).toBeLessThan(ids.indexOf('toeTouch_70'))
    expect(ids.indexOf('legLift_65')).toBeLessThan(ids.indexOf('legLift_90'))
  })

  it('measures the fold on the warm reading and the lift on both sides averaged', () => {
    expect(at('toeTouch_90').points.map((p) => p.value)).toEqual([118, 112, 106, 100])
    expect(at('legLift_90').points.map((p) => p.value)).toEqual([58, 62, 66, 72])
  })

  it('calls a fold that closed past a rung reached, and one short of it not', () => {
    const deep = buildGoals({
      ...inputs(HOT_FORTNIGHT),
      flexEntries: [...flexEntries, h2t('2026-01-29', 88, 72, 76)],
    })
    expect(isReached(deep.find((x) => x.id === 'toeTouch_90')!)).toBe(true)
    expect(isReached(deep.find((x) => x.id === 'toeTouch_80')!)).toBe(false)
  })

  it('keeps a rung the fold has since backed off from', () => {
    // Milestones judge on the best reading, and for the fold "best" is the lowest.
    const backslid = buildGoals({
      ...inputs(HOT_FORTNIGHT),
      flexEntries: [h2t('2026-01-01', 88, 70, 70), h2t('2026-01-08', 116, 70, 70)],
    })
    expect(isReached(backslid.find((x) => x.id === 'toeTouch_90')!)).toBe(true)
  })

  it('projects a deepening fold on track, off the ceiling rather than the fit', () => {
    const p = projectGoal(at('toeTouch_90'), new Date(2026, 0, 22))
    expect(p.onTrack).toBe(true)
    // The fit is -6°/week; the cap holds the pace it projects from to 0.6, which
    // is what keeps a good month from promising the floor by spring.
    expect(p.slopePerWeek).toBe(-TOE_TOUCH_GAIN_CAP)
    expect(p.etaWeeks!).toBeGreaterThan(10)
  })

  it('projects a rising lift on track, off its own ceiling', () => {
    const p = projectGoal(at('legLift_90'), new Date(2026, 0, 22))
    expect(p.onTrack).toBe(true)
    expect(p.slopePerWeek).toBe(LEG_LIFT_GAIN_CAP)
  })

  it('reads the fold gap from the best reading in the window, not the latest', () => {
    // A stiff morning after a good session is the milestone rule the other way
    // round: the rung below is owed from the deepest fold, not from today's.
    const stiff = buildGoals({
      ...inputs(HOT_FORTNIGHT),
      flexEntries: [...flexEntries, h2t('2026-01-29', 108, 72, 76)],
    })
    const p = projectGoal(stiff.find((x) => x.id === 'toeTouch_90')!, new Date(2026, 0, 29))
    expect(p.current).toBe(100)
  })

  it('lists both ladders with empty series when no entries are given', () => {
    const bare = buildGoals(inputs(HOT_FORTNIGHT))
    for (const deg of TOE_TOUCH_GOALS) {
      expect(bare.find((x) => x.id === `toeTouch_${deg}`)!.points).toHaveLength(0)
    }
    for (const deg of LEG_LIFT_GOALS) {
      expect(bare.find((x) => x.id === `legLift_${deg}`)!.points).toHaveLength(0)
    }
  })
})

describe('a goal that was hit stays hit', () => {
  const backslid: FlexEntry[] = [
    { date: '2026-01-01', splitDeg: 111, tailorsLeftDeg: null, tailorsRightDeg: null },
    { date: '2026-01-08', splitDeg: 94, tailorsLeftDeg: null, tailorsRightDeg: null },
  ]
  const goals = buildGoals({ ...inputs(HOT_FORTNIGHT), flexEntries: backslid })

  it('keeps a split reached after a tighter session', () => {
    // Best is 111°, latest 94° — the 100° milestone stays in the bag.
    expect(isReached(goals.find((g) => g.id === 'split_100')!)).toBe(true)
  })

  it('leaves a milestone the best never crossed unreached', () => {
    expect(isReached(goals.find((g) => g.id === 'split_120')!)).toBe(false)
  })

  it('keeps a bodyweight goal that was hit and slid back', () => {
    const slid = buildGoals(
      inputs([
        { date: '2026-01-31', weightLbs: 178 },
        { date: '2026-02-07', weightLbs: 181 },
        { date: '2026-02-14', weightLbs: 179 },
      ]),
    )
    const goal = slid.find((g) => g.id === GOAL_IDS.weight180)!
    expect(isReached(goal)).toBe(true)
    expect(reachedDate(goal)).toBe('2026-02-07')
  })

  it('never takes a goal back, whatever kind it is and however far it falls', () => {
    const readings = [
      { date: '2026-01-31', weightLbs: 181 },
      { date: '2026-02-07', weightLbs: 150 },
    ]
    const flex: FlexEntry[] = [
      { date: '2026-01-31', splitDeg: 111, tailorsLeftDeg: null, tailorsRightDeg: null },
      { date: '2026-02-07', splitDeg: 60, tailorsLeftDeg: null, tailorsRightDeg: null },
    ]
    const before = buildGoals({ ...inputs(readings.slice(0, 1)), flexEntries: flex.slice(0, 1) })
    const after = buildGoals({ ...inputs(readings), flexEntries: flex })
    const hit = before.filter(isReached).map((g) => g.id)
    expect(hit).toContain(GOAL_IDS.weight180)
    expect(hit).toContain('split_100')
    expect(after.filter(isReached).map((g) => g.id)).toEqual(expect.arrayContaining(hit))
  })
})

describe('projectGoal runs a goal through the model its spec declares', () => {
  /**
   * A fortnight of warm splits climbing about a degree a week, ending on a tight
   * session: 127° on the 11th, then 123° on the 14th.
   */
  const tightLastSession: FlexEntry[] = [
    { date: '2026-02-01', splitDeg: 118, tailorsLeftDeg: null, tailorsRightDeg: null },
    { date: '2026-02-04', splitDeg: 124, tailorsLeftDeg: null, tailorsRightDeg: null },
    { date: '2026-02-08', splitDeg: 121, tailorsLeftDeg: null, tailorsRightDeg: null },
    { date: '2026-02-11', splitDeg: 127, tailorsLeftDeg: null, tailorsRightDeg: null },
    { date: '2026-02-14', splitDeg: 123, tailorsLeftDeg: null, tailorsRightDeg: null },
  ]
  const today = new Date(2026, 1, 14)
  const goals = buildGoals({ ...inputs(HOT_FORTNIGHT), flexEntries: tightLastSession })
  const at = (id: string) => projectGoal(goals.find((g) => g.id === id)!, today)

  it('owes the next rung from the best of the window, matching isReached', () => {
    // The log has cleared 120° on its best (127°), so the rung still open reads
    // its gap from that same 127° rather than from the tight 123°.
    expect(isReached(goals.find((g) => g.id === 'split_120')!)).toBe(true)
    expect(at('split_135').current).toBe(127)
  })

  it('pulls the rung in from where the tight session alone would put it', () => {
    // Read off the tight 123°, the rung is 12° away and a couple of months out.
    // Read off the 127° the same fortnight already reached, it's 8° and half that.
    const g = goals.find((x) => x.id === 'split_135')!
    // Same ceiling and same window — the anchor is the only thing left differing.
    const unanchored = project(g.points, g.target, today, {
      capPerWeek: g.capPerWeek,
      window: g.window,
    })

    expect(unanchored.current).toBe(123)
    expect(at('split_135').current).toBe(127)
    expect(at('split_135').etaWeeks!).toBeLessThan(unanchored.etaWeeks!)
  })

  it('still reaches the far rungs, at the ceiling rather than the fit', () => {
    // A ceiling is a pace, not a wall: every rung keeps a real date, ordered by
    // how far out it is. The fit here is 2.7°/wk off five days of good sessions,
    // and none of the ladder is priced off it.
    expect(at('split_180').slopePerWeek).toBe(SPLIT_GAIN_CAP)
    expect(at('split_180').onTrack).toBe(true)
    expect(at('split_180').etaDate).not.toBeNull()
    expect(at('split_180').etaWeeks!).toBeGreaterThan(at('split_150').etaWeeks!)
    expect(at('split_150').etaWeeks!).toBeGreaterThan(at('split_135').etaWeeks!)
  })

  it('dates a rung the same however long the log behind it has run', () => {
    // The same six weeks of readings, once as the whole log and once as the tail
    // of a year of them. The pace fitted is identical, so the date must be too.
    //
    // It used to differ by years. The ladders spent a taper against their own
    // training age (see SPLIT_GAIN_CAP on why that went), so the fresh log was
    // charged a beginner's decay on top of the ceiling and the year-old one was
    // charged none — the same 25° of split reading two and a half years out on
    // one and one year on the other, off the very same recent sessions.
    const recent: FlexEntry[] = [
      { date: '2026-01-10', splitDeg: 104, tailorsLeftDeg: null, tailorsRightDeg: null },
      { date: '2026-01-24', splitDeg: 106, tailorsLeftDeg: null, tailorsRightDeg: null },
      { date: '2026-02-07', splitDeg: 108, tailorsLeftDeg: null, tailorsRightDeg: null },
      { date: '2026-02-14', splitDeg: 110, tailorsLeftDeg: null, tailorsRightDeg: null },
    ]
    const seasoned: FlexEntry[] = [
      { date: '2025-02-14', splitDeg: 74, tailorsLeftDeg: null, tailorsRightDeg: null },
      { date: '2025-06-14', splitDeg: 90, tailorsLeftDeg: null, tailorsRightDeg: null },
      { date: '2025-10-14', splitDeg: 100, tailorsLeftDeg: null, tailorsRightDeg: null },
      ...recent,
    ]
    const eta = (entries: FlexEntry[], id: string) => {
      const set = buildGoals({ ...inputs(HOT_FORTNIGHT), flexEntries: entries })
      return projectGoal(set.find((g) => g.id === id)!, today)
    }

    for (const id of ['split_135', 'split_180']) {
      const fresh = eta(recent, id)
      const veteran = eta(seasoned, id)
      expect(fresh.slopePerWeek).toBe(veteran.slopePerWeek)
      expect(fresh.etaWeeks).toBe(veteran.etaWeeks)
      expect(fresh.etaDate).toBe(veteran.etaDate)
    }
    // And neither is cheap: 25° of split is a year of it, 70° nearly three.
    expect(eta(recent, 'split_135').etaWeeks).toBeCloseTo(50, 5)
    expect(eta(recent, 'split_180').etaWeeks).toBeCloseTo(140, 5)
  })

  it('reads the flex pace off six weeks rather than a lucky fortnight', () => {
    // A quiet month then one big session. Over a fortnight that jump is the whole
    // series and fits a runaway pace; over six weeks it is one reading among four.
    const spike: FlexEntry[] = [
      { date: '2026-01-10', splitDeg: 108, tailorsLeftDeg: null, tailorsRightDeg: null },
      { date: '2026-01-24', splitDeg: 109, tailorsLeftDeg: null, tailorsRightDeg: null },
      { date: '2026-02-07', splitDeg: 109, tailorsLeftDeg: null, tailorsRightDeg: null },
      { date: '2026-02-14', splitDeg: 121, tailorsLeftDeg: null, tailorsRightDeg: null },
    ]
    const set = buildGoals({ ...inputs(HOT_FORTNIGHT), flexEntries: spike })
    const g = set.find((x) => x.id === 'split_180')!
    const fortnight = project(g.points, g.target, today, { bestOf: 'max' })

    expect(g.window!.windowDays).toBe(42)
    expect(projectGoal(g, today).observedSlopePerWeek).toBeLessThan(
      fortnight.observedSlopePerWeek,
    )
  })

  it('leaves strength and body-fat goals on the default window', () => {
    for (const id of [
      GOAL_IDS.benchBodyweight,
      GOAL_IDS.benchTwoHundred,
      GOAL_IDS.squatBodyweight,
      GOAL_IDS.squatOneAndAHalf,
      GOAL_IDS.sixPack,
    ]) {
      const g = goals.find((x) => x.id === id)!
      expect(g).toBeDefined()
      expect(g.window).toBeUndefined()
    }
  })

  it('keeps weight forecasts ahead after a brief dip in a longer gaining trend', () => {
    const weights = Array.from({ length: 43 }, (_, day) => ({
      date: toISO(new Date(2026, 0, 1 + day)),
      weightLbs: 168 + day / 7 - (day >= 39 ? 1.2 : 0),
    }))
    const date = weights.at(-1)!.date
    const now = new Date(2026, 1, 12)
    for (const id of [GOAL_IDS.weight180, GOAL_IDS.weight190]) {
      const goal = buildGoals(inputs(weights)).find((g) => g.id === id)!
      const p = projectGoal(goal, now)
      const short = project(goal.points, goal.target, now, { capPerWeek: BODYWEIGHT_GAIN_CAP })
      expect(p.basis.spanDays).toBe(42)
      expect(p.current).toBe(172.8)
      expect(p.slopePerWeek).toBeGreaterThan(short.slopePerWeek)
      const lock: LockedProjection = {
        goalId: id, lockedAt: '2026-01-01', startValue: 168,
        target: goal.target, etaDate: id === GOAL_IDS.weight180 ? '2026-05-21' : '2026-09-14',
        slopePerWeek: 0.6,
      }
      const pace = paceAgainstLock(lock, p.current, date, p.slopePerWeek, now)
      expect(pace.status).toBe('ahead')
      expect(pace.revisedEta).not.toBeNull()
      expect(pace.revisedEta! < lock.etaDate).toBe(true)
      const curve = currentPaceSeries(lock, p, date, now)
      expect(curve[0]).toEqual({ date, value: p.current })
      expect(curve.at(-1)).toEqual({ date: pace.revisedEta, value: goal.target })
    }
  })

  it('recognizes sustained weight loss despite older gains', () => {
    const weights = Array.from({ length: 85 }, (_, day) => ({
      date: toISO(new Date(2026, 0, 1 + day)),
      weightLbs: day < 42 ? 160 + day / 3 : 174 - (day - 42) / 7,
    }))
    const goal = buildGoals(inputs(weights)).find((g) => g.id === GOAL_IDS.weight180)!
    const p = projectGoal(goal, new Date(2026, 2, 26))
    expect(p.basis.spanDays).toBe(42)
    expect(p.slopePerWeek).toBe(-1)
    expect(p.onTrack).toBe(false)
    expect(p.etaDate).toBeNull()
  })

  it('leaves a bodyweight goal reading off the latest weigh-in', () => {
    const slid = buildGoals(
      inputs([
        { date: '2026-01-31', weightLbs: 172 },
        { date: '2026-02-07', weightLbs: 176 },
        { date: '2026-02-14', weightLbs: 174 },
      ]),
    )
    const p = projectGoal(slid.find((g) => g.id === GOAL_IDS.weight180)!, today)
    expect(p.current).toBe(174)
    expect(p.capPerWeek).toBe(BODYWEIGHT_GAIN_CAP)
  })

  it('carries both the taper and the pace ceiling a lift goal declares', () => {
    const topSet = (date: string, weight: number): WorkoutRow => ({
      session_id: date,
      date,
      day_type: 'fullbody',
      exercise: 'barbell_squat',
      set_number: 1,
      weight_lbs: weight,
      reps: 5,
      notes: '',
      is_historical: false,
    })
    const squats = [
      topSet('2026-02-01', 155),
      topSet('2026-02-08', 175),
      topSet('2026-02-14', 195),
    ]
    const p = projectGoal(
      buildGoals({ ...inputs(HOT_FORTNIGHT), workouts: squats }).find(
        (g) => g.id === GOAL_IDS.squatOneAndAHalf,
      )!,
      today,
    )
    expect(p.capPerWeek).toBe(SQUAT_GAIN_CAP)
    expect(p.decayPerWeek).toBe(STRENGTH_GAIN_DECAY)
    expect(p.slopePerWeek).toBe(SQUAT_GAIN_CAP)
  })
})

describe('reachedDate reports the day the target was first met', () => {
  it('dates a milestone to the session that crossed it', () => {
    const entries: FlexEntry[] = [
      { date: '2026-01-01', splitDeg: 94, tailorsLeftDeg: null, tailorsRightDeg: null },
      { date: '2026-01-08', splitDeg: 103, tailorsLeftDeg: null, tailorsRightDeg: null },
      { date: '2026-01-15', splitDeg: 108, tailorsLeftDeg: null, tailorsRightDeg: null },
    ]
    const goals = buildGoals({ ...inputs(HOT_FORTNIGHT), flexEntries: entries })
    expect(reachedDate(goals.find((g) => g.id === 'split_100')!)).toBe('2026-01-08')
  })

  it('keeps the original date when a goal falls back off and returns', () => {
    const goals = buildGoals(
      inputs([
        { date: '2026-01-31', weightLbs: 181 },
        { date: '2026-02-07', weightLbs: 176 },
        { date: '2026-02-14', weightLbs: 182 },
      ]),
    )
    expect(reachedDate(goals.find((g) => g.id === GOAL_IDS.weight180)!)).toBe('2026-01-31')
  })

  it('gives no date for a target no reading ever met', () => {
    const goals = buildGoals(inputs(HOT_FORTNIGHT))
    expect(reachedDate(goals.find((g) => g.id === GOAL_IDS.weight190)!)).toBeNull()
  })
})

describe('goalsHitInWeek lists the goals that landed this week', () => {
  /** Thursday of the Mon 2026-02-09 – Sun 2026-02-15 week. */
  const thursday = new Date(2026, 1, 12)

  const spec = (over: Partial<GoalSpec> & { id: string }): GoalSpec => ({
    title: over.id,
    unit: 'lbs',
    exerciseKey: null,
    points: [],
    target: 100,
    direction: 'up',
    ...over,
  })

  it('lists a goal whose target was crossed inside the week', () => {
    const g = spec({ id: 'a', points: [{ date: '2026-02-10', value: 101 }] })
    expect(goalsHitInWeek([g], thursday)).toEqual([{ goal: g, date: '2026-02-10' }])
  })

  it('leaves out one crossed in an earlier week', () => {
    const g = spec({ id: 'a', points: [{ date: '2026-02-08', value: 101 }] })
    expect(goalsHitInWeek([g], thursday)).toEqual([])
  })

  it('orders them by the day they landed on', () => {
    const wed = spec({ id: 'wed', points: [{ date: '2026-02-11', value: 101 }] })
    const mon = spec({ id: 'mon', points: [{ date: '2026-02-09', value: 101 }] })
    expect(goalsHitInWeek([wed, mon], thursday).map((h) => h.goal.id)).toEqual(['mon', 'wed'])
  })

  it('keeps a goal that hit its target this week and slid back off it', () => {
    const g = spec({
      id: 'a',
      points: [
        { date: '2026-02-10', value: 101 },
        { date: '2026-02-11', value: 97 },
      ],
    })
    expect(goalsHitInWeek([g], thursday)).toEqual([{ goal: g, date: '2026-02-10' }])
  })

  it('never lists the six-pack goal, which is called by eye rather than measured', () => {
    const g = spec({
      id: GOAL_IDS.sixPack,
      direction: 'down',
      target: 12,
      points: [{ date: '2026-02-10', value: 11 }],
    })
    expect(goalsHitInWeek([g], thursday)).toEqual([])
  })

  it('leaves out a target hit in an earlier week, lost, and climbed back over in this one', () => {
    const g = spec({
      id: 'a',
      points: [
        { date: '2026-01-20', value: 101 },
        { date: '2026-02-02', value: 96 },
        { date: '2026-02-10', value: 102 },
      ],
    })
    expect(goalsHitInWeek([g], thursday)).toEqual([])
  })

  it('leaves out a target crossed weeks ago and held ever since', () => {
    const g = spec({
      id: 'a',
      points: [
        { date: '2026-01-20', value: 101 },
        { date: '2026-02-02', value: 103 },
        { date: '2026-02-10', value: 104 },
      ],
    })
    expect(goalsHitInWeek([g], thursday)).toEqual([])
  })

  it('dates a goal by the day it was first met, not by a later reading', () => {
    const g = spec({
      id: 'a',
      points: [
        { date: '2026-02-09', value: 101 },
        { date: '2026-02-11', value: 105 },
      ],
    })
    expect(goalsHitInWeek([g], thursday)).toEqual([{ goal: g, date: '2026-02-09' }])
  })

  it('reads the real goal set — a weigh-in that hit 180 this week', () => {
    const goals = buildGoals(
      inputs([
        { date: '2026-02-07', weightLbs: 178 },
        { date: '2026-02-11', weightLbs: 181 },
      ]),
    )
    expect(goalsHitInWeek(goals, thursday).map((h) => h.goal.id)).toEqual([GOAL_IDS.weight180])
  })

  it('reads the real goal set: 180 hit in January is not hit again this week', () => {
    const goals = buildGoals(
      inputs([
        { date: '2026-01-17', weightLbs: 181 },
        { date: '2026-01-31', weightLbs: 178 },
        { date: '2026-02-11', weightLbs: 180 },
      ]),
    )
    expect(goalsHitInWeek(goals, thursday)).toEqual([])
    expect(reachedDate(goals.find((g) => g.id === GOAL_IDS.weight180)!)).toBe('2026-01-17')
  })

  it('judges a moving target on the day of the reading, so a later weigh-in cannot reopen it', () => {
    const g = spec({
      id: 'a',
      movingTarget: true,
      target: 185,
      targetHistory: [
        { date: '2026-01-01', value: 175 },
        { date: '2026-03-01', value: 185 },
      ],
      points: [{ date: '2026-02-10', value: 176 }],
      singles: [{ date: '2026-02-10', value: 176 }],
    })
    expect(isReached(g)).toBe(true)
    expect(reachedDate(g)).toBe('2026-02-10')
    // The other way round: a reading short of its own day's target isn't handed
    // the goal because the target has since come down to it.
    const fell = spec({
      id: 'b',
      movingTarget: true,
      target: 170,
      targetHistory: [
        { date: '2026-01-01', value: 180 },
        { date: '2026-03-01', value: 170 },
      ],
      points: [{ date: '2026-02-10', value: 176 }],
      singles: [{ date: '2026-02-10', value: 176 }],
    })
    expect(isReached(fell)).toBe(false)
  })
})

describe('the bench goal reads both presses', () => {
  const press = (
    session: string,
    date: string,
    exercise: string,
    weight: number,
    reps: number,
    variant?: 'A' | 'B',
  ): WorkoutRow => ({
    session_id: session,
    date,
    day_type: 'push',
    exercise,
    set_number: 1,
    weight_lbs: weight,
    reps,
    notes: '',
    is_historical: false,
    variant,
  })

  const benchGoal = (workouts: WorkoutRow[]) =>
    buildGoals({ ...inputs(HOT_FORTNIGHT), workouts }).find(
      (g) => g.id === GOAL_IDS.benchBodyweight,
    )!

  // Flat bench leads variant B — four sets, first press of the day — and follows
  // incline in variant A. Reading flat alone left the variant-A day off the goal
  // entirely, so a logged push day could leave the goal on a fortnight-old number.
  it('counts the push day where incline led, not just the ones flat led', () => {
    const rows = [
      press('lead', '2026-08-04', 'flat_bench', 155, 8, 'B'),
      press('off', '2026-08-08', 'incline_bench', 135, 8, 'A'),
      press('off', '2026-08-08', 'flat_bench', 160, 8, 'A'),
    ]
    const goal = benchGoal(rows)

    expect(goal.points.map((p) => p.date)).toEqual(['2026-08-04', '2026-08-08'])
    // The day's best press, whichever of the two it was: flat 160×8 (202.7) beats
    // incline 135×8 read as flat (196.6) even done second.
    expect(goal.points[1]).toEqual({ date: '2026-08-08', value: 202.7, from: 'flat_bench' })
  })

  it('reads an incline press as the flat bench it implies', () => {
    const rows = [press('a', '2026-08-08', 'incline_bench', 135, 8, 'A')]
    const goal = benchGoal(rows)
    // Too little history to measure the gap, so the textbook ratio stands in.
    expect(goal.scaleByKey).toEqual({ flat_bench: 1, incline_bench: INCLINE_TO_FLAT })
    // 135×8 is 171 through Epley, ×1.15 as flat.
    expect(goal.points).toEqual([{ date: '2026-08-08', value: 196.6, from: 'incline_bench' }])
  })

  it('converts incline at the ratio measured off fresh sessions, not the textbook one', () => {
    // Flat 100×12 (140) on the B days, incline 100×10 (133.3) on the A days.
    const rows = [1, 2].flatMap((n) => [
      press(`b${n}`, `2026-10-0${n}`, 'flat_bench', 100, 12, 'B'),
      press(`a${n}`, `2026-10-1${n}`, 'incline_bench', 100, 10, 'A'),
    ])
    const goal = benchGoal(rows)
    expect(goal.scaleByKey).toEqual({ flat_bench: 1, incline_bench: 1.05 })
    // Both kinds of day land on the one level rather than incline standing proud.
    expect(new Set(goal.points.map((p) => p.value))).toEqual(new Set([140]))
  })

  it('scores a press on the average of its sets', () => {
    const rows = [
      ...[11, 11, 12, 13].map((n) => press('a', '2026-10-04', 'flat_bench', 100, n, 'B')),
      ...[12, 12, 12, 12].map((n) => press('b', '2026-10-15', 'flat_bench', 100, n, 'B')),
    ]
    expect(benchGoal(rows).points.map((p) => p.value)).toEqual([139.2, 140])
  })

  it('lets an incline day outrank a flat set that would have won at face value', () => {
    const rows = [
      press('off', '2026-08-08', 'incline_bench', 135, 8, 'A'), // 171 raw, 196.6 as flat
      press('off', '2026-08-08', 'flat_bench', 145, 8, 'A'), // 183.7
    ]
    expect(benchGoal(rows).points).toEqual([{ date: '2026-08-08', value: 196.6, from: 'incline_bench' }])
  })

  it('is settled on flat bench alone — a set at the cap on incline is a reading, not the set', () => {
    // The presses are dumbbell presses that end at a pair of 50s, so what settles
    // the goal is a set at 100 — and only on the lift the goal is named for. An
    // incline set at 100 moves the estimate (converted) but not the settlement.
    const rows = [
      press('a', '2026-08-15', 'incline_bench', 100, 20, 'A'),
      press('b', '2026-08-22', 'flat_bench', 100, 20, 'B'),
    ]
    expect(benchGoal(rows).capLbs).toBe(100)
    expect(benchGoal(rows).singles).toEqual([{ date: '2026-08-22', value: 166.7 }])
  })

  it('leaves a true single uncounted now that the set at the cap is what settles it', () => {
    const rows = [{ ...press('a', '2026-08-15', 'flat_bench', 100, 1, 'A'), notes: MAX_ATTEMPT_NOTE }]
    // A single at the cap is a set at the cap: it enters through Epley like any other.
    expect(benchGoal(rows).singles).toEqual([{ date: '2026-08-15', value: 103.3 }])
  })

  it('names flat bench as the lift it is cued on, with incline counted alongside', () => {
    const goal = benchGoal([press('a', '2026-08-08', 'flat_bench', 155, 8, 'B')])
    expect(goal.exerciseKey).toBe('flat_bench')
    expect(goal.alsoCounts).toEqual(['incline_bench'])
  })

  it('counts the squat goals on the leg press, with the barbell squat alongside', () => {
    const rows = [press('a', '2026-08-08', 'barbell_squat', 225, 5)]
    const goals = buildGoals({ ...inputs(HOT_FORTNIGHT), workouts: rows })
    for (const id of [GOAL_IDS.squatBodyweight, GOAL_IDS.squatOneAndAHalf]) {
      const goal = goals.find((g) => g.id === id)!
      expect(goal.exerciseKey).toBe(LEG_PRESS_KEY)
      expect(goal.alsoCounts).toEqual([BARBELL_SQUAT_KEY])
    }
  })
})

describe('the squat goals, trained on a leg press', () => {
  const leg = (
    date: string,
    exercise: string,
    weight: number,
    reps: number,
    notes = '',
  ): WorkoutRow => ({
    session_id: `${date}:${exercise}:${reps}`,
    date,
    day_type: 'pull',
    exercise,
    set_number: 1,
    weight_lbs: weight,
    reps,
    notes,
    is_historical: false,
  })

  /** Bodyweight ends at 170, so "squat my bodyweight" wants 170 squat pounds. */
  const squatGoal = (workouts: WorkoutRow[], id: string = GOAL_IDS.squatBodyweight) =>
    buildGoals({ ...inputs(HOT_FORTNIGHT), workouts }).find((g) => g.id === id)!

  // 320×6 presses an estimated 384 lbs, which at the conversion is 172.8 squat
  // pounds — over bodyweight, so the goal is ready to be attempted.
  const READY = [leg('2026-08-08', 'leg_press', 320, 6)]

  it('converts a leg press into the squat it implies', () => {
    const goal = squatGoal(READY)
    expect(goal.scaleByKey).toEqual({ leg_press: LEG_PRESS_TO_SQUAT, barbell_squat: 1 })
    expect(goal.points).toEqual([{ date: '2026-08-08', value: 172.8, from: 'leg_press' }])
  })

  it('scores a day on the average of its sets, so a day at the weight throughout beats one that reached it once', () => {
    // 210×10, 215×12, 215×12, 225×10 against three sets of 225×10: the best set
    // is 225×10 both days, and the second day was the stronger one all through.
    const day = (date: string, sets: [number, number][]) =>
      sets.map(([w, r], i) => ({ ...leg(date, 'leg_press', w, r), session_id: date, set_number: i + 1 }))
    const rows = [
      ...day('2026-10-06', [[210, 10], [215, 12], [215, 12], [225, 10]]),
      ...day('2026-11-04', [[225, 10], [225, 10], [225, 10]]),
    ]
    const [uneven, level] = squatGoal(rows).points
    expect(level.value).toBeGreaterThan(uneven.value)
    expect(level.value).toBe(135) // 300 estimated on the press, converted
  })

  it('still counts a barbell squat at face value', () => {
    const goal = squatGoal([leg('2026-08-08', 'barbell_squat', 225, 5)])
    expect(goal.points).toEqual([{ date: '2026-08-08', value: 262.5, from: 'barbell_squat' }]) // 225×5, unconverted
  })

  it('takes the better of the two when a session held both', () => {
    const rows = [
      leg('2026-08-08', 'leg_press', 320, 6), // 172.8 converted
      { ...leg('2026-08-08', 'barbell_squat', 185, 5), session_id: '2026-08-08:leg_press:6' },
    ]
    expect(squatGoal(rows).points).toEqual([{ date: '2026-08-08', value: 215.8, from: 'barbell_squat' }]) // the squat
  })

  it('does not hand the goal over on the estimate alone', () => {
    const goal = squatGoal(READY)
    expect(isReached(goal)).toBe(false)
    expect(isReadyToAttempt(goal)).toBe(true)
    expect(reachedDate(goal)).toBeNull()
  })

  it('asks for the weight on the machine, not the squat it stands for', () => {
    // 170 squat pounds ÷ 0.45 is 377.8 on the press, rounded up to a loadable 380.
    expect(attemptWeight(squatGoal(READY), LEG_PRESS_KEY)).toBe(380)
    // A barbell squat would just be the target, rounded the same way.
    expect(attemptWeight(squatGoal(READY), BARBELL_SQUAT_KEY)).toBe(170)
  })

  it('is reached by a single that clears it, dated the day it was lifted', () => {
    const goal = squatGoal([...READY, leg('2026-08-15', 'leg_press', 380, 1, MAX_ATTEMPT_NOTE)])
    expect(isReached(goal)).toBe(true)
    expect(isReadyToAttempt(goal)).toBe(false)
    expect(reachedDate(goal)).toBe('2026-08-15')
  })

  it('stays open on a single that missed, and stays ready', () => {
    const goal = squatGoal([...READY, leg('2026-08-15', 'leg_press', 350, 1, MAX_ATTEMPT_NOTE)])
    expect(isReached(goal)).toBe(false)
    // The miss doesn't read as the lift getting weaker: the estimate series is
    // working sets only, so it still says the attempt is on.
    expect(goal.points).toEqual([{ date: '2026-08-08', value: 172.8, from: 'leg_press' }])
    expect(isReadyToAttempt(goal)).toBe(true)
  })

  it('credits the single at one rep, not at what Epley would make of it', () => {
    // A single at 380 is a 380 lb press — 171 squat pounds — where the formula
    // would claim 392.7 for a rep that wasn't performed.
    const goal = squatGoal([leg('2026-08-15', 'leg_press', 380, 1, MAX_ATTEMPT_NOTE)])
    expect(goal.singles).toEqual([{ date: '2026-08-15', value: 171 }])
  })

  it('lets the harder target stay open while the nearer one is settled', () => {
    const rows = [...READY, leg('2026-08-15', 'leg_press', 380, 1, MAX_ATTEMPT_NOTE)]
    expect(isReached(squatGoal(rows, GOAL_IDS.squatOneAndAHalf))).toBe(false)
    expect(isReached(squatGoal(rows, GOAL_IDS.squatBodyweight))).toBe(true)
  })

  it('counts a single lifted for real in the middle of a session', () => {
    // Nothing about the goal prompt is what makes a single count — the reps are.
    const goal = squatGoal([...READY, leg('2026-08-15', 'leg_press', 380, 1)])
    expect(isReached(goal)).toBe(true)
  })

  it('keeps a landed goal landed when a later session comes in lighter', () => {
    const goal = squatGoal([
      ...READY,
      leg('2026-08-15', 'leg_press', 380, 1, MAX_ATTEMPT_NOTE),
      leg('2026-08-22', 'leg_press', 200, 6),
    ])
    expect(isReached(goal)).toBe(true)
  })
})

describe('the bench goal is settled the same way', () => {
  const bench = (date: string, weight: number, reps: number): WorkoutRow => ({
    session_id: date,
    date,
    day_type: 'push',
    exercise: 'flat_bench',
    set_number: 1,
    weight_lbs: weight,
    reps,
    notes: '',
    is_historical: false,
  })

  const benchGoal = (workouts: WorkoutRow[]) =>
    buildGoals({ ...inputs(HOT_FORTNIGHT), workouts }).find(
      (g) => g.id === GOAL_IDS.benchBodyweight,
    )!

  it('asks for reps at the heaviest pair, since a bodyweight single cannot be loaded', () => {
    // Bodyweight is 170 and the rack ends at a pair of 50s. 100 × 21 is the first
    // set whose estimate reaches 170 (100 × 20 is 166.7), so that is the ask.
    const open = benchGoal([bench('2026-08-08', 100, 12)]) // 140 estimated
    expect(open.capLbs).toBe(100)
    expect(isReached(open)).toBe(false)
    expect(isReadyToAttempt(open)).toBe(false)
    expect(attemptWeight(open, 'flat_bench')).toBe(100)
    expect(attemptReps(open, 'flat_bench')).toBe(21)

    // The set at the cap settles it on the spot — it is the only proof there is.
    const done = benchGoal([bench('2026-08-08', 100, 12), bench('2026-08-12', 100, 21)])
    expect(isReached(done)).toBe(true)
    expect(reachedDate(done)).toBe('2026-08-12')
  })

  it('does not let a lighter set settle it, however far its estimate reaches', () => {
    // 90 × 30 estimates 180 — past bodyweight — but 90 is not the heaviest pair,
    // so the goal reads ready and asks for the set at 100 rather than calling
    // itself done.
    const ready = benchGoal([bench('2026-08-08', 90, 30)])
    expect(isReached(ready)).toBe(false)
    expect(isReadyToAttempt(ready)).toBe(true)
    expect(attemptWeight(ready, 'flat_bench')).toBe(100)
    expect(attemptReps(ready, 'flat_bench')).toBe(21)
  })

  it('goes back to asking for a single if the target ever sits within the cap', () => {
    // The cap only changes the ask when it is what stands between the lift and the
    // target. A rack that reached the target would leave the goal a single away.
    const g = { ...benchGoal([bench('2026-08-08', 100, 12)]), capLbs: 200 }
    expect(goalCapLbs(g, 'flat_bench')).toBeNull()
    expect(attemptWeight(g, 'flat_bench')).toBe(170)
    expect(attemptReps(g, 'flat_bench')).toBe(1)
  })

  describe('and the 200 above it', () => {
    const twoHundred = (workouts: WorkoutRow[]) =>
      buildGoals({ ...inputs(HOT_FORTNIGHT), workouts }).find(
        (g) => g.id === GOAL_IDS.benchTwoHundred,
      )!

    it('reads off the same series and asks for 200 flat', () => {
      const g = twoHundred([bench('2026-08-08', 150, 8)])
      expect(g.target).toBe(200)
      expect(g.movingTarget).toBeUndefined()
      expect(g.exerciseKey).toBe('flat_bench')
      expect(g.alsoCounts).toEqual(['incline_bench'])
      expect(g.points).toEqual(benchGoal([bench('2026-08-08', 150, 8)]).points)
      // Two plates off a pair of 50s is thirty reps at 100, exactly.
      expect(attemptWeight(g, 'flat_bench')).toBe(100)
      expect(attemptReps(g, 'flat_bench')).toBe(30)
    })

    it('is settled by the set at the cap the bodyweight rung is settled by', () => {
      // 90 × 35 estimates 195 — not there yet, and not at the cap either.
      const open = twoHundred([bench('2026-08-08', 90, 35)])
      expect(isReached(open)).toBe(false)
      expect(isReadyToAttempt(open)).toBe(false)

      const done = twoHundred([bench('2026-08-08', 90, 35), bench('2026-08-12', 100, 30)])
      expect(isReached(done)).toBe(true)
    })

    it('stays open on a bodyweight rung that got cleared under it', () => {
      // 100 × 21 settles "bench my bodyweight" and leaves 200 to go — which is
      // the whole reason the rung is there.
      const rows = [bench('2026-08-08', 100, 12), bench('2026-08-12', 100, 21)]
      expect(isReached(benchGoal(rows))).toBe(true)
      expect(isReached(twoHundred(rows))).toBe(false)
    })
  })
})
