import type { DayType, Side } from '../types'

/**
 * The workout plan model. DEFAULT_PLAN below is the seed; the live plan is
 * editable in Settings and persisted per-device (see storage.loadPlan). It's a
 * plain data structure so the AI assistant can also propose edits to it later.
 *
 * `restSec` is the prescribed rest after each set.
 * `repMin`/`repMax` define the rep range used by the progression engine
 * (double progression climbs to repMax, then adds weight and gives up reps in
 * proportion to the step, never below repMin — see progression.repsAfterBump;
 * a weight too heavy to reach repMin is lightened rather than prescribed short).
 * `increment` is the weight step (lbs) when a weight bump is earned.
 * `bodyweight: true` means the weight field defaults to blank/"BW".
 */
/**
 * Push + Core runs as two variants that alternate through the week (see
 * lib/pushVariant). They share one exercise list — only the primary press
 * differs — so history, charts and the plan editor all keep working off a single
 * day. `byVariant` carries the per-variant deltas.
 */
export type VariantKey = 'A' | 'B'

/**
 * How much of a day a session runs. Every lift day ships in two lengths: the
 * SHORT form it opens in — built to finish inside an hour at the pace the rests
 * are actually taken, not the pace they're prescribed — and the FULL form, which
 * is the whole day as written. A session starts short and can be opened up to the
 * full day from the checklist mid-workout, when the time turns out to be there
 * (see lib/sessionLength.expandToFull). Nothing is ever taken away by the switch:
 * full only adds sets and movements, so a set already logged stays logged.
 */
export type SessionLength = 'short' | 'full'

/** Per-variant overrides for one exercise: its set count and/or its position. */
export type VariantOverride = {
  sets?: number
  /** The set count in the day's SHORT form under this variant (see PlannedExercise.shortSets). */
  shortSets?: number
  /**
   * Trade places with this exercise in this variant. Relative rather than an
   * absolute index, so a user who reorders the day can't end up with the swap
   * landing on an unrelated exercise.
   */
  swapWith?: string
}

export type PlannedExercise = {
  /** Stable key — matches the `exercise` value stored in the sheet. */
  key: string
  name: string
  sets: number
  repMin: number
  repMax: number
  restSec: number
  increment?: number
  bodyweight?: boolean
  /**
   * Never loaded with extra weight — the weight field is hidden entirely rather
   * than offered as an empty "added lbs" box (hanging raises, the Copenhagen
   * plank).
   */
  repsOnly?: boolean
  /** Optional / do-if-energy-allows. */
  optional?: boolean
  /** Grouping header shown in the UI (e.g. "Chest"). */
  group: string
  /**
   * Exercises sharing a circuit id have their sets interleaved round-robin, so
   * you rotate through the stations instead of finishing one move at a time.
   * Keeps two same-muscle movements out of back-to-back sets.
   */
  circuit?: string
  /**
   * Rest taken after a set of THIS exercise while rotating through its circuit —
   * both the change to the next station and, from the last station, the wrap into
   * the next round. Set it per station so a circuit can rest only where it needs
   * to: `0` rolls straight on to the next move, which is the point of the field.
   *
   * Absent means the built-in behaviour: a brief station change
   * ({@link CIRCUIT_STATION_REST_SEC}) between stations, and the next exercise's
   * own capped rest when a new round starts. Ignored outside a circuit.
   */
  circuitRestSec?: number
  /**
   * Rest taken when this station wraps the circuit into a NEW ROUND, as opposed to
   * the change to the next station that {@link circuitRestSec} covers. Set both and
   * a circuit can hold a brief switch between its stations and a real rest between
   * its rounds — which is what the Copenhagen pair needs: ten seconds to turn over
   * onto the other side, two minutes before doing the pair again.
   *
   * Absent leaves the round boundary exactly as it was: the station's own
   * `circuitRestSec` if it has one, else the next exercise's capped rest. Unlike
   * that capped fallback this is taken at face value — it's a rest prescribed for
   * this boundary rather than one carried over from the coming exercise.
   */
  circuitRoundRestSec?: number
  /**
   * Run the circuit a whole ROUND at a time: every station's set for the round is
   * entered on one screen and logged with one tap, and the only rest is the one
   * after the round ({@link circuitRoundRestSec}). The stations go back to back
   * with nothing between them, so `circuitRestSec` has nothing left to time.
   * Set it on every station of the circuit. Untimed stations only — a hold
   * needs its own screen for its clock.
   */
  roundScreen?: boolean
  /**
   * A HOLD rather than a count of reps: what gets logged for each set is the
   * seconds held, so `repMin`/`repMax` are a seconds range and the set screen
   * offers a hold timer in place of the reps box (see components/HoldTimer). Equal
   * min and max is a fixed hold — a 30-second plank stays a 30-second plank —
   * while a range lets the progression engine climb the hold the way it climbs
   * reps.
   *
   * Timed movements are kept out of the `abs`/`core` and leg groups that
   * {@link absExerciseKeys} and {@link legExerciseKeys} match, since those sum
   * their members as reps and 30 seconds is not 30 of anything.
   */
  timed?: boolean
  /**
   * Exercises sharing a `sharedLoad` id are prescribed ONE weight, and a weight
   * typed at one is written to the others (see lib/sharedLoad). For the two
   * sides of one movement, which are one pin or one dumbbell. Not for two
   * movements that happen to share a machine: those are loaded differently.
   * The group loads to the lightest of its members' own suggestions — the only
   * weight that keeps every one of them inside its rep range (see
   * progression.nextTargets).
   */
  sharedLoad?: string
  /**
   * Loaded with a dumbbell in each hand, and the weight logged is the pair's
   * total. The rack steps in 5s, but both hands change at once, so the smallest
   * move available is 10 lbs — every paired movement's `increment` is 10, and one
   * added later should be too. The rack also ends: its heaviest dumbbell is
   * {@link DUMBBELL_MAX_LBS}, so a pair can never log more than twice that, and
   * every paired movement carries that as its `weightCapLbs` (see
   * {@link DUMBBELL_PAIR}).
   *
   * A movement loaded one side at a time isn't one of these: the lateral raise
   * is done one arm at a time off the cable stack, so each side logs the single
   * setting it was pinned at (see {@link stackSetting}).
   */
  dumbbellPair?: boolean
  /**
   * The heaviest load this movement can actually be given — the top of the stack,
   * the last plate on the rack, the heaviest pair of dumbbells. Once a session is
   * working at it, double progression has no weight left to add, so the reps become
   * the ladder instead: the top of the rep range stops applying and the
   * prescription is simply one more rep than last time, session after session (see
   * progression.nextTarget).
   *
   * Only worth setting where the ceiling is real. A movement with room left on
   * the stack progresses in weight the ordinary way — the cap only keeps the last
   * step from being prescribed past it, and does nothing more until the load
   * arrives at it. A goal cued on a capped lift reads it too: a target the cap
   * can't be loaded to is asked for as reps at the cap instead (see goals.GoalSpec
   * `capLbs`).
   */
  weightCapLbs?: number
  /**
   * Loaded by pinning a stack whose plates are numbered rather than weighed: the
   * number logged is the pin's setting, not pounds. The cable pulldown machine
   * runs 1 to 15, so everything done on it steps by exactly one setting and can
   * never be asked for more than 15 — `increment` is 1 and `weightCapLbs` is the
   * top setting (see {@link CABLE_STACK}). Set so the coach and the set screen
   * don't talk about the number as a weight in lbs.
   */
  stackSetting?: boolean
  /**
   * The max ({@link weightCapLbs}) and the unit ({@link stackSetting}) were set
   * by the user in the plan editor, so the plan merge keeps them rather than
   * taking the defaults' (see mergeDayExercises). Absent, both follow the
   * defaults as program design. Set by lib/planTools whenever either is edited.
   */
  loadSetByUser?: boolean
  /**
   * A movement that can't be loaded at all, so the reps are the only ladder it
   * has: the top of the rep range stops applying and the prescription is one more
   * rep than last time, session after session, with no top to arrive at (see
   * progression.nextTarget). `repMin` is where it starts and the floor it re-paces
   * to, so a range isn't needed — set both ends to the opening number.
   *
   * The same end of double progression that {@link weightCapLbs} reaches, arrived
   * at from the other direction: the capped lift ran out of stack, this one never
   * had any. A sideways leg raise is held up by nothing but the hip — there's no
   * plate to add and nowhere to hang one — so asking for more of them is the whole
   * progression.
   *
   * Only for movements that genuinely can't take weight. A bodyweight exercise
   * you could load later (the hanging raise, which graduates to a harder variation
   * instead) keeps its range.
   */
  repLadder?: boolean
  /**
   * A movement trained one limb at a time. Each side is its own exercise — its own
   * key, its own history, its own line on the chart — so an imbalance between them
   * is visible instead of averaged away.
   *
   * The two sides ship as a pair in the day — not necessarily adjacent; the arm
   * circuit puts a tricep station between them — and which one leads flips from
   * session to session (see lib/pushSide + {@link sideOrderedExercises}), so the
   * same arm isn't always the one working second.
   */
  side?: Side
  /**
   * The set count in the day's SHORT form (see {@link SessionLength}). Absent
   * means the short day trains it exactly as the full one does; `0` leaves it out
   * of the short day altogether, so it's one of the movements that arrive when the
   * session is opened up to the full day. Read against the full count rather than
   * trusted on its own — a day edited down to two sets in Settings doesn't run
   * three in its short form (see {@link shortExercises}).
   *
   * Program design rather than preference, like `byVariant`: a stored plan always
   * takes it from the defaults (see mergeDayExercises), and a variant that trains
   * the exercise at a different count carries its own in {@link VariantOverride}.
   */
  shortSets?: number
  /** Per-variant deltas; absent means the exercise is identical in both. */
  byVariant?: Partial<Record<VariantKey, VariantOverride>>
  /**
   * The short count ({@link shortSets}) and the variant deltas ({@link byVariant})
   * were set by the user, in the plan editor or through the coach, so the plan
   * merge keeps them rather than taking the defaults' (see mergeDayExercises).
   * Absent, both follow the defaults as program design. Set by lib/planTools
   * whenever either is edited, the way {@link loadSetByUser} is for the load.
   */
  shapeSetByUser?: boolean
}

export type DayPlan = {
  type: DayType
  label: string
  required: boolean
  exercises: PlannedExercise[]
  /**
   * Where the day sits in the list the Today tab offers (see {@link dayOrder}),
   * set by reordering the days in Settings. Absent on a day that has never been
   * moved, which leaves it at its shipped position — so a plan saved before this
   * existed still comes up in {@link TODAY_DAY_ORDER}.
   */
  order?: number
  /**
   * Keys of *shipped* exercises deleted from this day. A deletion can't be stored
   * as an absence: {@link mergeDayExercises} reads "a default the stored day
   * doesn't have" as a newly shipped movement and splices it back in, so without
   * this list a deleted default returns on the next load — or on the next sync,
   * which re-merges the fetched copy and saves it. Recorded here instead, and
   * honoured by both merge branches so a revision bump doesn't undo it.
   *
   * Only keys the defaults own for this day need recording; a custom exercise is
   * gone the moment it leaves the list, since nothing puts it back. Re-adding an
   * exercise drops its key from here (see lib/planTools), so the list never
   * contradicts the exercises alongside it.
   */
  removed?: string[]
  /**
   * A day that is not derived from the shipped plan, and is left exactly as
   * stored: no default is spliced in, no deletion record is kept, and a
   * {@link PLAN_REVISION} bump does not re-adopt the shipped shape. The days a
   * starter template writes (see config/planTemplates) carry it, so the original
   * programme's exercises can't leak into anyone else's plan.
   */
  custom?: boolean
}

