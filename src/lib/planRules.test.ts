import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_PLAN, withPlanDefaults, type Plan } from '../config/plan'
import { planFor } from '../config/planTemplates'
import type { WorkoutRow } from '../types'
import { nextStretchUp, routineWeeklyDays } from './dailyRoutine'
import { nextLiftDay } from './liftRotation'
import { performedExercises, REST_RULES, restingFlags } from './performed'
import {
  RULE_SPECS,
  leadSides,
  owedDays,
  pinnedVariant,
  restEnabled,
  rulesOf,
  shownRules,
  withRule,
  type PlanRules,
  type RuleContext,
} from './planRules'
import { applyPlanEdits, SHAPE_FIELDS } from './planTools'
import type { Profile } from './profile'
import { applyRuleEdits, renderRules, rulesToolProperties } from './ruleTools'
import { setActiveRules } from './rulesStore'

// 2026-12-03 is a Thursday; its week starts Monday 2026-11-30.
const TODAY = '2026-12-03'
const OWNER: RuleContext = { plan: DEFAULT_PLAN, profile: null, today: TODAY }

const someone = (extra: Partial<Profile> = {}): Profile => ({
  name: 'sam',
  pillars: ['strength', 'flexibility'],
  weeklyGoals: [],
  calorieGoals: [],
  createdAt: '2026-11-01T00:00:00Z',
  strength: { daysPerWeek: 3, equipment: 'gym' },
  ...extra,
})

const row = (date: string, exercise: string): WorkoutRow => ({
  session_id: `s-${date}`, date, day_type: 'push', exercise, set_number: 1, weight_lbs: null, reps: 10, notes: '', is_historical: false,
})

afterEach(() => setActiveRules(undefined))

describe('the rules table', () => {
  it('has a row for every rule, each with options and something to tell the coach', () => {
    const rules = rulesOf(undefined, OWNER)
    expect(RULE_SPECS.map((s) => s.key).sort()).toEqual(Object.keys(rules).sort())
    for (const spec of RULE_SPECS) {
      expect(spec.options.length, spec.key).toBeGreaterThan(1)
      expect(spec.about, spec.key).not.toBe('')
      // What a rule is set to is always one of the options its control offers.
      expect(spec.options.map((o) => o.value), spec.key).toContain(rules[spec.key])
    }
  })

  it('has a switch for every group a session can rest', () => {
    // A rest rule added to lib/performed with no rule here could only be
    // changed in the code, which is what the table exists to end.
    const allOff = { ...rulesOf(undefined, OWNER), absRest: 'off', neckRest: 'off' } as PlanRules
    for (const rule of REST_RULES) {
      expect(restEnabled(rulesOf(undefined, OWNER))(rule.flag), rule.label).toBe(true)
      expect(restEnabled(allOff)(rule.flag), rule.label).toBe(false)
    }
  })

  it('offers the coach every rule, with the options Settings shows', () => {
    const props = rulesToolProperties()
    for (const spec of RULE_SPECS) {
      expect(props[spec.key].enum, spec.key).toEqual(spec.options.map((o) => o.value))
    }
  })

  it('lets setExercise set every field that shapes what a session holds', () => {
    for (const field of SHAPE_FIELDS) {
      const value = field === 'shortSets' ? 1 : { B: { sets: 2 } }
      const { plan, errors } = applyPlanEdits(DEFAULT_PLAN, [
        { op: 'setExercise', day: 'push', key: 'incline_bench', fields: { [field]: value } },
      ])
      expect(errors, field).toEqual([])
      const edited = plan.push.exercises.find((e) => e.key === 'incline_bench')!
      expect(edited[field], field).not.toEqual(DEFAULT_PLAN.push.exercises.find((e) => e.key === 'incline_bench')![field])
    }
  })
})

describe('rulesOf', () => {
  it('is the shipped behaviour with nothing set', () => {
    expect(rulesOf(undefined, OWNER)).toEqual({
      size: 'short',
      absRest: 'on',
      absFill: 'borrow',
      neckRest: 'on',
      fullBodyHold: 'on',
      variant: 'alternate',
      sideLead: 'alternate',
      coreDays: 3,
      tiltDays: 5,
    })
  })

  it('opens at the size the profile chose until the rule is set', () => {
    const profile = someone({ strength: { daysPerWeek: 3, equipment: 'gym', length: 'full' } })
    const ctx = { ...OWNER, profile }
    expect(rulesOf(undefined, ctx).size).toBe('full')
    expect(rulesOf({ size: 'short' }, ctx).size).toBe('short')
  })

  it('does not hold back the third day of a starter plan, which is not a full body day', () => {
    const plan = planFor({ daysPerWeek: 3, equipment: 'gym' })
    expect(rulesOf(undefined, { plan, profile: someone(), today: TODAY }).fullBodyHold).toBe('off')
  })
})

