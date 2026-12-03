/**
 * The rules that decide which workout is up and which movements a session
 * holds, as things a person can set.
 *
 * Every one of these began as a constant written for the owner: the abs sit
 * out the day after ab work, full body waits for a day off, the push day's two
 * presses take turns leading, the left and right sides do too. Chase's ruling
 * (2026-12-03): any such rule is set by the person and by the coach, never
 * only by the code. So each rule is a row of {@link RULE_SPECS}, and that one
 * table is what Settings draws its controls from (settings/RulesSection), what
 * the coach's `update_rules` tool takes (lib/ruleTools) and what the coach is
 * told is in force (lib/chatPrompt). A rule added to the table is in all three;
 * `planRules.test.ts` fails on a rule the app applies that isn't in it.
 *
 * What is stored is only what was changed (`Settings.planRules`, synced with
 * the account), so a rule nobody touched keeps following its shipped default.
 *
 * Pure module — no React/DOM.
 */

import type { Side } from '../types'
import { VARIANT_DAY_TYPES, type Plan, type SessionLength, type VariantKey } from '../config/plan'
import { FLEX_ROUTINES, type FlexRoutineKey } from '../config/flexRoutines'
import { addDaysISO, weekStartISO } from './dates'
import { flexSkillsOf } from './flexSkills'
import type { RestFill, RestFlag } from './groupRest'
import { hasPillar, ownerFlavour, type Profile } from './profile'
import { isAbsExercise } from './absRest'
import { isNeckExercise } from './neckRest'
import { WEEKLY_ABS_GOAL } from './weeklyAbs'

export type Turn<T extends string> = 'alternate' | T

export type PlanRules = {
  /** The size a workout opens at (see config/plan.SessionLength). */
  size: SessionLength
  /** Whether the ab block sits out a session started the day after ab work (lib/absRest). */
  absRest: 'on' | 'off'
  /** What a session without its abs does with the time (lib/groupRest.RestFill). */
  absFill: RestFill
  /** The same rest for the neck (lib/neckRest). */
  neckRest: 'on' | 'off'
  /** Whether the full body day is only up next after a day off (lib/liftRotation). */
  fullBodyHold: 'on' | 'off'
  /** Which variant a day with two runs: taking turns, or always one (lib/pushVariant). */
  variant: Turn<VariantKey>
  /** Which side leads a one-side-at-a-time movement (lib/pushSide). */
  sideLead: Turn<Side>
  /** Days of ab work a week the core tile asks for (lib/weeklyAbs). */
  coreDays: number
  /** Days a week the pelvic tilt routine is owed (lib/dailyRoutine). */
  tiltDays: number
}

export type RuleKey = keyof PlanRules

/** A days-a-week number and the Monday it took effect, like a weekly goal. */
export type DatedDays = { from: string; days: number }

/**
 * The rules as kept in Settings: only the ones that were changed. The daily
 * routines' days are a dated history rather than a number, so changing one
 * holds the weeks ahead to it without re-scoring the weeks already lived.
 */
export type StoredRules = Partial<Omit<PlanRules, 'tiltDays'>> & {
  dailyDays?: Partial<Record<FlexRoutineKey, DatedDays[]>>
}

/** What the rules are read against: whose plan it is, and when. */
export type RuleContext = {
  plan: Plan
  profile: Profile | null | undefined
  /** YYYY-MM-DD */
  today: string
}

const TILT: FlexRoutineKey = 'pelvic_tilt'

/** The days `routine` is owed in the week starting `week`: the shipped history, then the person's own. */
export function owedDays(stored: StoredRules | null | undefined, routine: FlexRoutineKey, week: string): number {
  const lastDay = addDaysISO(week, 6)
  let days = 0
  for (const d of FLEX_ROUTINES[routine].weeklyDays ?? []) if (d.from <= lastDay) days = d.days
  for (const d of stored?.dailyDays?.[routine] ?? []) if (d.from <= lastDay) days = d.days
  return days
}

/**
 * Every rule as it stands: what was set, and the shipped behaviour for the
 * rest. Full body is only held back on the shipped plan: a starter plan's
 * third day sits in the same slot and is not a full body day.
 */
