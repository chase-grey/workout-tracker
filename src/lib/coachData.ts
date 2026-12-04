import type { BodyWeightEntry, WorkoutRow } from '../types'
import { exerciseName } from '../config/plan'
import type { MeasurementEntry } from './bodyComp'
import { calorieGoalOn, type CalorieEntry } from './calories'
import type { CardioEntry } from './cardio'
import type { SessionDuration } from './estimate'
import type { FlexEntry } from './flex'
import type { LockedProjections } from './goalLock'
import { hasPillar, type Pillar, type Profile } from './profile'
import type { WeekResult } from './weeklyStreak'

/**
 * Everything the app keeps about the person, for the coach to read on demand.
 *
 * The coach's prompt carries the last ninety days of lifting and weigh-ins and
 * nothing else, and for months it answered "I don't have that" about things
 * logged every day. Chase, 2026-12-04: "the coach should have the tools to go
 * get any data on the app, including calories eaten and stretch log and
 * anything else i'm logging". So every log is a row of COACH_DATA, the coach's
 * `get_data` tool takes any of them over any dates, and
 * `coachData.test.ts` fails when the app starts storing a log that is not
 * here.
 */
export type CoachLogs = {
  workouts: WorkoutRow[]
  bodyWeights: BodyWeightEntry[]
  measurements: MeasurementEntry[]
  calorieEntries: CalorieEntry[]
  flexEntries: FlexEntry[]
  cardioEntries: CardioEntry[]
  durations: SessionDuration[]
  streakHistory: WeekResult[]
  lockedGoals: LockedProjections | undefined
}

type Row = { date: string } & Record<string, unknown>

type DataSpec = {
  /** What the coach is told this holds. */
  about: string
  /** The pillar this belongs to; someone who does not track it is not offered it. */
  pillar?: Pillar
  /** The `storage.load*` caches this reads, by the name after `load`. */
  stores: string[]
  rows: (logs: CoachLogs) => Row[]
}

/** One line per date and exercise: "bench press 185x6, 185x5 [knee]". */
function workoutRows(rows: WorkoutRow[]): Row[] {
  const byDay = new Map<string, { day: string; lifts: Map<string, WorkoutRow[]> }>()
  for (const r of rows) {
    const day = byDay.get(r.date) ?? { day: r.day_type, lifts: new Map<string, WorkoutRow[]>() }
    byDay.set(r.date, day)
    day.lifts.set(r.exercise, [...(day.lifts.get(r.exercise) ?? []), r])
  }
  return [...byDay].map(([date, d]) => ({
    date,
    day: d.day,
    sets: [...d.lifts]
      .map(([key, sets]) => {
        const ordered = [...sets].sort((a, b) => a.set_number - b.set_number)
        const notes = [...new Set(ordered.map((s) => s.notes).filter(Boolean))]
        const said = notes.length > 0 ? ` [${notes.join('; ')}]` : ''
        return `${exerciseName(key)} ${ordered.map((s) => `${s.weight_lbs ?? 'BW'}x${s.reps}`).join(', ')}${said}`
      })
      .join('; '),
  }))
}

export const COACH_DATA = {
  workouts: {
    about: 'every set of every lift ever logged, weight x reps, with any note or discomfort flag',
    pillar: 'strength',
    stores: ['Workouts'],
    rows: (l) => workoutRows(l.workouts),
  },
  body_weight: {
    about: 'every weigh-in, in lbs',
    stores: ['BodyWeights'],
    rows: (l) => l.bodyWeights.map((e) => ({ ...e })),
  },
  measurements: {
    about: 'body fat %, waist and neck in inches, how visible the abs were, and any note',
    stores: ['Measurements'],
    rows: (l) => l.measurements.map((e) => ({ ...e })),
  },
  calories: {
    about:
      'calories eaten each day with protein, carbs and fat in grams, each helping and when it was logged, and the calorie goal that day',
    pillar: 'diet',
    stores: ['Calories'],
    rows: (l) => l.calorieEntries.map((e) => ({ ...e, goal: calorieGoalOn(e.date) })),
  },
  stretch_log: {
    about:
      'each day stretched: the routines completed and every angle measured in degrees (side split, tailor’s, toe touch, leg lift, pelvic tilt; cold is before the routine, warm after)',
    pillar: 'flexibility',
    stores: ['Flex'],
    rows: (l) => l.flexEntries.map((e) => ({ ...e })),
  },
  cardio: {
    about: 'each cardio session: kind, minutes and miles',
    pillar: 'cardio',
    stores: ['Cardio'],
    rows: (l) => l.cardioEntries.map(({ id: _id, ...e }) => e),
  },
  session_lengths: {
    about: 'how long each workout and stretch session took, in seconds, and how much of it was rest',
    stores: ['Durations'],
    rows: (l) => l.durations.map((e) => ({ ...e })),
  },
  weekly_goals: {
    about:
      'each week (by its Monday): what was done toward each weekly goal, the goals that week was held to, and whether it kept the streak',
    stores: [],
    rows: (l) => l.streakHistory.map(({ week, ...rest }) => ({ date: week, ...rest })),
  },
  committed_goals: {
    about: 'the long-run goals committed to a date: start, target, the date, and the pace a week it asks for',
    stores: [],
    rows: (l) => Object.values(l.lockedGoals ?? {}).map(({ lockedAt, ...rest }) => ({ date: lockedAt.slice(0, 10), ...rest })),
  },
} satisfies Record<string, DataSpec>