describe('the pelvic tilt days', () => {
  it('take effect from this week and leave the weeks before as they were', () => {
    const stored = withRule(undefined, 'tiltDays', 3, TODAY)
    expect(stored.dailyDays?.pelvic_tilt).toEqual([{ from: '2026-11-30', days: 3 }])
    expect(owedDays(stored, 'pelvic_tilt', '2026-11-30')).toBe(3)
    expect(owedDays(stored, 'pelvic_tilt', '2026-11-23')).toBe(4)
    expect(rulesOf(stored, OWNER).tiltDays).toBe(3)
  })

  it('replace a number already set this week rather than piling up', () => {
    const stored = withRule(withRule(undefined, 'tiltDays', 3, TODAY), 'tiltDays', 6, '2026-12-05')
    expect(stored.dailyDays?.pelvic_tilt).toEqual([{ from: '2026-11-30', days: 6 }])
  })

  it('reach the week the stretch goal reads, and at none the routine takes turns', () => {
    setActiveRules(withRule(undefined, 'tiltDays', 2, TODAY))
    expect(routineWeeklyDays('pelvic_tilt', '2026-11-30')).toBe(2)
    setActiveRules(withRule(undefined, 'tiltDays', 0, TODAY))
    // Nothing owed: the rotation marks its first routine instead of nothing.
    expect(nextStretchUp(['side_split', 'head_to_toe', 'pelvic_tilt'], [], TODAY)).toBe('side_split')
  })
})

describe('which rules are shown', () => {
  it('shows the owner every rule', () => {
    expect(shownRules(OWNER, rulesOf(undefined, OWNER)).map((s) => s.key)).toEqual(RULE_SPECS.map((s) => s.key))
  })

  it('hides what to do with the abs’ time once the abs no longer rest', () => {
    const rules = rulesOf({ absRest: 'off' }, OWNER)
    expect(shownRules(OWNER, rules).map((s) => s.key)).not.toContain('absFill')
  })

  it('shows someone on a starter plan only the rules their plan has something for', () => {
    const plan = planFor({ daysPerWeek: 3, equipment: 'gym' })
    const ctx = { plan, profile: someone(), today: TODAY }
    const keys = shownRules(ctx, rulesOf(undefined, ctx)).map((s) => s.key)
    expect(keys).not.toContain('variant')
    expect(keys).not.toContain('coreDays')
    expect(keys).not.toContain('tiltDays')
    expect(keys).toContain('fullBodyHold')
  })

  it('names the control after the day it acts on', () => {
    const spec = RULE_SPECS.find((s) => s.key === 'fullBodyHold')!
    expect(spec.label(OWNER)).toBe(`${DEFAULT_PLAN.fullbody.label} is up next`)
  })
})

describe('what the rules do to a session', () => {
  const yesterday = '2026-12-02'
  const abRows = [row(yesterday, 'cable_crunch')]

  it('leaves the abs in the day after ab work when their rest is off', () => {
    const on = rulesOf(undefined, OWNER)
    const off = rulesOf({ absRest: 'off' }, OWNER)
    expect(restingFlags(abRows, DEFAULT_PLAN, TODAY, restEnabled(on))).toEqual({ restAbs: true })
    expect(restingFlags(abRows, DEFAULT_PLAN, TODAY, restEnabled(off))).toEqual({})
  })

  it('spends the abs’ time the way the session pinned', () => {
    const shape = { variant: 'A' as const, length: 'short' as const, restAbs: true }
    const sets = (list: { sets: number }[]) => list.reduce((n, e) => n + e.sets, 0)
    const borrowed = performedExercises(DEFAULT_PLAN.push, shape)
    const shorter = performedExercises(DEFAULT_PLAN.push, { ...shape, restFill: { restAbs: 'none' } })
    expect(sets(shorter)).toBeLessThan(sets(borrowed))
    expect(shorter.some((e) => e.group === 'abs')).toBe(false)
  })

  it('lets full body take its turn the day after a lift when its hold is off', () => {
    const log = [
      { date: '2026-11-20', dayType: 'fullbody' as const },
      { date: '2026-11-25', dayType: 'pull' as const },
      { date: yesterday, dayType: 'push' as const },
    ]
    const order = ['push', 'fullbody', 'pull'] as const
    expect(nextLiftDay(log, TODAY, [...order])).toBe('pull')
    expect(nextLiftDay(log, TODAY, [...order], false)).toBe('fullbody')
  })

  it('runs the named variant and leads with the named side', () => {
    expect(pinnedVariant(rulesOf(undefined, OWNER))).toBeNull()
    expect(pinnedVariant(rulesOf({ variant: 'B' }, OWNER))).toBe('B')
    const turns = { lateral_raise_l: 'right', lateral_raise_r: 'right', neck_l: 'left' } as const
    expect(leadSides(turns, rulesOf(undefined, OWNER))).toBe(turns)
    expect(leadSides(turns, rulesOf({ sideLead: 'left' }, OWNER))).toEqual({
      lateral_raise_l: 'left',
      lateral_raise_r: 'left',
      neck_l: 'left',
    })
  })
})