export function rulesOf(stored: StoredRules | null | undefined, ctx: RuleContext): PlanRules {
  const s = stored ?? {}
  return {
    size: s.size ?? ctx.profile?.strength?.length ?? 'short',
    absRest: s.absRest ?? 'on',
    absFill: s.absFill ?? 'borrow',
    neckRest: s.neckRest ?? 'on',
    fullBodyHold: s.fullBodyHold ?? (ctx.plan.fullbody?.custom ? 'off' : 'on'),
    variant: s.variant ?? 'alternate',
    sideLead: s.sideLead ?? 'alternate',
    coreDays: s.coreDays ?? WEEKLY_ABS_GOAL,
    tiltDays: owedDays(s, TILT, weekStartISO(ctx.today)),
  }
}

/** `stored` with one rule set. A days-a-week rule takes effect from this week. */
export function withRule<K extends RuleKey>(
  stored: StoredRules | null | undefined,
  key: K,
  value: PlanRules[K],
  today: string,
): StoredRules {
  const s = stored ?? {}
  if (key !== 'tiltDays') return { ...s, [key]: value }
  const from = weekStartISO(today)
  const history = (s.dailyDays?.[TILT] ?? []).filter((d) => d.from < from)
  return { ...s, dailyDays: { ...s.dailyDays, [TILT]: [...history, { from, days: value as number }] } }
}

export type RuleOption = { value: string | number; label: string }

export type RuleSpec = {
  key: RuleKey
  /** The control's label in Settings, and the rule's name on a proposal. */
  label: (ctx: RuleContext) => string
  options: RuleOption[]
  /** What the rule does, for the coach. */
  about: string
  /** Whether this person's plan has anything for the rule to act on. */
  applies: (ctx: RuleContext, rules: PlanRules) => boolean
}

const anyExercise = (plan: Plan, test: (e: Plan['push']['exercises'][number]) => boolean): boolean =>
  Object.values(plan).some((day) => day.exercises.some(test))

const liftDayCount = (plan: Plan): number => Object.values(plan).filter((d) => d.exercises.length > 0).length

const lifts = (ctx: RuleContext): boolean => hasPillar(ctx.profile, 'strength')

/** Whether any day is shorter in its short form (kept here to stay clear of lib/sessionLength's imports). */
const hasShortDay = (plan: Plan): boolean =>
  anyExercise(plan, (e) => {
    const counts = [e.shortSets, e.byVariant?.A?.shortSets, e.byVariant?.B?.shortSets]
    return counts.some((n) => n != null && n < e.sets)
  })

/** The days that run two variants, by label. */
function variantDayLabel(plan: Plan): string {
  const days = VARIANT_DAY_TYPES.filter((t) => plan[t]?.exercises.some((e) => e.byVariant))
  return days.map((t) => plan[t].label).join(', ')
}

const DAYS_A_WEEK: RuleOption[] = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: n, label: String(n) }))

const REST_OPTIONS: RuleOption[] = [
  { value: 'on', label: 'rest' },
  { value: 'off', label: 'train' },
]