export type Plan = Record<DayType, DayPlan>

/**
 * Bumped whenever a shipped day is *restructured* — exercises reordered, set
 * counts or rep ranges changed as a deliberate programming decision, movements
 * retired.
 *
 * The ordinary merge keeps a stored day's own exercises, order and numbers, since
 * those are usually the user's edits. That's right for adding a new movement, but
 * it means a restructure never reaches a device that has already saved a plan: the
 * arm circuit would keep the two tricep movements back to back, core would stay at
 * three sets, and the hanging raise would never reach the reps that graduate it.
 * A revision bump re-adopts the shipped shape for exercises the defaults own,
 * while custom exercises the user added are always kept.
 *
 * 2 — push + core reworked: A/B press variants, arm circuit, 4 sets of core,
 *     overhead press moved before flys, lat-pulldown finisher retired, core added
 *     to pull + legs, full-body day introduced.
 *
 * 3 — pull + legs: calf raises added, a neck extension/flexion pair added as a
 *     circuit, and the hanging raise moved up to directly after pull-ups so it
 *     runs at the bar you're already hanging from.
 *
 * 4 — push + core: the lateral raise splits into a left and a right station, so
 *     each arm is logged and charted on its own. The single-arm entry is retired.
 *
 * 5 — push + core: the arm circuit interleaves its delt and tricep stations —
 *     pushdown → one arm's raise → overhead extension → the other arm's raise —
 *     rather than running the two arms back to back.
 *
 * 6 — push + core: the arm circuit rests after the lateral raises only. Both
 *     tricep stations roll straight on to the next move.
 *
 * 7 — pull + legs and full body: the leg press replaces the barbell squat, which
 *     is retired — there's no squat rack to train it in anymore. The squat's
 *     logged history stays, and still counts toward the squat goals through a
 *     conversion (see lib/liftRatios).
 *
 * 8 — push + core: the weighted sit-up replaces the hanging raise, and the
 *     machine press replaces the dumbbell overhead press. Both movements are
 *     retired from this day only — the raise still runs on pull + legs and full
 *     body, and the dumbbells still press on full body.
 *
 * 9 — pull + legs trimmed to what it's actually training: the adductor and
 *     abductor machines and the cable row are retired, the weighted sit-up takes
 *     the hanging raise's core slot the way it did on push, and the calf raise is
 *     capped at the gym's heaviest 100 lbs so it climbs in reps from here.
 *
 * 10 — pull + legs: the Copenhagen plank ships as a left and a right station of a
 *     timed circuit — a 30-second hold each side, ten seconds to switch, and a full
 *     rest after the pair. It was a hand-added exercise before this, so the
 *     single-entry versions of it are retired.
 *
 * 11 — pull + legs: the sideways leg raise ships beside the Copenhagen pair as its
 *     own left and right circuit, trained on a rep ladder with no load and no top
 *     (see PlannedExercise.repLadder). Hand-added before this, so its single-entry
 *     versions are retired too.
 *
 * 12 — pull + legs: the weighted sit-up is retired from this day. It was the only
 *     ab work here and the least productive in the week — it fell behind twenty-odd
 *     sets of legs and pulling, so what capped the plate was accumulated trunk
 *     fatigue rather than anything the abs had left. The volume stays where it's
 *     trained fresh: push's four-and-four, and the Stretch + Core block twice a
 *     week.
 */
// 13: pull + legs opens with cable crunches as its only ab exercise.
// 14: pull + legs cut for time — the calf raise retired, the Copenhagen hold down
// to 20 seconds with a 90-second round rest, and the isolation work rests shorter.
// 15: push + core's arm circuit runs a round at a time on one screen, with two
// minutes after each round and no rest between its stations.
// 16: every day gains a SHORT form built to finish inside an hour, and full body
// is reworked as the third session of the week (see SessionLength). Push + core
// is otherwise unchanged. Pull + legs opens with the incline sit-up instead of
// the cable crunch, and its neck pair runs a round at a time with 45 seconds
// after each round. Full body leads with the hanging raise, rests its three
// compounds two minutes, runs its arm pair a round at a time, and ends with the
// cable crunch.
// 17: every lift day opens with the same ab block — the cable crunch, then the
// incline sit-up, four sets each, short day or full. The hanging raise is retired
// from full body (its only remaining day), and the crunch finisher at the end of
// full body goes, since the crunch now opens it. The abs are the one muscle this
// trains on consecutive lift days, so a session started the day after ab work
// leaves the block out and spends its time on the rest of the day (see
// lib/absRest).
// 18: the pull-ups are four sets wherever they're trained — the short pull + legs
// day no longer cuts them to three, and full body goes from three to four. They
// are the sets the pull-up ladder is read from, and a three-set day was the one
// that didn't land on its chart.
// 19: the leg press follows the pull-ups — four sets wherever it appears. The
// short pull + legs day no longer cuts it to three, and full body runs four
// rather than three. It's the lift the squat goals are read from, and the one
// the plan should trim last.
// 20: the incline curl is three sets wherever it's trained — the short pull + legs
// day no longer cuts it to two. It was four direct bicep sets in a short week.
// 21: neck extension is retired, and neck flexion is trained twice a week instead
// of once — three sets on pull + legs and on full body, a plain movement now that
// it has no partner to circuit with. The neck rests the day after neck work the
// way the abs do (see lib/neckRest).
// 22: full body is reordered and partly recast, and the abs rest longer. The day
// runs abs, legs, push, pull, arms, neck: the leg press moves up to directly
// after the ab block, the bench and the shoulder work follow it, then the
// pull-ups, then the arm pair, then the neck. The ab block is three sets of each
// movement on this day rather than four (see FULLBODY_AB_SETS). The dumbbell
// overhead press is retired from its last day and the one-arm cable lateral raise
// takes the shoulder slot (see DB_OVERHEAD_PRESS). The arm pair's curl is the
// preacher curl machine rather than the hammer curl, which goes back to pull +
// legs on the short day as well as the full one. And the ab block rests ninety
// seconds between sets on every day, up from sixty (see AB_REST_SEC).
// 23: the preacher curl machine is the pull + legs day's curl, which is what was
// being done in that slot all along while it was named for an incline dumbbell
// curl (see PREACHER_CURL_KEY). It keeps the slot's key and so its history, and
// loses the dumbbell rack's cap. Revision 22's guess at the machine is undone:
// full body's arm pair is the hammer curl and the tricep extension again, and the
// hammer curl comes back off the short pull + legs day.
export const PLAN_REVISION = 23

export const DAY_TYPES: DayType[] = ['push', 'pull', 'fullbody']

/**
 * The order the Today tab offers the days in until the user arranges them
 * themselves in Settings (see {@link dayOrder}). Separate from DAY_TYPES, which is
 * the canonical set (merging, validation, chat tools) and shouldn't be reshuffled
 * to serve one screen's layout.
 */
export const TODAY_DAY_ORDER: DayType[] = ['push', 'fullbody', 'pull']

/** Day types that run as alternating A/B variants. */
export const VARIANT_DAY_TYPES: DayType[] = ['push']

/** Marker exercise key for a detail-less "I trained" quick log (excluded from charts). */
export const QUICK_LOG_KEY = '__quicklog__'

/**
 * The mat sit-up: the weighted sit-up done flat on the yoga mat at the end of a
 * Stretch + Core session, with nothing holding the feet down.
 *
 * Its own key, and so its own history and its own progression, because it is not
 * the sit-up the training days train. Those are done on an incline bench with the
 * feet strapped in — a longer range against a steeper angle, and a plate the mat
 * version has no business asking for. One ladder across both would prefill the mat
 * with what the bench earned and read the bench's next target off the floor, so
 * each one climbs on what it actually did.
 */
export const MAT_SITUP_KEY = 'mat_situp'

/**
 * The core work at the end of the Stretch + Core session: four sets of the mat
 * sit-up, with its own sets and rest — a block appended to a mobility routine
 * rather than a copy of a training day's slot. Each set is logged as a workout row
 * of weight × reps (see DataContext.logCore), and the session those rows make up
 * is supplemental: it feeds the charts and never counts toward the weekly workout
 * goal (see session.SUPPLEMENTAL_EXERCISE_KEYS).
 */
export const STRETCH_CORE: PlannedExercise = {
  key: MAT_SITUP_KEY,
  name: 'mat weighted sit-up',
  sets: 4,
  repMin: 10,
  repMax: 15,
  restSec: 60,
  increment: 5,
  group: 'core',
}

/**
 * The hip thrust the pelvic tilt routine loads (see config/flexRoutines): ten or
 * more reps, with a plate or a dumbbell across the hips when there's one to hand
 * and none when there isn't. Not a movement any training day prescribes — its
 * sets are logged the way the core block's are, as supplemental workout rows, so
 * it has a history to prefill from and a name to chart under.
 *
 * The routine's own thrust is done at home, where the heaviest thing to put
 * across the hips is {@link ROUTINE_THRUST_MAX_LBS}. That ceiling belongs to the
 * routine and not to the movement, so it's carried on the routine's `load` (see
 * flexPlan.FlexExercise) rather than here as a `weightCapLbs`: a built plan's
 * barbell hip thrust shares this key and has a whole rack behind it.
 */
export const ROUTINE_THRUST_MAX_LBS = 35

export const HIP_THRUST: PlannedExercise = {
  key: 'hip_thrust',
  name: 'hip thrust',
  sets: 3,
  repMin: 10,
  repMax: 20,
  restSec: 45,
  increment: 10,
  group: 'legs',
}

/**
 * The RKC plank the pelvic tilt routine held until 2026-12-04 (see
 * config/flexRoutines): as long as it could be, twice, and logged at what the
 * clock read. Nothing prescribes it now; it's here so the holds it logged keep a
 * name to chart under and read as seconds rather than reps, and so it can still
 * be added to a workout by hand.
 */
export const RKC_PLANK: PlannedExercise = {
  key: 'rkc_plank',
  name: 'RKC plank',
  sets: 2,
  repMin: 30,
  repMax: 30,
  restSec: 45,
  timed: true,
  bodyweight: true,
  repsOnly: true,
  group: 'core',
}

/**
 * The dead bug, retired: it held the Stretch + Core session's core slot until the
 * weighted sit-up took it over. A key rather than an exercise now — nothing new is
 * logged to it, but the sets it did log still need a name, still belong in the
 * combined core rep series, and are still supplemental (see
 * session.SUPPLEMENTAL_EXERCISE_KEYS).
 */
export const DEAD_BUG_KEY = 'deadbug'

/**
 * The hanging-raise slot. Starts as KNEE raises and graduates to full leg raises
 * once 3×20 is comfortable (see GRADUATION_REPS / shouldGraduateHangingRaise) —
 * one progression, so it keeps one exercise key and one continuous history.
 */
