import { quarterlyRule } from './quarterly'
import type { BodyWeightEntry, DayType, StreakState, WorkoutRow } from '../types'
import { DAY_TYPES, DUMBBELL_MAX_LBS, exerciseName, repRangeLabel, type Plan } from '../config/plan'
import { planFor } from '../config/planTemplates'
import { toISODate, parseISODate } from './dates'
import { parseDiscomfort } from './discomfort'
import { calorieGoalOn } from './calories'
import { currentWeeklyGoals } from './weeklyStreak'
import { bodyFacts, cardioWeeks, recentCardio, strengthFacts } from './contextPack'
import {
  DIET_LABELS,
  hasPillar,
  ownerFlavour,
  readsBodyFat,
  weighsIn,
  type Profile,
} from './profile'
import type { CardioEntry } from './cardio'
import { circuitRounds, circuitTitle, dayEntries, roundsLabel } from './circuitEntry'
import { describeCardioPlan, planActive, type CardioPlan } from './cardioPlan'
import type { StoredRules } from './planRules'
import { renderRules } from './ruleTools'
import { bodyFatSeries, type MeasurementEntry } from './bodyComp'
import { describeCoachData } from './coachData'

/** Format one set as "weightxreps" (e.g. "135x8"), or "BWxreps" when weight is blank. */
function formatSet(row: WorkoutRow): string {
  const weight = row.weight_lbs == null ? 'BW' : String(row.weight_lbs)
  return `${weight}x${row.reps}`
}

/**
 * Render the user's live plan as a compact text block. A day with no exercises
 * (the third slot of a two-day week) is skipped.
 */