describe('an exercise’s short count and variants, once set', () => {
  const edit = (plan: Plan) =>
    applyPlanEdits(plan, [
      { op: 'setExercise', day: 'pull', key: 'hammer_curl', fields: { shortSets: 2 } },
      { op: 'setExercise', day: 'push', key: 'flat_bench', fields: { byVariant: { B: { sets: 5, swapWith: null } } } },
    ])

  it('are written as the user’s own', () => {
    const { plan, errors } = edit(DEFAULT_PLAN)
    expect(errors).toEqual([])
    const curl = plan.pull.exercises.find((e) => e.key === 'hammer_curl')!
    expect(curl.shortSets).toBe(2)
    expect(curl.shapeSetByUser).toBe(true)
    const bench = plan.push.exercises.find((e) => e.key === 'flat_bench')!
    expect(bench.byVariant).toEqual({ B: { sets: 5, shortSets: 4 } })
  })

  it('hold through a load of the stored plan, and through a revision bump', () => {
    const { plan } = edit(DEFAULT_PLAN)
    for (const revision of [undefined, 1]) {
      const merged = withPlanDefaults(plan, revision === undefined ? 9999 : revision)
      expect(merged.pull.exercises.find((e) => e.key === 'hammer_curl')!.shortSets, String(revision)).toBe(2)
      expect(merged.push.exercises.find((e) => e.key === 'flat_bench')!.byVariant, String(revision)).toEqual({
        B: { sets: 5, shortSets: 4 },
      })
    }
  })

  it('still follow the shipped plan where nothing was set', () => {
    const stored = JSON.parse(JSON.stringify(DEFAULT_PLAN)) as Plan
    stored.pull.exercises.find((e) => e.key === 'hammer_curl')!.shortSets = 3
    expect(withPlanDefaults(stored, 9999).pull.exercises.find((e) => e.key === 'hammer_curl')!.shortSets).toBe(0)
  })

  it('clear with null, and a variant with nothing left goes', () => {
    const { plan } = applyPlanEdits(DEFAULT_PLAN, [
      { op: 'setExercise', day: 'pull', key: 'hammer_curl', fields: { shortSets: null } },
      { op: 'setExercise', day: 'push', key: 'incline_bench', fields: { byVariant: { B: null } } },
    ])
    expect(plan.pull.exercises.find((e) => e.key === 'hammer_curl')!.shortSets).toBeUndefined()
    expect(plan.push.exercises.find((e) => e.key === 'incline_bench')!.byVariant).toBeUndefined()
  })

  it('refuse a variant on a day that runs none, or a trade with a movement the day lacks', () => {
    const { errors } = applyPlanEdits(DEFAULT_PLAN, [
      { op: 'setExercise', day: 'pull', key: 'hammer_curl', fields: { byVariant: { B: { sets: 2 } } } },
      { op: 'setExercise', day: 'push', key: 'flat_bench', fields: { byVariant: { B: { swapWith: 'nope' } } } },
    ])
    expect(errors).toHaveLength(2)
  })
})

describe('the coach’s rule edits', () => {
  it('store the change and say it the way Settings labels it', () => {
    const res = applyRuleEdits(undefined, { absRest: 'off', size: 'full', tiltDays: '4' }, OWNER)
    expect(res.errors).toEqual([])
    expect(res.applied).toEqual([
      'abs the day after ab work: train',
      'workout size: full',
      'pelvic tilt days a week: 4',
    ])
    expect(rulesOf(res.rules, OWNER)).toMatchObject({ absRest: 'off', size: 'full', tiltDays: 4 })
  })

  it('refuse a rule that is unknown, has no such option, or has nothing to act on', () => {
    const plan = planFor({ daysPerWeek: 3, equipment: 'gym' })
    const ctx = { plan, profile: someone(), today: TODAY }
    const res = applyRuleEdits({ size: 'full' }, { nope: 1, absFill: 'lots', variant: 'B' } as never, ctx)
    expect(res.applied).toEqual([])
    expect(res.errors).toHaveLength(3)
    expect(res.rules).toEqual({ size: 'full' })
  })

  it('tell the coach how each rule stands', () => {
    const lines = renderRules({ sideLead: 'left' }, OWNER)
    expect(lines).toHaveLength(RULE_SPECS.length)
    expect(lines.find((l) => l.startsWith('- sideLead'))).toContain('sideLead = left (alternate | left | right)')
  })
})