export const HANGING_RAISE_KEY = 'hanging_leg_raise'

/**
 * Sets × reps of hanging knee raises that earn the move up to full leg raises.
 *
 * The set count tracked the most any day actually prescribed, which is what made
 * the standard reachable: four while push + core trained the raise, three while
 * full body was the only day that did. Since revision 17 no shipped day trains
 * the raise — the ab block is the crunch and the sit-up everywhere — so this now
 * only reads the history already logged, and would govern a raise added back by
 * hand. Kept at the last count a day prescribed.
 */
export const GRADUATION_SETS = 3
export const GRADUATION_REPS = 20

/**
 * The hanging raise as it last shipped, retired from every day since revision 17
 * (see AB_BLOCK). Kept as an entry rather than just a key so it stays a movement
 * the app knows: its logged history keeps its name and its place in the ab
 * aggregates, an imported log that says "leg raises" still lands on it, and the
 * add-an-exercise sheet can still offer it to a session that wants it.
 */
export const HANGING_RAISE: PlannedExercise = {
  key: HANGING_RAISE_KEY,
  name: 'hanging knee raise',
  sets: GRADUATION_SETS,
  repMin: 10,
  repMax: GRADUATION_REPS,
  restSec: 60,
  bodyweight: true,
  repsOnly: true,
  group: 'core',
}

/**
 * The Copenhagen plank: a timed hold, one side at a time, with the two sides
 * rotated as a circuit (see the pull + legs day below).
 *
 * A fixed 20 seconds rather than a range — the thing worth progressing is how well
 * it's held, and the actual time is logged either way, so a set that only made 15
 * reads as 15 rather than as a failure to reach a target. It was 30 until the day
 * had to get shorter: the last ten seconds of a hold this hard were most of what
 * made the long rest after it necessary.
 *
 * The switch is the whole rest between the sides: there's nothing to do between
 * them but turn over onto the other elbow, and resting the left adductor while the
 * right one works is what makes the pair a circuit in the first place. The real
 * rest lands after both sides, and is still the longest of the hip work because an
 * adductor hold is closer to a heavy set than to an ab exercise.
 */
export const COPENHAGEN_HOLD_SEC = 20
export const COPENHAGEN_SWITCH_SEC = 10
export const COPENHAGEN_ROUND_REST_SEC = 90

/**
 * The sideways leg raise: a hip abduction raise done lying on one side, a side at
 * a time, and rotated as a circuit the way the Copenhagen pair is.
 *
 * Fifteen is where the ladder starts rather than a range it climbs inside — there
 * is no load to earn at the top of a range, so the number itself is the
 * progression and it has no top (see PlannedExercise.repLadder). A session that
 * holds it on every set is asked for one more next time.
 *
 * Ten seconds to roll over onto the other side, and 45 seconds' rest after the
 * pair — less than the Copenhagen's, since a set of raises is closer to an ab exercise
 * than to the near-maximal hold that one is.
 */
export const SIDE_RAISE_START_REPS = 15
export const SIDE_RAISE_SWITCH_SEC = 10
export const SIDE_RAISE_ROUND_REST_SEC = 45

/**
 * The rest after a set of neck flexion. Forty-five seconds: light loads and high
 * reps, and what the pair used to rest after a whole round of both directions —
 * one direction alone needs no more than the two did.
 */
export const NECK_REST_SEC = 45

/**
 * Neck flexion: lying face up on a bench with a plate on the forehead, the chin
 * curled to the chest. The one direction the plan trains since revision 21 — the
 * extension it was paired with felt like it barely worked, and two sets a week
 * more of the direction that does is a better use of the minutes than a circuit
 * whose other half is going through the motions.
 *
 * Twice a week, on pull + legs and full body, at three sets — two on the short
 * day of full body, the longer of those two short days. Load stays light and the
 * reps stay high: the neck is the one place where grinding a heavy single is a
 * bad bet. Grouped `neck`, which is what makes it the block lib/neckRest leaves
 * out the day after neck work.
 */
export const NECK_FLEXION: PlannedExercise = {
  key: 'neck_flexion',
  name: 'neck flexion',
  sets: 3,
  repMin: 12,
  repMax: 20,
  restSec: NECK_REST_SEC,
  increment: 2.5,
  group: 'neck',
}

/** The neck extension's key — retired from every day since revision 21. */
export const NECK_EXTENSION_KEY = 'neck_extension'

/**
 * The neck extension as it last shipped, half of the pull + legs neck circuit
 * until revision 21 retired it: it felt like it barely worked. Kept as an entry
 * for the same reasons as {@link HANGING_RAISE} — its logged history keeps its
 * name and its place on the neck's ladder, an imported log that says "neck
 * extension" still lands on it, and the add-an-exercise sheet can still offer it.
 */
export const NECK_EXTENSION: PlannedExercise = {
  key: NECK_EXTENSION_KEY,
  name: 'neck extension',
  sets: 3,
  repMin: 12,
  repMax: 20,
  restSec: NECK_REST_SEC,
  increment: 2.5,
  group: 'neck',
}

/**
 * The preacher curl machine's key. It reads as an incline dumbbell curl because
 * that is what the pull + legs day's curl slot was named from the first plan to
 * revision 22 — and the machine is what was actually done in it the whole time.
 * Every set of it in the sheet is under this key, so the machine keeps the key
 * and takes the name, rather than the name keeping the key and the history being
 * re-keyed on every read. The dumbbell movement the key describes has its own
 * now (see INCLINE_DUMBBELL_CURL).
 */
export const PREACHER_CURL_KEY = 'incline_db_curl'

/**
 * The key revision 22 shipped the preacher curl machine under for a day, on full
 * body, on a guess that the sheet held it that way. It didn't — nothing had been
 * logged as `prayer_curls`. Kept so that anything logged under it while that
 * revision was live is read as the machine (see RENAMED_EXERCISE_KEYS) and a
 * stored plan doesn't keep the entry as a hand-added movement (see
 * RETIRED_EXERCISES).
 */
export const GUESSED_PREACHER_CURL_KEY = 'prayer_curls'

/**
 * Keys a movement was once logged under, to the key it is read as now. Applied
 * to workout rows on the way in (see lib/renamedKeys.withRenamedKeys) and never
 * to the sheet, which keeps what it recorded.
 */
export const RENAMED_EXERCISE_KEYS: Record<string, string> = {
  [GUESSED_PREACHER_CURL_KEY]: PREACHER_CURL_KEY,
}

/**
 * The rest after a round of full body's arm pair — a curl and a tricep extension,
 * back to back on one screen. A minute, which is what each of them rested on its
 * own before they were paired.
 */
export const FULLBODY_ARMS_ROUND_REST_SEC = 60

/**
 * Full body's lateral raise: one arm at a time off the cable, the two arms
 * rotated as a pair the way the hip work on pull + legs is. Ten seconds to turn
 * round and change hands — the resting delt recovers while the other works — and
 * forty-five after both arms, which is an isolation movement's rest rather than
 * a press's.
 */
export const FULLBODY_LATERAL_SWITCH_SEC = 10
export const FULLBODY_LATERAL_ROUND_REST_SEC = 45

/**
 * The load fields of every movement done on the cable pulldown machine — the
 * cable crunch, both tricep moves, and the one-arm lateral raise. Its stack is
 * numbered 1 to 15 rather than weighed, so a step up is one setting and 15 is the
 * end of the ladder; past it the reps take over (see PlannedExercise.weightCapLbs).
 */
export const CABLE_STACK = { increment: 1, weightCapLbs: 15, stackSetting: true } as const

/**
 * The day a movement's logged number started meaning something else, by
 * exercise key. Everything the progression reads of that movement starts here
 * (see progression's comparableHistory): what came before was a different
 * scale, and a best held on it is not a number to step up from.
 *
 * These are the owner's movements that went from pounds to the numbered stack:
 * the crunch from 65 lbs to pin 13, the tricep moves from 22.5 lbs to pins 6
 * to 9, the raise from a 5 lb dumbbell to pins 1 and 2. Read as one ladder, the
 * best ever held asked the pushdown for 35 on a stack that ends at 15 and the
 * raise for pin 5 (2026-12-02). The dates are before any other account
 * existed, so they change nothing for anyone else.
 *
 * A movement that changes equipment again gets its new date here, the day the
 * first session on it was logged.
 */
export const LOAD_SCALE_SINCE: Readonly<Record<string, string>> = {
  cable_crunch: '2026-09-11',
  tricep_pushdown: '2026-09-21',
  overhead_tricep_ext: '2026-09-21',
  lateral_raise_l: '2026-09-21',
  lateral_raise_r: '2026-09-21',
}

/**
 * The heaviest dumbbell on the rack. Nothing done with dumbbells can be asked for
 * more than this per hand, so a paired movement tops out at twice it and climbs
 * in reps from there (see DUMBBELL_PAIR); a goal cued on one of them is asked for
 * as reps at that load rather than as a single it can't be loaded to (see
 * goals.GoalSpec `capLbs`).
 */
export const DUMBBELL_MAX_LBS = 50

/**
 * The load fields of every movement done with a dumbbell in each hand: the
 * logged weight is the pair's total, so it moves in 10s and can never go past
 * two of the heaviest dumbbell (see PlannedExercise.dumbbellPair, DUMBBELL_MAX_LBS).
 */
export const DUMBBELL_PAIR = { increment: 10, dumbbellPair: true, weightCapLbs: DUMBBELL_MAX_LBS * 2 } as const

/**
 * The incline dumbbell curl proper: lying back on an incline bench, a dumbbell in
 * each hand. No day of the shipped plan trains it — the slot that carried its
 * name was the preacher curl machine all along (see PREACHER_CURL_KEY) — but the
 * starter plans do (see planTemplates, lib/planBuilder), and it is a movement
 * worth being able to add. Under its own key so that picking it doesn't open
 * onto the machine's history, whose numbers are a stack's and not a pair's.
 *
 * An entry for the reasons DB_OVERHEAD_PRESS is one: a name to chart under, a
 * match for an imported log that says "incline dumbbell curl", and a row in the
 * add-an-exercise sheet.
 */
export const INCLINE_DUMBBELL_CURL: PlannedExercise = {
  key: 'incline_dumbbell_curl',
  name: 'incline dumbbell curl',
  sets: 3,
  repMin: 8,
  repMax: 12,
  restSec: 60,
  ...DUMBBELL_PAIR,
  group: 'biceps',
}

/** The dumbbell overhead press's key — retired from every day since revision 22. */
export const DB_OVERHEAD_PRESS_KEY = 'db_overhead_press'

/**
 * The dumbbell overhead press as it last shipped, on full body, until revision 22
 * gave its slot to the cable lateral raise. Push + core had already handed its
 * own to the machine press (revision 8), so this was the press's last day.
 *
 * Full body already presses — three sets of the bench — and a press is front
 * delt work whichever way it points. The side delt is the part a pressing day
 * leaves undertrained, and a raise trains it for a fraction of the fatigue, on a
 * day that has an hour to fit three compounds into.
 *
 * Kept as an entry for the same reasons as {@link HANGING_RAISE}: its logged
 * history keeps its name and its place on the shoulders' ladder, an imported log
 * that says "overhead press" still lands on it, a goal cued on it still knows
 * where the rack ends, and the add-an-exercise sheet can still offer it.
 */