function renderPlan(plan: Plan, owner: boolean): string {
  const lines: string[] = []
  for (const dayType of DAY_TYPES) {
    const day = plan[dayType]
    if (!day || day.exercises.length === 0) continue
    lines.push(`${day.label} (${day.type}):`)
    // A circuit is one block of the day, headed as one with its stations under it,
    // rather than four exercises that happen to share a tag.
    const circuitOf = new Map<string, string>()
    for (const entry of dayEntries(day.exercises)) {
      if (entry.kind !== 'circuit') continue
      const rounds = circuitRounds(entry.stations.map((e) => e.sets))
      circuitOf.set(
        entry.stations[0].key,
        `  - ${circuitTitle(entry.stations)}: ${roundsLabel(rounds)}, its stations in the order each round runs them:`,
      )
      for (const e of entry.stations) if (!circuitOf.has(e.key)) circuitOf.set(e.key, '')
    }
    for (const ex of day.exercises) {
      const head = circuitOf.get(ex.key)
      if (head) lines.push(head)
      const indent = head == null ? '  ' : '    '
      const optional = ex.optional ? ' [optional]' : ''
      // Exercises sharing a load are prescribed one weight between them, so the
      // coach shouldn't propose a number for either of them alone.
      const shared = ex.sharedLoad ? ` [shares one weight with the other ${ex.sharedLoad} move]` : ''
      // A dumbbell in each hand: the logged number is the pair's total, so the
      // smallest change is 10 lbs. The coach talks in these numbers and can add
      // exercises, so the rule belongs where it can read it.
      // The rack also ends, and the coach has to know where: a weight it can't
      // actually hand you is worse than no suggestion (see DUMBBELL_MAX_LBS).
      // That ceiling is the owner's gym's; anyone else's rack is unknown.
      // A max or a step set on the exercise in the plan editor is read as it is.
      const pairCap = ex.weightCapLbs ?? (owner ? DUMBBELL_MAX_LBS * 2 : undefined)
      const pairStep = ex.increment ?? 10
      const paired = ex.dumbbellPair
        ? pairCap != null
          ? ` [a dumbbell in each hand, so the weight logged is the pair total and only moves in ${pairStep}s; the heaviest dumbbell is ${pairCap / 2} lbs, so never suggest more than ${pairCap} total — at ${pairCap} it progresses by reps only]`
          : ` [a dumbbell in each hand, so the weight logged is the pair total and only moves in ${pairStep}s]`
        : ''
      // Circuit stations rotate rather than running their sets back to back, and
      // each one sets the rest that follows it, so both belong on the line.
      const circuit = ex.circuit
        ? ` [circuit ${ex.circuit}${ex.circuitRestSec == null ? '' : `, ${ex.circuitRestSec}s rest after each of its sets`}${ex.circuitRoundRestSec == null ? '' : `, ${ex.circuitRoundRestSec}s rest after each full round of it`}]`
        : ''
      // A timed hold logs seconds in the same field a lift logs reps, so the range
      // is a range of seconds. Said outright, or the coach reads a 30-second plank
      // as thirty repetitions of something.
      const unit = ex.timed ? 'second hold' : 'reps'
      // A movement that can't be loaded reads as an open-ended `15+`, which the
      // coach would otherwise answer with a weight to add. There is no weight to
      // add: more of them is the only progression it has.
      const ladder = ex.repLadder ? ' [takes no weight — it progresses by reps alone, with no top]' : ''
      // A numbered stack logs the pin's setting, not a weight. Without the note the
      // coach reads a 12 as twelve pounds and suggests a 2.5-lb jump, or a 20 that
      // the machine hasn't got.
      // The step and the top are whatever the plan says, since either can be set
      // per exercise in the plan editor.
      const stack = ex.stackSetting
        ? ex.weightCapLbs != null
          ? ` [the number logged is a stack setting from 1 to ${ex.weightCapLbs}, not lbs — go up by ${ex.increment ?? 1} at a time and never suggest more than ${ex.weightCapLbs}; at ${ex.weightCapLbs} it progresses by reps only]`
          : ` [the number logged is a stack setting, not lbs — go up by ${ex.increment ?? 1} at a time]`
        : ex.weightCapLbs != null && !ex.dumbbellPair
          ? ` [${ex.weightCapLbs} lbs is the heaviest available — never suggest more; at ${ex.weightCapLbs} it progresses by reps only]`
          : ''
      // Every day opens in a short form built to fit inside an hour, and can be
      // opened up to the whole day mid-workout (see SessionLength). The coach
      // reads logs with fewer sets than the day lists, and shouldn't call them
      // a day cut short.
      const short =
        ex.shortSets == null
          ? ''
          : ex.shortSets <= 0
            ? ' [full-length day only — left out of the short form]'
            : ` [${ex.shortSets} sets in the short form]`
      // A day that runs two variants changes some exercises between them: said
      // per exercise, or the coach reads a B day's four sets of flat bench as a
      // departure from the three the plan lists.
      const variant = (['A', 'B'] as const)
        .flatMap((v) => {
          const o = ex.byVariant?.[v]
          if (!o) return []
          const parts = [
            ...(o.sets != null ? [`${o.sets} sets`] : []),
            ...(o.shortSets != null ? [`${o.shortSets} in the short form`] : []),
            ...(o.swapWith ? [`trades places with ${exerciseName(o.swapWith)}`] : []),
          ]
          return parts.length ? [` [variant ${v}: ${parts.join(', ')}]`] : []
        })
        .join('')
      lines.push(
        `${indent}- ${ex.name}: ${ex.sets} x ${repRangeLabel(ex)} ${unit}, ${ex.restSec}s rest${optional}${shared}${paired}${circuit}${ladder}${stack}${short}${variant}`,
      )
    }
  }
  return lines.join('\n')
}

/**
 * Render workouts within the window, grouped by date then exercise, e.g.:
 * "2026-05-01 [push]: Incline Barbell Press 135x8, 140x6; Cable Crunch 80x10, 80x10"
 */