/** Every rule, in the order Settings lists them. */
export const RULE_SPECS: readonly RuleSpec[] = [
  {
    key: 'size',
    label: () => 'workout size',
    options: [
      { value: 'short', label: 'short' },
      { value: 'full', label: 'full' },
    ],
    about:
      'the form a lift workout opens in: short runs each exercise at its short-form sets and leaves out the full-only ones, and can be opened up to the full day mid-workout',
    applies: (ctx) => lifts(ctx) && hasShortDay(ctx.plan),
  },
  {
    key: 'absRest',
    label: () => 'abs the day after ab work',
    options: REST_OPTIONS,
    about:
      'rest leaves the ab exercises (group abs or core) out of a workout started the day after any ab work, or later the same day; they can be brought back from the workout menu',
    applies: (ctx) => lifts(ctx) && anyExercise(ctx.plan, isAbsExercise),
  },
  {
    key: 'absFill',
    label: () => 'when abs rest',
    options: [
      { value: 'borrow', label: 'more exercises' },
      { value: 'sets', label: 'more sets' },
      { value: 'none', label: 'shorter workout' },
    ],
    about:
      'what a workout without its abs does with the time: borrow brings in the full-only exercises and then adds sets, sets only adds a set or two to what is already there, none leaves the workout shorter',
    applies: (ctx, rules) => lifts(ctx) && rules.absRest === 'on' && anyExercise(ctx.plan, isAbsExercise),
  },
  {
    key: 'neckRest',
    label: () => 'neck the day after neck work',
    options: REST_OPTIONS,
    about: 'rest leaves the neck exercises out of a workout started the day after neck work, or later the same day',
    applies: (ctx) => lifts(ctx) && anyExercise(ctx.plan, isNeckExercise),
  },
  {
    key: 'fullBodyHold',
    label: (ctx) => `${ctx.plan.fullbody.label} is up next`,
    options: [
      { value: 'on', label: 'after a day off' },
      { value: 'off', label: 'any day' },
    ],
    about:
      'the lift days take turns, longest-waiting first; on, the fullbody day is only marked up next when nothing was lifted yesterday or today, and its turn waits until then',
    applies: (ctx) => lifts(ctx) && ctx.plan.fullbody.exercises.length > 0 && liftDayCount(ctx.plan) > 1,
  },
  {
    key: 'variant',
    label: (ctx) => `${variantDayLabel(ctx.plan)} variant`,
    options: [
      { value: 'alternate', label: 'take turns' },
      { value: 'A', label: 'A' },
      { value: 'B', label: 'B' },
    ],
    about:
      'a day with A and B variants (different sets and exercise order, marked on its exercises) runs whichever it did not run last, or always the one named',
    applies: (ctx) => lifts(ctx) && variantDayLabel(ctx.plan) !== '',
  },
  {
    key: 'sideLead',
    label: () => 'side that goes first',
    options: [
      { value: 'alternate', label: 'take turns' },
      { value: 'left', label: 'left' },
      { value: 'right', label: 'right' },
    ],
    about:
      'which side leads an exercise trained one side at a time: whichever did not lead it last time, or always the one named',
    applies: (ctx) => lifts(ctx) && anyExercise(ctx.plan, (e) => !!e.side),
  },
  {
    key: 'coreDays',
    label: () => 'core days a week',
    options: DAYS_A_WEEK,
    about: 'how many days of ab work a week the core tile on Today asks for before it stops being marked up next',
    applies: (ctx) => ownerFlavour(ctx.profile),
  },
  {
    key: 'tiltDays',
    label: () => 'pelvic tilt days a week',
    options: DAYS_A_WEEK,
    about:
      'how many days a week the pelvic tilt routine is owed: it is the stretch marked up next until today\'s is done, and the week\'s stretch goal is at least this; 0 puts it in turn with the other routines',
    applies: (ctx) => hasPillar(ctx.profile, 'flexibility') && flexSkillsOf(ctx.profile).includes(TILT),
  },
]

/** The rules this person's plan gives something to act on, in order. */
export function shownRules(ctx: RuleContext, rules: PlanRules): RuleSpec[] {
  return RULE_SPECS.filter((spec) => spec.applies(ctx, rules))
}

/** The label of the option a rule is set to. */
export function ruleValueLabel(spec: RuleSpec, value: string | number): string {
  return spec.options.find((o) => o.value === value)?.label ?? String(value)
}

/** The rest rules a session started now leaves on, by the flag each pins. */
export function restEnabled(rules: PlanRules): (flag: RestFlag) => boolean {
  return (flag) => (flag === 'restAbs' ? rules.absRest === 'on' : rules.neckRest === 'on')
}

/** The variant a day runs when it isn't taking turns, or null to take the turn. */
export function pinnedVariant(rules: PlanRules): VariantKey | null {
  return rules.variant === 'alternate' ? null : rules.variant
}

/** `turns`, each pair's side by turn, with the one side leading every pair when one is named. */
export function leadSides(turns: Record<string, Side>, rules: PlanRules): Record<string, Side> {
  if (rules.sideLead === 'alternate') return turns
  const side = rules.sideLead
  return Object.fromEntries(Object.keys(turns).map((key) => [key, side]))
}