export const DB_OVERHEAD_PRESS: PlannedExercise = {
  key: DB_OVERHEAD_PRESS_KEY,
  name: 'dumbbell overhead press',
  sets: 3,
  repMin: 8,
  repMax: 12,
  restSec: 120,
  ...DUMBBELL_PAIR,
  group: 'shoulders',
}

/**
 * The rest between sets of the ab block. Ninety seconds, up from sixty since
 * revision 22: a minute was not enough to hold the reps across four loaded sets,
 * and the block is the first thing in the day, so what it gives up to a short
 * rest it gives up fresh. Half a minute a set is about four minutes on a day that
 * runs the whole block, which the short days had to spare.
 */
export const AB_REST_SEC = 90

/**
 * How many sets of each ab movement full body runs — three, where push + core
 * and pull + legs run four. It is the day with three compounds to get through
 * after the block, and the third exposure of the week for the abs.
 */
export const FULLBODY_AB_SETS = 3

/**
 * The ab block every lift day opens with: the cable crunch, then the incline
 * sit-up — the same on the short day as on the full one, since the abs are what
 * the days have in common rather than what a shorter day trims. Four sets each
 * on push + core and pull + legs, three on full body (see FULLBODY_AB_BLOCK).
 * One list spread into each day so the three can't drift apart; a day's own
 * entries would otherwise each be a place for the order or the rest to differ.
 *
 * Always first. Whenever a session trains the abs it opens with them: every day
 * lists the block at the top, at either length, and a session that started with
 * the abs resting gets them back at the top too (see lib/absRest.restoreAbs).
 *
 * Both loaded: the crunch off the numbered cable stack (see CABLE_STACK), the
 * sit-up with a plate at the chest, so each has somewhere to progress once the
 * reps are there. Both grouped `abs`, which is what makes them the block that
 * lib/absRest leaves out of a session the day after ab work.
 */
export const AB_BLOCK: readonly PlannedExercise[] = [
  { key: 'cable_crunch', name: 'cable crunch', sets: 4, repMin: 12, repMax: 15, restSec: AB_REST_SEC, ...CABLE_STACK, group: 'abs' },
  { key: 'weighted_situp', name: 'incline weighted sit-up', sets: 4, repMin: 10, repMax: 15, restSec: AB_REST_SEC, increment: 5, group: 'abs' },
]

/** The ab block as full body runs it: the same two movements, {@link FULLBODY_AB_SETS} sets each. */
export const FULLBODY_AB_BLOCK: readonly PlannedExercise[] = AB_BLOCK.map((e) => ({ ...e, sets: FULLBODY_AB_SETS }))