function renderWorkouts(rows: WorkoutRow[]): string {
  if (rows.length === 0) return '(no workouts logged in this window)'

  // Group by date, preserving a stable day_type per date and exercise ordering.
  const byDate = new Map<string, { dayType: DayType; exercises: Map<string, WorkoutRow[]> }>()
  for (const row of rows) {
    let entry = byDate.get(row.date)
    if (!entry) {
      entry = { dayType: row.day_type, exercises: new Map() }
      byDate.set(row.date, entry)
    }
    const list = entry.exercises.get(row.exercise) ?? []
    list.push(row)
    entry.exercises.set(row.exercise, list)
  }

  const dates = [...byDate.keys()].sort()
  const lines: string[] = []
  for (const date of dates) {
    const entry = byDate.get(date)!
    const parts: string[] = []
    for (const [exercise, sets] of entry.exercises) {
      const ordered = [...sets].sort((a, b) => a.set_number - b.set_number)
      // A discomfort flag sits on the exercise log, so every set row of that
      // exercise carries it — read as one note for the movement, not per set.
      const spots: string[] = []
      for (const row of ordered) {
        for (const spot of parseDiscomfort(row.notes)) if (!spots.includes(spot)) spots.push(spot)
      }
      const flagged = spots.length > 0 ? ` [discomfort: ${spots.join(', ')}]` : ''
      parts.push(`${exerciseName(exercise)} ${ordered.map(formatSet).join(', ')}${flagged}`)
    }
    lines.push(`${date} [${entry.dayType}]: ${parts.join('; ')}`)
  }
  return lines.join('\n')
}

/**
 * The optional tool sets the coach is given, switched from the chat UI.
 *
 * A tool set costs its schemas and its share of these instructions on every
 * send, used or not, so the ones that only matter now and then are left out
 * until they're switched on.
 */
export type CoachSkills = {
  /** update_plan and update_flex_routine. Off by default — the plan rarely changes. */
  planEdits: boolean
  /**
   * report_issue for the owner, send_feedback for everyone else (see
   * reportToolName). Off by default, like the plan tools: a report is an
   * occasional thing, and with the tool on its belt the coach reaches for it
   * unasked. With it off the prompt names the button that turns it on.
   */
  issues: boolean
}

/**
 * The tool that carries an app report to the developer. The owner's files a
 * GitHub issue the auto-fixer picks up; anyone else's is saved as a row in the
 * owner's feedback tab instead (lib/coachFeedback), since only the owner holds
 * the issue token and only the owner's reports should start a fix on their own.
 */
export function reportToolName(owner: boolean): 'report_issue' | 'send_feedback' {
  return owner ? 'report_issue' : 'send_feedback'
}

/** The chat switch that turns the report tool on and off. */
export function reportToggleLabel(owner: boolean): string {
  return owner ? 'report issues' : 'send feedback'
}

/**
 * How the coach answers once a report is filed or sent (issue #79). It used to
 * restate the request in bullets, list what was left open, suggest things and
 * comment on the data, a screenful for what is a receipt. Shared by the prompt
 * and the tool's own description so the two never say different things.
 */
export function filedReplyRule(owner: boolean): string {
  const receipt = owner
    ? 'the issue number (as #N, linked when you have its url)'
    : 'that it was sent'
  return `After ${reportToolName(owner)} succeeds, the whole reply is a short confirmation: ${receipt} and at most one line on what it asks for. Do not restate the request in bullets, list open questions or assumptions, suggest anything, or comment on their data; anything left open or assumed belongs in the report's body, not the reply. If the same message also asked something else, answer that on its own, just as briefly.`
}