export type CoachDataKind = keyof typeof COACH_DATA
export const COACH_DATA_KINDS = Object.keys(COACH_DATA) as CoachDataKind[]

/** The most one answer carries; a longer history keeps its newest rows. */
export const DATA_MAX_CHARS = 40_000

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function show(value: unknown): string {
  // A clock's seconds come with a dozen decimals; one is plenty to read.
  if (typeof value === 'number') return String(Math.round(value * 10) / 10)
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

/** A row on one line, without the fields that hold nothing. */
function line(row: Row): string {
  const { date, ...rest } = row
  const facts = Object.entries(rest)
    .filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && v.length === 0))
    .map(([k, v]) => `${k}=${show(v)}`)
  return `${date}: ${facts.join(', ')}`
}

/**
 * What `get_data` answers with: the rows of one log between two dates, oldest
 * first, one to a line. Never throws; a kind it does not know comes back as a
 * list of the ones it does.
 */
export function coachData(
  kind: string,
  range: { from?: string; to?: string },
  logs: CoachLogs,
  maxChars: number = DATA_MAX_CHARS,
): string {
  const spec = (COACH_DATA as Record<string, DataSpec>)[kind]
  if (!spec) return `no such data: ${kind}. The kinds are ${COACH_DATA_KINDS.join(', ')}.`
  return coachDataFromLines(kind, range, coachDataLines(kind as CoachDataKind, logs), maxChars)
}

/** One row of a log as it is handed to the coach: its date, and the whole row on a line. */
export type DataLine = { date: string; line: string }

/** Every row of one log, written out. */
export function coachDataLines(kind: CoachDataKind, logs: CoachLogs): DataLine[] {
  return (COACH_DATA[kind] as DataSpec).rows(logs).map((r) => ({ date: r.date, line: line(r) }))
}

/**
 * Every log this person can be offered, written out: what the backend answers
 * `get_data` from when it finishes an answer the phone was put away on
 * (`coachDataAnswer` in SimpleBackend.gs, which says the same words as
 * `coachDataFromLines` below).
 */
export function coachDataPack(profile: Profile | null | undefined, logs: CoachLogs): Record<string, DataLine[]> {
  return Object.fromEntries(coachDataKinds(profile).map((k) => [k, coachDataLines(k, logs)]))
}

/** The answer for one log between two dates, from its rows already written out. */
export function coachDataFromLines(
  kind: string,
  range: { from?: string; to?: string },
  all: DataLine[],
  maxChars: number = DATA_MAX_CHARS,
): string {
  const from = range.from && ISO_DATE.test(range.from) ? range.from : undefined
  const to = range.to && ISO_DATE.test(range.to) ? range.to : undefined
  const rows = all
    .filter((r) => (!from || r.date >= from) && (!to || r.date <= to))
    .sort((a, b) => a.date.localeCompare(b.date))
  const span = from || to ? ` from ${from ?? 'the start'} to ${to ?? 'today'}` : ''
  if (rows.length === 0) return `${kind}${span}: nothing logged.`

  const lines = rows.map((r) => r.line)
  let kept = lines.length
  let chars = 0
  while (kept > 0 && chars + lines[kept - 1].length + 1 <= maxChars) {
    chars += lines[kept - 1].length + 1
    kept--
  }
  // The newest row always goes, however long it is.
  const first = Math.min(kept, lines.length - 1)
  const cut =
    first > 0
      ? [`(${first} older rows left out to keep this short; ask again with to=${rows[first - 1].date} for them)`]
      : []
  return [`${kind}${span}, ${rows.length} rows, oldest first:`, ...cut, ...lines.slice(first)].join('\n')
}

/** The kinds this person can be offered: all but those of a pillar they do not track. */
export function coachDataKinds(profile: Profile | null | undefined): CoachDataKind[] {
  return COACH_DATA_KINDS.filter((k) => {
    const pillar = (COACH_DATA[k] as DataSpec).pillar
    return !pillar || hasPillar(profile, pillar)
  })
}

/** The lines of the coach's prompt that say what can be fetched. */
export function describeCoachData(profile: Profile | null | undefined): string[] {
  return coachDataKinds(profile).map((k) => `- ${k}: ${COACH_DATA[k].about}`)
}