export const DEFAULT_PLAN: Plan = {
  push: {
    type: 'push',
    label: 'push + core',
    required: true,
    exercises: [
      // The ab block: the same two movements, in the same order, at the top of
      // every lift day, and here four sets of each whichever length the day runs. The
      // crunch first, then the sit-up — one on the cable, one on the bench, both
      // loaded so the abs have somewhere to progress once the reps are there, which
      // a hanging raise capped at 20 doesn't. Opening every day with the same block
      // is what makes resting it a clean cut: a session started the day after ab
      // work leaves these two out and spends their time on the rest of the day
      // (see lib/absRest).
      //
      // The sit-up is named for the incline bench with the feet strapped in, which
      // is where it's actually done — and which is why the mat sit-up a stretch
      // ends with is a separate movement with a separate ladder (see MAT_SITUP_KEY).
      ...AB_BLOCK,

      // Incline leads variant A (upper-chest emphasis is the aesthetic priority);
      // flat leads variant B. The non-primary press drops to 3 sets that day,
      // keeping weekly chest volume near 16 sets instead of an unproductive 20+.
      // Either press can carry the bench-bodyweight goal's reading, so whichever
      // one leads, the day counts (see goals.BENCH_ALSO_KEYS).
      //
      // Both presses are dumbbell presses — there's no barbell bench to use — so
      // both log the pair's total and both end where the rack does, at a pair of
      // 50s. From there the reps are the ladder (see DUMBBELL_PAIR).
      //
      // The short day keeps the lead press whole and cuts the second to two sets:
      // the lead is where the goal is read and where the day's chest work is
      // heaviest, and full body presses again later in the week.
      { key: 'incline_bench', name: 'incline bench press', sets: 4, shortSets: 4, repMin: 6, repMax: 10, restSec: 150, ...DUMBBELL_PAIR, group: 'chest', byVariant: { B: { sets: 3, shortSets: 2 } } },
      { key: 'flat_bench', name: 'flat bench press', sets: 3, shortSets: 2, repMin: 8, repMax: 12, restSec: 120, ...DUMBBELL_PAIR, group: 'chest', byVariant: { B: { sets: 4, shortSets: 4, swapWith: 'incline_bench' } } },

      // Overhead press follows the presses directly now that the fly is gone —
      // front delts already take heavy work from seven press sets above, so three
      // sets is what the shoulders are here for rather than a fourth press.
      //
      // The machine rather than the dumbbells: coming off seven sets of pressing,
      // what limits the dumbbell version is getting them overhead and holding the
      // path, not the delts. A fixed path takes that out, and the stack steps in
      // 5s where a pair of dumbbells can only move 10 at a time — twice the
      // resolution on the movement that needs it most. The dumbbell press is
      // retired everywhere now (see DB_OVERHEAD_PRESS).
      { key: 'machine_overhead_press', name: 'machine overhead press', sets: 3, repMin: 8, repMax: 12, restSec: 120, increment: 5, group: 'shoulders' },

      // Circuit: pushdown → one arm's raise → overhead extension → the other arm's
      // raise, rotating. Alternating delt and tricep the whole way round is the
      // point: neither tricep movement runs pre-fatigued by the other, and neither
      // does either arm of the raise, so nothing in the block ever follows itself.
      // It also shortens the block, since each muscle recovers while the other
      // works.
      //
      // All four work off the same numbered stack (see CABLE_STACK), but the two
      // tricep moves are not one load: the pushdown and the overhead extension
      // are pinned at different settings, so each is prescribed off its own
      // history and a number typed at one stays there (Chase, 2026-12-03). Only
      // the two arms of the raise share a pin.
      //
      // The raise runs one arm at a time, so each side is its own station and its
      // own history: side-to-side differences in a delt are both common and worth
      // seeing. They're one pin between them, hence the shared load, and the
      // leading arm alternates each session (see lib/pushSide).
      //
      // The whole round goes on one screen (`roundScreen`): all four done back to
      // back, logged with one tap, and then the one rest of the block. Alternating
      // delt and tricep is what lets the four run without a break between them, so
      // the rest the round used to spread over its two raises is taken in one go
      // after it — the same two minutes, without the walk back to the phone
      // between every move.
      //
      // Two rounds on the short day, which is what the block actually got on most
      // of the long days anyway — the third round was the one that ran out of time.
      { key: 'tricep_pushdown', name: 'tricep pushdown', sets: 3, shortSets: 2, repMin: 10, repMax: 15, restSec: 60, ...CABLE_STACK, group: 'delts + triceps circuit', circuit: 'arms', circuitRoundRestSec: 120, roundScreen: true },
      { key: 'lateral_raise_l', name: 'lateral raise (left)', side: 'left', sets: 3, shortSets: 2, repMin: 12, repMax: 20, restSec: 60, ...CABLE_STACK, group: 'delts + triceps circuit', circuit: 'arms', circuitRoundRestSec: 120, roundScreen: true, sharedLoad: 'lateral' },
      { key: 'overhead_tricep_ext', name: 'overhead tricep extension', sets: 3, shortSets: 2, repMin: 10, repMax: 15, restSec: 60, ...CABLE_STACK, group: 'delts + triceps circuit', circuit: 'arms', circuitRoundRestSec: 120, roundScreen: true },
      { key: 'lateral_raise_r', name: 'lateral raise (right)', side: 'right', sets: 3, shortSets: 2, repMin: 12, repMax: 20, restSec: 60, ...CABLE_STACK, group: 'delts + triceps circuit', circuit: 'arms', circuitRoundRestSec: 120, roundScreen: true, sharedLoad: 'lateral' },
    ],
  },
  pull: {
    type: 'pull',
    label: 'pull + legs',
    required: false,
    exercises: [
      // The ab block opens the day, fresh — the slot the sit-up was retired from at
      // the END of the day (revision 12), where twenty sets of legs and pulling had
      // already spent the trunk. The same block as push + core (see AB_BLOCK).
      ...AB_BLOCK,

      // The day's heavy leg movement. It's the leg press rather than a barbell
      // squat because there's no rack to squat in — the press is what's actually
      // trainable, and the squat goals read it through a conversion rather than
      // being abandoned (see lib/liftRatios). The load steps in 10s: a sled moves
      // in bigger jumps than a bar, and 5 lbs on a press this strong is inside
      // the noise of how the pad was set.
      //
      // Four sets whichever length the day runs, and four again on full body (see
      // revision 19). This is the lift the squat goals are read from, and the one
      // the plan trims least willingly: the short day used to cut it to three on
      // the grounds that full body pressed the sled again three days later, but a
      // three-set day of the lift that matters most is the wrong place to find the
      // short day's time. The isolation work below is where it's found instead.
      { key: 'leg_press', name: 'leg press', sets: 4, repMin: 6, repMax: 10, restSec: 120, increment: 10, group: 'legs' },
      // The leg press keeps its two minutes, as the pull-ups below do: those are the
      // sets the squat and pull-up goals are read from, and a short rest there costs
      // reps on exactly the numbers being chased. Everything isolated on this day
      // rests shorter, which is where the time a long day can spare actually was.
      //
      // The curl is the only hamstring work in the week, so the short day keeps all
      // three sets of it.
      { key: 'hamstring_curl', name: 'hamstring curl', sets: 3, repMin: 10, repMax: 15, restSec: 60, increment: 5, group: 'legs' },

      // A hold rather than a count of reps (see PlannedExercise.timed), trained one
      // side at a time so each adductor is logged and charted on its own — an
      // imbalance here is both common and the thing the movement is for.
      //
      // The two sides rotate as a circuit rather than running one side's sets
      // through and then the other's: the resting adductor is recovering while the
      // working one holds, so the only break the switch needs is the time it takes
      // to turn over onto the other elbow. The full rest goes after the pair instead
      // (see COPENHAGEN_ROUND_REST_SEC) — declared on both stations, since which
      // side leads flips every session and either of them can be the one wrapping
      // into the next round.
      //
      // Grouped as adductors rather than core: it's what the movement actually
      // trains, and it keeps a hold measured in seconds out of the aggregates that
      // sum their members as reps (see absExerciseKeys / legExerciseKeys).
      //
      // Full day only, with the sideways raise below. The two hip circuits are a
      // quarter of an hour between them on the floor, and the logs say they were
      // the first thing dropped when the long day ran out of time — the short day
      // drops them deliberately instead, and they come back with the full day.
      { key: 'copenhagen_plank_l', name: 'copenhagen plank (left)', side: 'left', sets: 3, shortSets: 0, repMin: COPENHAGEN_HOLD_SEC, repMax: COPENHAGEN_HOLD_SEC, restSec: COPENHAGEN_ROUND_REST_SEC, timed: true, bodyweight: true, repsOnly: true, group: 'adductors', circuit: 'copenhagen', circuitRestSec: COPENHAGEN_SWITCH_SEC, circuitRoundRestSec: COPENHAGEN_ROUND_REST_SEC },
      { key: 'copenhagen_plank_r', name: 'copenhagen plank (right)', side: 'right', sets: 3, shortSets: 0, repMin: COPENHAGEN_HOLD_SEC, repMax: COPENHAGEN_HOLD_SEC, restSec: COPENHAGEN_ROUND_REST_SEC, timed: true, bodyweight: true, repsOnly: true, group: 'adductors', circuit: 'copenhagen', circuitRestSec: COPENHAGEN_SWITCH_SEC, circuitRoundRestSec: COPENHAGEN_ROUND_REST_SEC },

      // The other half of the hip, and the abductor machine's replacement now that
      // the machine is retired: the same outer hip, trained by lifting the leg
      // against nothing but its own weight.
      //
      // No load, ever — a leg lifted sideways is held up by the hip alone, and
      // there's nowhere to hang a plate on it. So the reps are the whole ladder
      // (see PlannedExercise.repLadder): fifteen to open with, and one more every
      // session that holds fifteen clean across all three sets, with no top.
      //
      // A side each, like the Copenhagen pair above and for the same reason — an
      // imbalance between hips is what the movement is for, and it can't be seen if
      // the two sides share a history. They rotate as a circuit too: the resting hip
      // recovers while the other works, so the switch is just the time it takes to
      // roll over, and the real rest lands after both sides.
      { key: 'sideways_leg_raise_l', name: 'sideways leg raise (left)', side: 'left', sets: 3, shortSets: 0, repMin: SIDE_RAISE_START_REPS, repMax: SIDE_RAISE_START_REPS, restSec: SIDE_RAISE_ROUND_REST_SEC, bodyweight: true, repsOnly: true, repLadder: true, group: 'abductors', circuit: 'side_raise', circuitRestSec: SIDE_RAISE_SWITCH_SEC, circuitRoundRestSec: SIDE_RAISE_ROUND_REST_SEC },
      { key: 'sideways_leg_raise_r', name: 'sideways leg raise (right)', side: 'right', sets: 3, shortSets: 0, repMin: SIDE_RAISE_START_REPS, repMax: SIDE_RAISE_START_REPS, restSec: SIDE_RAISE_ROUND_REST_SEC, bodyweight: true, repsOnly: true, repLadder: true, group: 'abductors', circuit: 'side_raise', circuitRestSec: SIDE_RAISE_SWITCH_SEC, circuitRoundRestSec: SIDE_RAISE_ROUND_REST_SEC },

      // Four sets whichever length the day runs, like the leg press above. That
      // was for the pull-up ladder while it was measured on four sets; it reads
      // the best set alone now (see goals.PULLUP_GOAL_SETS), and the four stay
      // because the training is the same whichever way the goal is counted.
      { key: 'weighted_pullups', name: 'weighted pull-ups', sets: 4, repMin: 6, repMax: 10, restSec: 120, bodyweight: true, group: 'back' },

      // The preacher curl machine — the arm curl machine, elbows on the pad. This
      // slot was named for an incline dumbbell curl until revision 23, and the
      // machine is what was done in it throughout, which is why it keeps the key
      // (see PREACHER_CURL_KEY) and with it every set already logged. A machine:
      // its stack moves 10 lbs a step, which is how the log climbs (60, then 70),
      // and it has no rack to run out of, so unlike the hammer curl below it
      // carries no cap and goes on progressing in weight past the 100 lbs a pair
      // of dumbbells stops at.
      //
      // The short day keeps all three sets of it and leaves the hammer curl to full
      // body's arm pair, so on a short week each curl is trained once and neither
      // twice in one session. Three rather than two since revision 20: two sets of
      // it plus two of hammers was four direct sets a week for the arm the
      // programme most wants to grow, and the short pull day is the shortest of
      // the three, so the set costs it nothing it needed.
      //
      // The hammer curl is a dumbbell in each hand, so it steps in 10s and tops out
      // at the rack's heaviest pair (see DUMBBELL_PAIR).
      { key: PREACHER_CURL_KEY, name: 'preacher curl machine', sets: 3, repMin: 8, repMax: 12, restSec: 60, increment: 10, group: 'biceps' },
      { key: 'hammer_curl', name: 'hammer curl', sets: 3, shortSets: 0, repMin: 10, repMax: 15, restSec: 45, ...DUMBBELL_PAIR, group: 'biceps' },

      // The neck closes the day, as it closes full body (see NECK_FLEXION). All
      // three sets on the short day too: this is the shortest of the three short
      // days, and losing the extension's two rounds already gave it more back than
      // the third set costs.
      NECK_FLEXION,
    ],
  },
  fullbody: {
    type: 'fullbody',
    label: 'full body',
    required: false,
    // The third session of the week: the three goal lifts a second time — four
    // sets of the leg press and the pull-ups, three of the bench — with a little
    // shoulder, arm and neck work around them. Built so every big muscle is
    // trained twice a week across the three days — the leg press and the pull-ups
    // here and on pull + legs, the bench here and on push + core — rather than
    // once on a long day.
    //
    // In the order abs, legs, push, pull, arms, neck (revision 22): the biggest
    // lift goes while the most is left for it, the press and the pull each get
    // the other's sets to recover across, and the small work closes the day.
    //
    // The short form is twenty-seven sets and the full one thirty-two; the ab
    // block and the compounds are the same in both, and what the full day adds is
    // a third round of the lateral raise and of the arm pair, and a third set for
    // the neck.
    exercises: [
      // The ab block opens the day, as on every day (see AB_BLOCK) — three sets
      // of each here rather than four (see FULLBODY_AB_SETS).
      ...FULLBODY_AB_BLOCK,

      // Legs: the leg press directly after the abs, ahead of the bench and the
      // pull-ups it used to share the middle of the day with. Four sets, the
      // count it's trained at everywhere, because it is one of the two lifts the
      // goals are read from and a three-set day read short.
      //
      // Two minutes between sets of the compounds rather than two and a half: this
      // is the week's second exposure to each lift, not its heaviest, and the
      // longer rests were a third of what made the old day run longer than a push
      // day.
      { key: 'leg_press', name: 'leg press', sets: 4, repMin: 6, repMax: 10, restSec: 120, increment: 10, group: 'legs' },

      // Push: the bench at three sets, then the shoulders.
      { key: 'flat_bench', name: 'flat bench press', sets: 3, repMin: 6, repMax: 10, restSec: 120, ...DUMBBELL_PAIR, group: 'chest' },

      // The cable lateral raise rather than a second press (see
      // DB_OVERHEAD_PRESS): the bench above has already worked the front delt,
      // and the side delt is what pressing leaves behind. The same one-arm raise
      // push + core trains, under the same keys, so each arm's history and load
      // carry across the two days.
      //
      // One arm at a time, the two rotated as a pair with a short change between
      // them and the rest after both (see FULLBODY_LATERAL_ROUND_REST_SEC); one
      // pin between the arms, hence the shared load. Two rounds on the short day.
      { key: 'lateral_raise_l', name: 'lateral raise (left)', side: 'left', sets: 3, shortSets: 2, repMin: 12, repMax: 20, restSec: FULLBODY_LATERAL_ROUND_REST_SEC, ...CABLE_STACK, group: 'shoulders', circuit: 'lateral', circuitRestSec: FULLBODY_LATERAL_SWITCH_SEC, circuitRoundRestSec: FULLBODY_LATERAL_ROUND_REST_SEC, sharedLoad: 'lateral' },
      { key: 'lateral_raise_r', name: 'lateral raise (right)', side: 'right', sets: 3, shortSets: 2, repMin: 12, repMax: 20, restSec: FULLBODY_LATERAL_ROUND_REST_SEC, ...CABLE_STACK, group: 'shoulders', circuit: 'lateral', circuitRestSec: FULLBODY_LATERAL_SWITCH_SEC, circuitRoundRestSec: FULLBODY_LATERAL_ROUND_REST_SEC, sharedLoad: 'lateral' },

      // Pull: four sets, for the same reason the leg press runs four — the
      // pull-up ladder is read from them.
      { key: 'weighted_pullups', name: 'weighted pull-ups', sets: 4, repMin: 6, repMax: 10, restSec: 120, bodyweight: true, group: 'back' },

      // Arms: a curl and a tricep extension, a round at a time on one screen with
      // a minute after each round (see FULLBODY_ARMS_ROUND_REST_SEC) — antagonists,
      // so neither is pre-fatigued by the other and the walk between the dumbbells
      // and the cable is the only break they need. Kept together as a pair rather
      // than the extension going up with the push work and the curl staying with
      // the pull: pairing them is what fits both inside the hour, and by the time
      // the pull-ups are done the triceps have had the whole of them to recover
      // from the bench.
      //
      // The curl is the hammer curl, and on a short week this is its only slot;
      // the preacher curl machine is pull + legs' (revision 22 had the machine
      // here for a day, under a key of its own — see GUESSED_PREACHER_CURL_KEY).
      // The extension's second day. Two rounds on the short day.
      { key: 'hammer_curl', name: 'hammer curl', sets: 3, shortSets: 2, repMin: 10, repMax: 15, restSec: 60, ...DUMBBELL_PAIR, group: 'arms circuit', circuit: 'arms', circuitRoundRestSec: FULLBODY_ARMS_ROUND_REST_SEC, roundScreen: true },
      { key: 'overhead_tricep_ext', name: 'overhead tricep extension', sets: 3, shortSets: 2, repMin: 10, repMax: 15, restSec: 60, ...CABLE_STACK, group: 'arms circuit', circuit: 'arms', circuitRoundRestSec: FULLBODY_ARMS_ROUND_REST_SEC, roundScreen: true },

      // The neck's second day of the week (see NECK_FLEXION). Here and on pull +
      // legs rather than push because these two already want a day between them —
      // both run four sets of the leg press and the pull-ups — so the neck rides a
      // gap the week keeps anyway, and push is the day that naturally falls in it.
      // Two sets on the short day, the longest of the three; three on the full one.
      { ...NECK_FLEXION, shortSets: 2 },
    ],
  },
}

/**
 * The days in the order they're offered: a day the user has moved carries its own
 * {@link DayPlan.order}, and one that has never been moved keeps its shipped
 * {@link TODAY_DAY_ORDER} position. Ties — two days that
 * have never been moved, or a hand-edited plan with duplicate numbers — fall back
 * to the shipped order too, so the list is always all of DAY_TYPES exactly once.
 */
export function dayOrder(plan: Plan): DayType[] {
  const shipped = (t: DayType) => {
    const i = TODAY_DAY_ORDER.indexOf(t)
    return i < 0 ? TODAY_DAY_ORDER.length : i
  }
  return [...DAY_TYPES].sort((a, b) => {
    const oa = plan[a]?.order ?? shipped(a)
    const ob = plan[b]?.order ?? shipped(b)
    return oa === ob ? shipped(a) - shipped(b) : oa - ob
  })
}