/** Join a list as "a, b and c". */
function andList(items: string[]): string {
  if (items.length < 2) return items[0] ?? ''
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

/**
 * The paragraphs about whichever tools this conversation was actually given.
 *
 * A switched-off tool set is named as switched off rather than passed over in
 * silence: with no update_plan to hand the coach reaches for the nearest thing
 * still on its belt, so a request it can no longer serve has to come back as
 * "that button is off", never as a near-miss from another tool.
 */
function renderTools(skills: CoachSkills, owner: boolean, profile: Profile | null | undefined): string[] {
  const uses: string[] = []
  if (skills.planEdits) {
    uses.push(
      'update_plan to edit the workout plan',
      'update_flex_routine to edit either of the two stretch routines',
      'update_rules to change the rules the app applies when it picks a workout and decides what is in it',
    )
  }
  uses.push(
    'flag_discomfort to note that a joint felt off during a logged exercise',
    'get_data to read anything the user has logged that is not already below',
  )
  const report = reportToolName(owner)
  if (skills.issues) {
    uses.push(
      owner
        ? 'report_issue to file a bug or feature request about the app as a GitHub issue (call it whenever the user reports a problem or asks to file something, including test reports, then confirm the issue number back to them)'
        : 'send_feedback to pass a bug report or feature request about the app on to its developer (call it whenever the user reports a problem or asks for a change to the app, then tell them it was sent — there is no issue number or link to give)',
    )
  }

  const lines = [
    `You have tools that act on the app itself, and you are authorized to use them whenever the user asks — never claim you lack permission or the ability. Use ${andList(uses)}.`,
    ``,
  ]
  if (skills.issues) lines.push(filedReplyRule(owner), ``)
  // The owner's only: the quarterly is his list, and only his reports reach the fixer that writes to it.
  if (skills.issues && owner) lines.push(quarterlyRule, ``)

  if (skills.planEdits) {
    const elsewhere = skills.issues
      ? `When the user asks for one of those, call ${report} so it reaches the developer — never approximate it with a plan or stretch-routine edit. Adding a goal is not adding an exercise: if you cannot do exactly what was asked, pass it on rather than doing something adjacent.`
      : 'When the user asks for one of those, say plainly that it needs the developer — never approximate it with a plan or stretch-routine edit. Adding a goal is not adding an exercise: if you cannot do exactly what was asked, say so rather than doing something adjacent.'
    lines.push(
      `Each editing tool changes only the thing it names, and nothing else in the app is editable from this chat. Goals and their target angles or weights, charts, streaks, screens, and app behaviour all live in the code. ${elsewhere}`,
      ``,
      `The rules under "Rules the app applies" below are the exception to app behaviour living in the code: each is a setting, changed with update_rules (or by the user in Settings, under workouts). How many sets an exercise gets on a short day, whether it is on the short day at all, and what a day's A or B variant changes about it are fields of the exercise, changed with update_plan's setExercise (shortSets, byVariant). A request like "stop skipping my abs", "always start me on the full workout" or "leave the curls out of the short day" is one of these, not something for the developer.`,
      ``,
      ...(owner
        ? [
            `A movement done with a dumbbell in each hand logs the pair's total, so its weight step is 10 lbs and never 5: the rack moves in 5s and both hands change at once. The heaviest dumbbell available is ${DUMBBELL_MAX_LBS} lbs, so no paired movement can ever be given more than ${DUMBBELL_MAX_LBS * 2} lbs total — never suggest more; once a lift is there, the only way up is reps, and a strength goal on it is reached by reps at that weight rather than by a heavier single. Give any such exercise you add \`increment: 10\` and \`weightCapLbs: ${DUMBBELL_MAX_LBS * 2}\`, and never talk about a 5-lb jump on one of the paired movements marked in the plan below.`,
            ``,
            `The cable pulldown machine's stack is numbered 1 to 15 rather than weighed. Every movement marked as a stack setting in the plan below logs that number, not pounds: talk about it as a setting, move it one at a time, and never suggest a setting above 15 — once a lift is at 15 the only way up is reps. Give any exercise you add on that machine \`increment: 1\`.`,
            ``,
          ]
        : [
            `A movement done with a dumbbell in each hand logs the pair's total, so its weight step is 10 lbs and never 5: both hands change at once. Give any such exercise you add \`increment: 10\`. A movement marked as a stack setting in the plan below logs a pin position, not pounds: talk about it as a setting and move it one at a time.`,
            ``,
          ]),
    )
  } else {
    lines.push(
      'Plan editing is switched off in this conversation. You cannot change the workout plan, the stretch routines or the rules the app applies, and must not describe a change to any of them as made or proposed. If the user asks for one, tell them to turn on the "edit plan" button above the message box and ask again.',
      ``,
    )
  }

  if (!skills.issues) {
    lines.push(
      `Issue filing is switched off in this conversation, so nothing about the app itself can be written up from here. If the user reports a problem with the app or asks for a change the code would have to make, tell them to turn on the "${reportToggleLabel(owner)}" button above the message box.`,
      ``,
    )
  }

  lines.push(
    'What is below is only the last 90 days of lifting, weigh-ins and body fat. Everything else the user logs, and anything older, is one get_data call away:',
    ...describeCoachData(profile),
    'Call it before answering a question that turns on any of these, as many times as the answer needs, and never say you do not have something on this list.',
    ``,
  )

  const proposing = [
    ...(skills.planEdits ? ['update_plan', 'update_flex_routine', 'update_rules'] : []),
    'flag_discomfort',
  ]
  lines.push(
    `Calling ${andList(proposing)} only proposes a change. The user has to approve it in the app before anything is saved, so say what you have proposed and that it is waiting on them — never report an edit as done.`,
    ``,
  )

  const noEdit = skills.planEdits
    ? 'Never propose a plan edit off one, and do not'
    : 'Do not'
  lines.push(
    `Pain or discomfort is not a request to change the program. ${noEdit} advise dropping the weight or dropping the movement unless the user asks you what to change — a twinge is a data point, and deciding what it means about a lift is theirs (or a physio's) to make. Record it with flag_discomfort instead, against the movement and the session it happened in, so a repeat on the same lift shows up beside it next time. Do that even when they mention it long after the workout, which is when it usually surfaces: there is no control in the app for it, so this tool is the only way one gets recorded at all. A flag already on a logged session appears as \`[discomfort: knee]\` next to that exercise below. If the same spot keeps coming up on the same lift, say so plainly — that pattern is worth naming.`,
    ``,
  )

  return lines
}

/** Render body-weight entries within the window as a "date: weight" list. */
function renderBodyWeights(entries: BodyWeightEntry[]): string {
  if (entries.length === 0) return '(no body weight entries in this window)'
  return [...entries]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((e) => `${e.date}: ${e.weightLbs} lbs`)
    .join('\n')
}

/**
 * Render body fat readings within the window as a "date: N%" list. Readings
 * are sparse (a scale or a DEXA now and then), so with none in the window the
 * newest older one is still named rather than leaving the coach to say it has
 * no body fat data at all (issue #57).
 */
function renderBodyFat(entries: MeasurementEntry[], inWindow: (date: string) => boolean): string {
  const series = bodyFatSeries(entries)
  if (series.length === 0) return '(no body fat readings logged)'
  const recent = series.filter((p) => inWindow(p.date))
  if (recent.length === 0) {
    const last = series[series.length - 1]
    return `(none in this window; the latest reading was ${last.value}% on ${last.date})`
  }
  return recent.map((p) => `${p.date}: ${p.value}%`).join('\n')
}

/** The "about this person" block, for anyone who isn't the owner. */
function renderAboutPerson(profile: Profile, today: Date, heightIn: number | undefined): string[] {
  const lines = [`## About this person`]
  if (profile.name.trim()) lines.push(`Name: ${profile.name.trim()}`)
  lines.push(`Tracks: ${profile.pillars.join(', ') || 'nothing yet'}`)
  const body = bodyFacts(profile, today, heightIn)
  if (body.length > 0) lines.push(`Body: ${body.join(', ')}`)
  if (hasPillar(profile, 'diet')) {
    const diet: string[] = []
    if (profile.dietDirection) diet.push(`wants to ${DIET_LABELS[profile.dietDirection]}`)
    const kcal = calorieGoalOn(toISODate(today))
    if (kcal > 0) diet.push(`calorie target ${kcal} a day`)
    if (diet.length > 0) lines.push(`Diet: ${diet.join(', ')}`)
  }
  if (profile.targetWeightLbs && weighsIn(profile)) lines.push(`Target weight: ${profile.targetWeightLbs} lbs`)
  // So the coach doesn't ask for a weigh-in or a body fat reading they can't take.
  lines.push(
    `Measures: ${weighsIn(profile) ? 'has a scale' : 'no scale'}, ${readsBodyFat(profile) ? 'can read body fat %' : 'no way to read body fat %'}`,
  )
  if (hasPillar(profile, 'strength') && profile.strength) {
    lines.push(`Strength: ${strengthFacts(profile.strength)}`)
  }
  return lines
}

/**
 * The owner's own body facts. What "about this person" tells the coach of anyone else is said for him
 * by the plan and the logs, but nothing else carries how tall he is, and the
 * coach told him it had no height to go on (2026-12-04).
 */
function renderOwnerBody(profile: Profile | null | undefined, today: Date, heightIn: number | undefined): string[] {
  const body = bodyFacts(profile, today, heightIn)
  return body.length > 0 ? [`## Body`, body.join(', '), ``] : []
}

/**
 * The weekly goals that are on, said the way the streak line says them. A goal
 * of 0 means that pillar is off, so it isn't mentioned at all.
 */
function goalParts(today: Date): string[] {
  const goals = currentWeeklyGoals(today)
  const parts: string[] = []
  if (goals.workouts > 0) parts.push(`${goals.workouts} workouts`)
  if (goals.flex > 0) parts.push(`${goals.flex} stretch sessions`)
  if (goals.calDays > 0) parts.push(`calories ${goals.calDays}/7 at ${calorieGoalOn(toISODate(today))}`)
  if ((goals.cardio ?? 0) > 0) parts.push(`${goals.cardio} cardio days`)
  return parts
}

/** Per-week minutes for the last four weeks, then the last few sessions. */
function renderCardio(entries: CardioEntry[], today: Date): string[] {
  const lines = cardioWeeks(entries, today).map((w) => `week of ${w.week}: ${w.minutes} min`)
  const recent = recentCardio(entries, today)
  return recent.length > 0 ? [...lines, 'Latest sessions:', ...recent] : lines
}

/**
 * Whether the plan is still the starter template the welcome flow wrote for this
 * profile: every day holds exactly the template's exercises, in order.
 */
function isFreshStarter(plan: Plan, profile: Profile): boolean {
  if (!profile.strength) return false
  const starter = planFor(profile.strength)
  const keys = (p: Plan, d: DayType) => (p[d]?.exercises ?? []).map((e) => e.key).join(',')
  return DAY_TYPES.every((d) => keys(plan, d) === keys(starter, d))
}

/**
 * Build the system prompt that gives the assistant the user's training context.
 * Pure — no I/O. Includes the user's live plan, last 90 days of workouts,
 * body weight and body fat %, and current streaks. With no profile it is the original owner's
 * prompt; anyone else's drops what is only true of him, gains a short block
 * about themselves, and leaves out the pillars they don't track.
 */
export function buildSystemPrompt(input: {
  today: Date
  /** The live plan, not the shipped default. */
  plan: Plan
  workouts: WorkoutRow[]
  bodyWeights: BodyWeightEntry[]
  /** Body measurements, read for their body fat %; history included for the owner. */
  measurements: MeasurementEntry[]
  streaks: StreakState
  skills: CoachSkills
  profile?: Profile | null
  cardio?: CardioEntry[]
  /** The cardio goal and its plan, when one is being followed (see lib/cardioPlan). */
  cardioPlan?: CardioPlan
  /** Settings' height in inches. Required, so no caller can leave it out; undefined when never set. */
  heightIn: number | undefined
  /** The rules as the person has set them (see lib/planRules); absent, they are as shipped. */
  planRules?: StoredRules
}): string {
  const { today, plan, workouts, bodyWeights, streaks, skills, profile } = input
  const todayISO = toISODate(today)
  const owner = ownerFlavour(profile)
  const strengthOn = hasPillar(profile, 'strength')
  const cardioOn = profile != null && hasPillar(profile, 'cardio')

  const cutoff = new Date(today)
  cutoff.setDate(cutoff.getDate() - 90)

  const inWindow = (dateStr: string) => parseISODate(dateStr) >= cutoff
  const recentWorkouts = workouts.filter((w) => inWindow(w.date))
  const recentWeights = bodyWeights.filter((b) => inWindow(b.date))

  const goals = goalParts(today)
  const streakLine =
    goals.length > 0
      ? `Weekly-goal streak (weeks hitting ${goals.join(' + ')}): ${streaks.streak}`
      : `Weekly-goal streak (no weekly goals are set): ${streaks.streak}`

  // Someone still on the template, with next to no training behind them, hasn't
  // told the coach anything yet: it should ask before it sketches a week.
  const sessions = new Set(recentWorkouts.map((w) => w.session_id)).size
  const newcomer =
    !owner && profile != null && strengthOn && sessions <= 2 && isFreshStarter(plan, profile)
      ? [
          `Their plan is still the starter template and they have barely trained yet. When they ask you to plan their week or set up their programme, ask about their goals, schedule, equipment and any injuries first, then propose plan edits with the tools rather than describing a plan in prose.`,
          ``,
        ]
      : []

  // What decides which workout is up and what is in it, beyond the plan itself.
  // The coach reads logs shaped by these (a day with no abs, a short day), and
  // can change them, so it is told how each stands.
  const ruleLines = renderRules(input.planRules, { plan, profile, today: todayISO })
  const rulesBlock =
    ruleLines.length > 0
      ? [`## Rules the app applies`, `Each is a setting, shown as key = current value (its options).`, ...ruleLines, ``]
      : []

  return [
    "You are a fitness assistant for a single user. Answer using the user's actual training data below. Be concise, practical, and specific — reference their real numbers, exercises, and trends. If the data does not cover a question, say so briefly.",
    ``,
    'Your replies are rendered as Markdown on a phone, so short bullet lists, bold, and inline code all display properly. Keep the formatting light: no heading above a two-line answer. A table displays properly too, so use one when the answer compares several things across the same few figures; keep it to four columns or fewer, with short cells, because the screen is narrow.',
    ``,
    ...renderTools(skills, owner, profile),
    ...newcomer,
    `Current date: ${todayISO}`,
    ``,
    ...(owner || !profile
      ? renderOwnerBody(profile, today, input.heightIn)
      : [...renderAboutPerson(profile, today, input.heightIn), ``]),
    ...(strengthOn
      ? [
          `## Workout plan`,
          renderPlan(plan, owner),
          ``,
          `## Logged workouts (last 90 days)`,
          renderWorkouts(recentWorkouts),
          ``,
        ]
      : []),
    ...rulesBlock,
    `## Body weight (last 90 days)`,
    renderBodyWeights(recentWeights),
    ``,
    ...(readsBodyFat(profile)
      ? [`## Body fat % (last 90 days)`, renderBodyFat(input.measurements, inWindow), ``]
      : []),
    ...(cardioOn ? [`## Cardio (last 4 weeks)`, ...renderCardio(input.cardio ?? [], today), ``] : []),
    ...(cardioOn && planActive(input.cardioPlan, todayISO)
      ? [`## Cardio plan`, ...describeCardioPlan(input.cardioPlan, input.cardio ?? [], todayISO), ``]
      : []),
    `## Streaks`,
    streakLine,
    `Streak freezes available: ${streaks.freezes}`,
  ].join('\n')
}