/**
 * A copy of the plan with the days numbered into `order`. Every day is numbered,
 * including ones that keep their place, so the arrangement can't be half-stated —
 * a day left without a number would otherwise be sorted by where it once shipped.
 */
export function withDayOrder(plan: Plan, order: DayType[]): Plan {
  const positions = [...order, ...DAY_TYPES.filter((t) => !order.includes(t))]
  const next = { ...plan }
  positions.forEach((type, i) => {
    if (next[type]) next[type] = { ...next[type], order: i }
  })
  return next
}

/**
 * Human-readable rep range, e.g. "6–10", "12", or "20+".
 *
 * A movement whose reps are the ladder gets the open-ended form: there's no weight
 * to earn by reaching the top of its range — either because the stack has run out
 * or because the movement can't be loaded at all — so the reps go on climbing past
 * it and a closed range would be describing a ceiling that isn't there (see
 * {@link PlannedExercise.weightCapLbs} and {@link PlannedExercise.repLadder}).
 *
 * A capped movement is only open-ended once it's AT the cap — a curl with a cap of
 * 100 and 60 on the bar still has weight to earn, and its range still closes at
 * the top (see progression.nextTarget). So the label takes the load it's being
 * read at, `weightLbs`; without one, a cap it can't tell is reached shows the
 * range as it is. A movement that can't be loaded at all is open-ended regardless.
 */
export function repRangeLabel(
  e: Pick<PlannedExercise, 'repMin' | 'repMax' | 'weightCapLbs' | 'repLadder'>,
  weightLbs?: number | null,
): string {
  const atCap = e.weightCapLbs != null && weightLbs != null && weightLbs >= e.weightCapLbs
  if (atCap || e.repLadder) return `${e.repMax}+`
  return e.repMin === e.repMax ? `${e.repMin}` : `${e.repMin}–${e.repMax}`
}

/**
 * A copy of `day` with one exercise's {@link PlannedExercise.circuitRestSec} set.
 *
 * `null` clears the field rather than storing a number, which is the only way to
 * get the built-in station timing back: `0` is a real setting ("no rest here"),
 * so the two can't share a value.
 */
export function withCircuitRest(day: DayPlan, key: string, sec: number | null): DayPlan {
  return {
    ...day,
    exercises: day.exercises.map((e) => {
      if (e.key !== key) return e
      if (sec != null) return { ...e, circuitRestSec: sec }
      const cleared = { ...e }
      delete cleared.circuitRestSec
      return cleared
    }),
  }
}

/**
 * A copy of `day` with {@link PlannedExercise.circuitRoundRestSec} set on every
 * station of one circuit.
 *
 * The whole circuit at once, unlike {@link withCircuitRest}, because the round
 * boundary isn't a property of any one station: whichever station happens to run
 * last is the one that wraps, and for a sided pair that's a different station every
 * session. Setting it in one place is also how it reads — "rest between rounds" is
 * one rest, not one per move.
 *
 * `null` clears it, handing the boundary back to the stations' own
 * {@link PlannedExercise.circuitRestSec} (see lib/rest.restBeforeNextSet).
 */
export function withCircuitRoundRest(
  day: DayPlan,
  circuit: string,
  sec: number | null,
): DayPlan {
  return {
    ...day,
    exercises: day.exercises.map((e) => {
      if (e.circuit !== circuit) return e
      if (sec != null) return { ...e, circuitRoundRestSec: sec }
      const cleared = { ...e }
      delete cleared.circuitRoundRestSec
      return cleared
    }),
  }
}

/**
 * All exercises across every day of the DEFAULT plan, for import matching + name
 * fallback. Keys repeat across days (leg press and bench appear on Full Body too),
 * so the first occurrence of each key wins.
 *
 * The retired hanging raise, neck extension and dumbbell overhead press, the
 * incline dumbbell curl and the Stretch + Core session's mat sit-up are appended
 * last: none is a movement a training day prescribes (see HANGING_RAISE,
 * NECK_EXTENSION, DB_OVERHEAD_PRESS, INCLINE_DUMBBELL_CURL, STRETCH_CORE), so
 * nothing else would give them a name to chart
 * under — and the sit-up coming last is what makes an old log that just says
 * "weighted sit-ups" resolve to the incline one the training days train, which is
 * what such a log meant.
 */
export const ALL_EXERCISES: PlannedExercise[] = (() => {
  const seen = new Set<string>()
  const out: PlannedExercise[] = []
  for (const e of [
    ...DEFAULT_PLAN.push.exercises,
    ...DEFAULT_PLAN.pull.exercises,
    ...DEFAULT_PLAN.fullbody.exercises,
    HANGING_RAISE,
    NECK_EXTENSION,
    DB_OVERHEAD_PRESS,
    INCLINE_DUMBBELL_CURL,
    HIP_THRUST,
    RKC_PLANK,
    STRETCH_CORE,
  ]) {
    if (seen.has(e.key)) continue
    seen.add(e.key)
    out.push(e)
  }
  return out
})()

/**
 * The heaviest load a shipped movement can be given, or undefined when it has no
 * ceiling (see PlannedExercise.weightCapLbs). Read off the defaults rather than
 * the live plan because the cap is program design, not preference: a stored plan
 * always takes it from the defaults (see mergeDayExercises), so the two agree, and
 * a goal built without a plan in hand (see goals.buildGoals) still knows where
 * its lift tops out.
 */
export function defaultWeightCap(key: string): number | undefined {
  return ALL_EXERCISES.find((e) => e.key === key)?.weightCapLbs
}

/**
 * Day labels the defaults used to ship with. A plan saved under an old name
 * keeps that label forever, so a rename here would never reach a device that
 * had already stored one — these get upgraded to the current default instead.
 * A label the user actually chose is left alone.
 */
const LEGACY_LABELS: Record<DayType, string[]> = {
  push: ['Push Day', 'Push', 'push'],
  pull: ['Pull + Legs Day', 'Pull + Legs'],
  fullbody: ['Full Body', 'Full Body Day'],
}

/**
 * Exercise names the defaults used to ship with, per key. Same problem as
 * LEGACY_LABELS: mergeDayExercises only re-adopts a default name when the stored
 * one differs by case alone, so a genuine rename (hanging LEG raise → hanging
 * KNEE raise) would otherwise look like a user edit and never reach a device
 * that had already saved a plan.
 */
const LEGACY_EXERCISE_NAMES: Record<string, string[]> = {
  [HANGING_RAISE_KEY]: ['hanging leg raise'],
  // Named plainly while it was the only weighted sit-up in the app. Now that the
  // stretch has its own on the mat, the training days' one says which bench it's
  // done on (see MAT_SITUP_KEY).
  weighted_situp: ['weighted sit-up'],
  // What the pull + legs day's curl slot was called while it was taken for a
  // dumbbell movement (see PREACHER_CURL_KEY).
  [PREACHER_CURL_KEY]: ['incline dumbbell curl'],
}

/**
 * Same idea again, for the weight step. The two-dumbbell movements shipped
 * stepping in 5s before {@link PlannedExercise.dumbbellPair} was understood, and
 * that's half a step — a pair of dumbbells only changes 10 lbs at a time. A
 * stored 5 on one of these is the old default rather than a choice, so it follows
 * the defaults up to 10; any other number is the user's own and is left alone.
 */
const LEGACY_EXERCISE_INCREMENTS: Record<string, number[]> = {
  db_overhead_press: [5],
  hammer_curl: [5],
  // Shipped as pound steps before the cable stack was read as the 1–15 setting it is.
  cable_crunch: [5],
  tricep_pushdown: [2.5],
  overhead_tricep_ext: [2.5],
  lateral_raise_l: [2.5],
  lateral_raise_r: [2.5],
  // Shipped as barbell steps before the presses were read as the dumbbell lifts
  // they are (see DUMBBELL_PAIR).
  flat_bench: [5],
  incline_bench: [5],
}

/** Same idea as LEGACY_EXERCISE_NAMES, for the display group. */
const LEGACY_EXERCISE_GROUPS: Record<string, string[]> = {
  db_overhead_press: ['shoulders & triceps'],
  tricep_pushdown: ['shoulders & triceps'],
  overhead_tricep_ext: ['shoulders & triceps'],
}

/**
 * Default exercises that have been retired from a day, per day type. A stored
 * day keeps the user's own exercises, so a removal here would never reach a
 * device that had already saved a plan — these are dropped explicitly instead.
 * Their logged history is untouched; only the plan entry goes away.
 */
const RETIRED_EXERCISES: Partial<Record<DayType, string[]>> = {
  // Superseded by the regular pull + legs day, which trains back properly; and
  // the both-arms lateral raise, now split into a left and a right station.
  //
  // Retirement is per day: the hanging raise and the dumbbell press each went
  // from this day first and from full body later (see below), and their logged
  // history is untouched either way.
  push: [
    'pullups_or_pulldown',
    'lateral_raise',
    HANGING_RAISE_KEY,
    'db_overhead_press',
    // The chest fly / pec deck. Seven sets of pressing across two variants, plus
    // three more on full body, is already more chest work than the fly was adding
    // to — and it was the slot that made the day run long. Its logged history
    // stays; only the plan entry goes.
    'iso_chest',
  ],
  pull: [
    // Cable ab pulldowns use the existing cable-crunch history.
    'cable_pulldown',
    // The barbell squat, replaced by the leg press on both leg days: there's no
    // rack to squat in. Retiring it rather than leaving it means a device that
    // already saved a plan doesn't end up prescribing both.
    'barbell_squat',
    // The hip machines. Two more machines and six more sets for the two muscles
    // the day was least interested in training, and the leg press already works
    // both through the range it moves them in.
    'leg_adductor',
    'leg_abductor',
    // The row. Back is trained by four sets of weighted pull-ups here, which is
    // the movement worth the day's pulling volume; two sets of a row on the end
    // were the part of the day that got dropped when time ran short anyway.
    'cable_row',
    // Replaced by the weighted sit-up, as on push. Still shipped on full body.
    HANGING_RAISE_KEY,
    // The hand-added Copenhagen plank, now shipped as a left and a right station
    // (see COPENHAGEN_HOLD_SEC). It was only ever a custom entry, so what it was
    // keyed as depends on the name it was added under — the plausible slugs are all
    // listed, and a key nothing ever stored costs nothing to retire. Its logged
    // history stays either way; only the plan entry goes.
    'copenhagen_plank',
    'copenhagen_planks',
    'copenhagen',
    'copenhagen_side_plank',
    'copenhagen_plank_hold',
    // The sideways leg raise, same story as the plank above: a hand-added entry
    // until it shipped as a left and a right station, so which key it's under
    // depends on the name it was added with. Every plausible slug is listed, and
    // retiring one nothing ever stored costs nothing. The logged history stays.
    'sideways_leg_raise',
    'sideways_leg_raises',
    'side_leg_raise',
    'side_leg_raises',
    'lateral_leg_raise',
    'hip_abduction',
    // The calf raise. It had reached the whole stack and was climbing in reps with
    // no top, so every week it took a little longer, for a muscle none of the goals
    // read. Cut when the day had grown too long to want to finish.
    'calf_raise',
    // Neck extension: it felt like it barely worked, and the flexion it was paired
    // with takes its minutes on a second day instead (see NECK_FLEXION).
    NECK_EXTENSION_KEY,
  ],
  fullbody: [
    'barbell_squat',
    // The hanging raise's last day. The ab block that opens every day replaced it
    // (see AB_BLOCK); its logged history stays, and still reads for graduation.
    HANGING_RAISE_KEY,
    // The dumbbell overhead press's last day: the cable lateral raise has the
    // shoulder slot (see DB_OVERHEAD_PRESS). Listed so a stored plan doesn't keep
    // it on as though it were a movement added by hand.
    DB_OVERHEAD_PRESS_KEY,
    // Revision 22's preacher curl machine, here for a day under a key of its own.
    // The machine is pull + legs' curl (see PREACHER_CURL_KEY); listed so a plan
    // stored while that revision was live doesn't keep it on as a movement added
    // by hand, beside the hammer curl that has the slot back.
    GUESSED_PREACHER_CURL_KEY,
  ],
}

/**
 * The load fields a stored exercise carries through the merge: its own max, unit
 * and step once they were set in the plan editor ({@link PlannedExercise.loadSetByUser}),
 * else the defaults' max and unit (the step is settled by the caller).
 */
function userLoad(
  stored: PlannedExercise,
  def: PlannedExercise,
): Pick<PlannedExercise, 'weightCapLbs' | 'stackSetting'> & Partial<Pick<PlannedExercise, 'increment' | 'loadSetByUser'>> {
  if (!stored.loadSetByUser) return { weightCapLbs: def.weightCapLbs, stackSetting: def.stackSetting }
  return {
    weightCapLbs: stored.weightCapLbs,
    stackSetting: stored.stackSetting,
    increment: stored.increment ?? def.increment,
    loadSetByUser: true,
  }
}

/**
 * The short count and the variant deltas a stored exercise carries through the
 * merge: its own once they were set by the user ({@link PlannedExercise.shapeSetByUser}),
 * else the defaults', as program design.
 */
function userShape(
  stored: PlannedExercise,
  def: PlannedExercise,
): Pick<PlannedExercise, 'shortSets' | 'byVariant'> & Partial<Pick<PlannedExercise, 'shapeSetByUser'>> {
  if (!stored.shapeSetByUser) return { shortSets: def.shortSets, byVariant: def.byVariant }
  return { shortSets: stored.shortSets, byVariant: stored.byVariant, shapeSetByUser: true }
}

/**
 * Merge the default exercise list into a stored day's list: the user's own
 * exercises (with their edits and ordering) are kept untouched, and any default
 * exercise the stored day is missing — e.g. a newly shipped move like Lateral
 * Raise — is spliced in next to its default neighbour so it lands in a sensible
 * spot. Existing (possibly customized) exercises are never overwritten.
 */
function mergeDayExercises(
  defaults: PlannedExercise[],
  stored: PlannedExercise[],
  retired: string[] = [],
  /**
   * A shipped restructure the stored day hasn't seen yet: re-adopt the defaults'
   * order and numbers for exercises the defaults own, keeping only the user's own
   * added exercises. See PLAN_REVISION.
   */
  restructure = false,
  /** Shipped exercises the user deleted; see {@link DayPlan.removed}. */
  removed: string[] = [],
): PlannedExercise[] {
  const retiredSet = new Set(retired)
  // A deletion outranks both ways a default gets re-adopted: the splice below and
  // a restructure's wholesale re-adoption. A restructure is a change of shipped
  // programming, not grounds to hand back a movement that was turned down.
  //
  // It also outranks the stored list itself. A deletion has to hold against a copy
  // that still lists the movement — the fetched one from a device that hadn't made
  // the deletion yet, which is the copy that kept resurrecting it. Safe because a
  // deletion is taken back by clearing the key rather than by re-listing the
  // exercise, so a plan never says both at once (see lib/planTools).
  const goneSet = new Set([...retiredSet, ...removed])
  if (restructure) {
    const defaultKeys = new Set(defaults.map((e) => e.key))
    // Exercises the user added themselves are theirs to keep; they go after the
    // shipped list rather than being dropped.
    const custom = stored.filter((e) => !defaultKeys.has(e.key) && !goneSet.has(e.key))
    // A max and unit set in the plan editor are the user's equipment, not shipped
    // programming, so they hold through a restructure too.
    const storedByKey = new Map(stored.map((e) => [e.key, e]))
    const adopted = defaults
      .filter((e) => !goneSet.has(e.key))
      .map((d) => {
        const s = storedByKey.get(d.key)
        return { ...d, ...(s?.loadSetByUser ? userLoad(s, d) : {}), ...(s ? userShape(s, d) : {}) }
      })
    return [...adopted, ...custom]
  }
  const kept = stored.filter((e) => !goneSet.has(e.key))
  const storedKeys = new Set(kept.map((e) => e.key))
  // Re-adopt the default name/group/weight step when a stored one differs only by
  // case (so a device that saved the old Title Case names picks up the lowercase
  // ones) or when it still matches a value the defaults used to ship with. A name
  // or a step the user actually chose reads as neither and is left alone.
  //
  // The structural fields (circuit, sharedLoad, dumbbellPair, side, byVariant,
  // shortSets, repsOnly, weightCapLbs, stackSetting, repLadder, timed, roundScreen) are program design
  // rather than user preference, and the plan editor doesn't expose them, so they
  // come from the defaults (the short count and the variant deltas only until the
  // user sets them, see userShape) — otherwise a stored day would never pick up
  // the arm circuit, the raise's shared pin, which arm a raise trains, the push A/B
  // split, the calf machine's ceiling, that a movement climbs in reps because it
  // can't be loaded, that a plank is held for seconds rather than counted in reps,
  // or that a circuit is done a round at a time.
  //
  // The round rest is the exception among the circuit fields: like `circuitRestSec`
  // it's editable from the session menu, so a stored value is the user's own and is
  // kept. A restructure still re-adopts it, which is how the shipped value arrives.
  const out = kept.map((e) => {
    const def = defaults.find((d) => d.key === e.key)
    if (!def) return e
    const wasDefaultName =
      def.name.toLowerCase() === e.name.toLowerCase() ||
      (LEGACY_EXERCISE_NAMES[e.key] ?? []).some((n) => n.toLowerCase() === e.name.toLowerCase())
    const wasDefaultGroup =
      def.group.toLowerCase() === e.group.toLowerCase() ||
      (LEGACY_EXERCISE_GROUPS[e.key] ?? []).some((g) => g.toLowerCase() === e.group.toLowerCase())
    const wasDefaultIncrement =
      e.increment != null && (LEGACY_EXERCISE_INCREMENTS[e.key] ?? []).includes(e.increment)
    return {
      ...e,
      name: wasDefaultName ? def.name : e.name,
      group: wasDefaultGroup ? def.group : e.group,
      increment: wasDefaultIncrement ? def.increment : e.increment,
      circuit: def.circuit,
      sharedLoad: def.sharedLoad,
      dumbbellPair: def.dumbbellPair,
      side: def.side,
      // Unless they were set by the user, which makes them the user's own.
      ...userShape(e, def),
      repsOnly: def.repsOnly,
      // Unless they were set in the plan editor, which makes them the user's own.
      ...userLoad(e, def),
      repLadder: def.repLadder,
      timed: def.timed,
      roundScreen: def.roundScreen,
    }
  })
  defaults.forEach((def, i) => {
    if (storedKeys.has(def.key) || goneSet.has(def.key)) return
    // Insert after the nearest earlier default exercise that the stored list has,
    // so a new move keeps its intended neighbour; otherwise append.
    let insertAt = out.length
    for (let j = i - 1; j >= 0; j--) {
      const idx = out.findIndex((e) => e.key === defaults[j].key)
      if (idx >= 0) {
        insertAt = idx + 1
        break
      }
    }
    out.splice(insertAt, 0, { ...def })
  })
  return out
}

/**
 * Merge a stored/fetched plan onto the defaults so a day saved before a new
 * exercise shipped still gains that exercise. Stored days/exercises win; missing
 * ones fall back to the default. Only the current DAY_TYPES are kept, so a plan
 * saved with a now-removed day (e.g. the old standalone `abs`/Core day) has that
 * day silently dropped rather than resurfacing a stale button.
 *
 * `storedRevision` is the {@link PLAN_REVISION} the stored plan was last
 * reconciled with (absent for plans saved before revisions existed). When it's
 * behind, the plan has missed a shipped restructure, so the days the defaults own
 * are re-adopted whole — order and numbers included — and only the user's own
 * added exercises are carried across. Without that, a deliberate programming
 * change like the arm circuit or four sets of core would never reach a device that
 * had already saved a plan.
 */
export function withPlanDefaults(
  p: Partial<Plan> | null | undefined,
  storedRevision?: number,
): Plan {
  const stored = (p ?? {}) as Partial<Record<string, DayPlan>>
  const restructure = (storedRevision ?? 0) < PLAN_REVISION
  const merged = {} as Plan
  for (const type of DAY_TYPES) {
    const storedDay = stored[type]
    if (storedDay?.custom) {
      merged[type] = storedDay
      continue
    }
    const day = storedDay ?? DEFAULT_PLAN[type]
    // Deletions are pruned to the keys the defaults still ship, since those are
    // the only ones anything would put back — a movement the defaults have since
    // retired needs no headstone, and the list is written back on every save.
    const removed = readRemoved(storedDay).filter((key) =>
      DEFAULT_PLAN[type].exercises.some((e) => e.key === key),
    )
    // A day taken from storage keeps its exercises but gains any new defaults.
    const exercises = storedDay
      ? mergeDayExercises(
          DEFAULT_PLAN[type].exercises,
          day.exercises,
          RETIRED_EXERCISES[type],
          restructure,
          removed,
        )
      : day.exercises
    // A restructure also restores the shipped label, since a stored one may name a
    // day whose contents have changed ("push" for what is now push + core).
    const label =
      restructure || LEGACY_LABELS[type].includes(day.label) ? DEFAULT_PLAN[type].label : day.label
    // Repair slug-as-name entries on the way through, so a plan already saved with
    // one stops showing the raw key everywhere it's read.
    const named = exercises.map((e) => {
      const name = displayName(e)
      return name === e.name ? e : { ...e, name }
    })
    merged[type] = { ...day, type, label, exercises: named }
    // Left off entirely when there's nothing to record, so a plan that has never
    // had a deletion doesn't start carrying an empty array around.
    if (removed.length) merged[type].removed = removed
    else delete merged[type].removed
  }
  return merged
}

/** A day's {@link DayPlan.removed}, tolerating the shapes storage can hand back. */
function readRemoved(day: DayPlan | undefined): string[] {
  if (!day || !Array.isArray(day.removed)) return []
  return day.removed.filter((key): key is string => typeof key === 'string' && key !== '')
}

/**
 * A fetched plan with each day's deletions unioned with what this device already
 * knew was deleted.
 *
 * The backend keeps the plan as one JSON blob, so `removed` normally survives the
 * round trip. What doesn't survive is a copy pushed before this shipped, or from a
 * device that hasn't updated: it carries no list, and merging it would splice every
 * deleted default back in and then save that. Deletions are unioned rather than
 * overwritten for the same reason a lock is (see lib/settingsSync) — a device can
 * only report the removals it knows about, never that another device's are stale.
 */
export function withRemovedFrom(fetched: Partial<Plan>, local: Plan): Partial<Plan> {
  const out: Partial<Record<DayType, DayPlan>> = { ...fetched }
  for (const type of DAY_TYPES) {
    const day = out[type]
    if (!day) continue
    const removed = [...new Set([...readRemoved(day), ...readRemoved(local[type])])]
    out[type] = removed.length ? { ...day, removed } : day
  }
  return out
}

/**
 * Extra names that should resolve to an exercise key when matching imported logs.
 * The hanging-raise slot is the main case: it's named for knee raises today and
 * full leg raises later, and an old log could call it either.
 */
export const EXERCISE_ALIASES: Record<string, string[]> = {
  [HANGING_RAISE_KEY]: ['hanging leg raise', 'leg raise', 'knee raise', 'hanging raise'],
  iso_chest: ['pec fly', 'pec deck', 'chest fly'],
  db_overhead_press: ['shoulder press', 'overhead press'],
  // "situp" written closed up is one token where the display name is two ("sit-up"
  // normalizes to "sit up"), so it needs saying explicitly. The unqualified names
  // stay with the incline key: a log that just says "weighted sit-ups" is a
  // training day's, since the mat ones only ever came out of a stretch. The bare
  // "overhead press" stays with the dumbbell key for the same reason — that's what
  // every log written before the machine took over the push day meant.
  weighted_situp: ['situp', 'weighted situp', 'weighted sit-up', 'incline situp'],
  cable_pulldown: ['cable pulldown', 'lat pulldown', 'lat pull down'],
  [MAT_SITUP_KEY]: ['mat situp', 'mat weighted situp', 'floor situp', 'yoga mat situp'],
  machine_overhead_press: ['machine shoulder press'],
  // What the machine is called on its own placard, and what it gets called.
  [PREACHER_CURL_KEY]: ['preacher curl', 'prayer curl', 'arm curl', 'arm curl machine'],
}

/**
 * Display names for movements the defaults have retired (see RETIRED_EXERCISES).
 * The plan entry goes away but the logged history stays, so PRs, the challenge
 * readout and the AI prompt all still ask for these keys by name.
 */
const RETIRED_EXERCISE_NAMES: Record<string, string> = {
  cable_pulldown: 'cable pull down',
  lateral_raise: 'lateral raise',
  pullups_or_pulldown: 'weighted pull-ups or lat pulldown',
  barbell_squat: 'barbell squat',
  leg_adductor: 'leg adductor machine',
  leg_abductor: 'leg abductor machine',
  // Spaced-out keys would read "cable row" and lose the grip, which is the part
  // that says which row the logged sessions were.
  cable_row: 'cable row (neutral grip)',
  iso_chest: 'chest fly / pec deck',
  calf_raise: 'calf raise',
  // Written closed up, so spacing the key out would read "deadbug".
  [DEAD_BUG_KEY]: 'dead bug',
}

/**
 * A key spaced back out into words: `lateral_raise` -> `lateral raise`. The
 * last-resort display name for a movement nothing else knows, and the repair for
 * a stored name that is really just a key (see {@link displayName}).
 */
export function unslugKey(key: string): string {
  return key.replace(/[_-]+/g, ' ').trim()
}

/**
 * Lookup an exercise's display name by key: the plan defaults first, then the
 * retired movements above. A key that's in neither — one the user added, or one
 * that arrived from an import — has its separators spaced out rather than being
 * shown raw, so no exercise ever surfaces with its underscores intact.
 */
export function exerciseName(key: string): string {
  return (
    ALL_EXERCISES.find((e) => e.key === key)?.name ??
    RETIRED_EXERCISE_NAMES[key] ??
    unslugKey(key)
  )
}

/**
 * The name a stored plan exercise should show. An exercise added through the AI
 * chat can land with its key as its name (`lateral_raise`), and once that's saved
 * the key is what every screen reads — the plan editor, the session, PRs. A blank
 * name or a name identical to a separator-bearing key is that mistake rather than
 * a choice, so both are spaced back out; a name the user picked is left alone.
 */
function displayName(e: PlannedExercise): string {
  const name = typeof e.name === 'string' ? e.name.trim() : ''
  if (name && name !== e.key) return name
  return exerciseName(e.key)
}

/**
 * Keys of every exercise that trains the core, across all days of the plan —
 * matched by group ("Abs" or "Core") so ab work counts wherever it's logged
 * (e.g. cable crunches / hanging leg raises on Push day, or a Core session),
 * not just the dedicated Core-day move. Derived from the live plan so edits and
 * added ab exercises are picked up automatically.
 */
export function absExerciseKeys(plan: Plan): Set<string> {
  // Neither the retired dead bug, the retired hanging raise, nor the Stretch +
  // Core session's mat sit-up is on any day of the plan, so all three are seeded
  // explicitly — the reps they log are core reps, and the combined series would
  // otherwise lose them. The raise logged yesterday is also ab work the day after
  // has to know about (see lib/absRest).
  const keys = new Set<string>([DEAD_BUG_KEY, HANGING_RAISE_KEY, MAT_SITUP_KEY])
  for (const day of Object.values(plan)) {
    for (const e of day.exercises) {
      if (/^(abs|core)$/i.test(e.group)) keys.add(e.key)
    }
  }
  return keys
}

/** Retired movements that trained the legs, for {@link legExerciseKeys}. */
const RETIRED_LEG_KEYS = ['barbell_squat', 'leg_adductor', 'leg_abductor', 'calf_raise']

/** Display groups that name lower-body work, for {@link legExerciseKeys}. */
const LEG_GROUP_RE = /^(legs?|quads?|hamstrings?|glutes?|calf|calves)$/i

/**
 * Keys of every exercise that trains the legs, matched by group the same way
 * {@link absExerciseKeys} matches core work, so a lower-body movement the user
 * adds is picked up automatically.
 *
 * The defaults' own leg movements are seeded regardless of how the live plan
 * groups them: a squat filed under "compound" is still leg work, and the point of
 * the set is to keep lower-body progress from standing in for what a progress
 * photo actually shows (see lib/photoReminder). So are the leg movements the
 * defaults have retired, whose logged history goes on being read.
 */
export function legExerciseKeys(plan: Plan): Set<string> {
  const keys = new Set<string>([
    ...DEFAULT_PLAN.pull.exercises.filter((e) => LEG_GROUP_RE.test(e.group)).map((e) => e.key),
    ...RETIRED_LEG_KEYS,
  ])
  for (const day of Object.values(plan)) {
    for (const e of day.exercises) {
      if (LEG_GROUP_RE.test(e.group)) keys.add(e.key)
    }
  }
  return keys
}

/**
 * A day's exercise list as it should actually be performed, with the variant's
 * set counts and ordering applied. `variant` is null for days that don't run A/B
 * variants, in which case the list is returned untouched.
 */
export function variantExercises(day: DayPlan, variant: VariantKey | null): PlannedExercise[] {
  if (variant == null) return day.exercises

  // Set counts first — a pure per-exercise substitution, for the full count and
  // the short one alike.
  const out = day.exercises.map((ex) => {
    const o = ex.byVariant?.[variant]
    if (!o || (o.sets == null && o.shortSets == null)) return ex
    return {
      ...ex,
      ...(o.sets != null ? { sets: o.sets } : {}),
      ...(o.shortSets != null ? { shortSets: o.shortSets } : {}),
    }
  })

  // Then the swaps. Each pair is applied once (guarded by `done`), so declaring it
  // on both sides — or on neither — behaves the same, and an exercise the day no
  // longer contains is simply skipped.
  const done = new Set<string>()
  for (const ex of day.exercises) {
    const partnerKey = ex.byVariant?.[variant]?.swapWith
    if (!partnerKey || done.has(ex.key) || done.has(partnerKey)) continue
    const i = out.findIndex((e) => e.key === ex.key)
    const j = out.findIndex((e) => e.key === partnerKey)
    if (i < 0 || j < 0) continue
    ;[out[i], out[j]] = [out[j], out[i]]
    done.add(ex.key)
    done.add(partnerKey)
  }
  return out
}

/**
 * A day's exercise list in its SHORT form (see {@link SessionLength}): the
 * movements with a short count of zero left out, and the rest cut to their short
 * count. Applied after {@link variantExercises}, so a variant's own short count is
 * what's read. The count is capped at the full one rather than trusted outright —
 * a day the user has edited down to two sets doesn't run three in its short form
 * — and a movement with no short count runs as it does on the full day.
 *
 * Only `'short'` cuts anything: `'full'` returns the list untouched, and so does
 * nothing at all — a session saved before lengths existed is the whole day.
 */
export function shortExercises(
  exercises: PlannedExercise[],
  length: SessionLength | null | undefined,
): PlannedExercise[] {
  if (length !== 'short') return exercises
  return exercises.flatMap((e) => {
    if (e.shortSets == null) return [e]
    const sets = Math.min(e.sets, Math.max(0, Math.floor(e.shortSets)))
    if (sets <= 0) return []
    return sets === e.sets ? [e] : [{ ...e, sets }]
  })
}

/**
 * The same list with each one-limb-at-a-time pair ordered so `side` goes first.
 *
 * A sided movement ships as two entries — left then right — and the arm that leads
 * is the one done fresh, before the other side (and, inside the arm circuit, before
 * another trip round the stations). Flipping which of the two leads every session
 * is what keeps that advantage from always landing on the same arm; the caller
 * decides whose turn it is (see lib/pushSide).
 *
 * The two halves needn't be neighbours: in the arm circuit a tricep station sits
 * between them, so the arms land on opposite halves of every round. A pair is
 * therefore a sided entry plus the next one facing the other way, and the scan
 * resumes past that second half — so two unrelated sided movements in one day
 * still can't reorder each other. `side` is one side for every pair, or a side
 * per exercise key so each pair takes its own turn (either half's key answers for
 * the pair, and a pair with no answer stays as declared). Null leaves the list
 * exactly as the plan declares it.
 */
export function sideOrderedExercises(
  exercises: PlannedExercise[],
  side: Side | Partial<Record<string, Side>> | null | undefined,
): PlannedExercise[] {
  if (side == null) return exercises
  const out = [...exercises]
  for (let i = 0; i < out.length; i++) {
    const a = out[i]
    if (!a.side) continue
    const j = out.findIndex((e, k) => k > i && e.side && e.side !== a.side)
    if (j < 0) continue
    // Trade the pair's two positions, leaving whatever sits between them put.
    const lead = typeof side === 'string' ? side : side[a.key] ?? side[out[j].key]
    if (lead && a.side !== lead) [out[i], out[j]] = [out[j], out[i]]
    // Past the pair either way — its second half isn't the start of another one.
    i = j
  }
  return out
}

/** Backwards-compatible alias for modules still importing PLAN. */
export const PLAN = DEFAULT_PLAN
