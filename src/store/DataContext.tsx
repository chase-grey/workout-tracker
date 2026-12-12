import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { v4 as uuid } from 'uuid'
import type { BodyWeightEntry, StreakState, WorkoutRow, WorkoutSession } from '../types'
import { storage, type QueuedWrite, type Settings } from '../services/storage'
import { dequeued, enqueued, newWrite, type WritePayload } from '../lib/outbox'
import { mergeSettings, sameSyncedSettings, syncablePart } from '../lib/settingsSync'
import { needsOwnerCheck, repairedOwnerProfile, settingsForSignIn } from '../lib/accountProfile'
import { api } from '../services/api'
import { reportSaveFailures } from '../services/saveErrors'
import {
  GIVE_UP_AFTER_UNANSWERED, retryDelayMs, summarizeFailures, unansweredRun, type SaveFailure,
} from '../lib/saveFailure'
import { reconcileBodyWeights } from '../lib/bodyWeightSync'
import { reconcileWorkouts } from '../lib/workoutSync'
import { CORE_SESSION_NOTE, sessionToRows, trainingDates } from '../lib/session'
import { withMatSitups } from '../lib/stretchCore'
import { withRenamedKeys } from '../lib/renamedKeys'
import { DAY_TYPES, STRETCH_CORE } from '../config/plan'
import { maxAttemptRow } from '../lib/maxAttempt'
import { normalizeWeekStart, setWeekStartDay, toISODate, weekStartISO } from '../lib/dates'
import { withPlanDefaults, withRemovedFrom, type Plan } from '../config/plan'
import type { FlexBlock } from '../config/flexPlan'
import type { FlexRoutineKey } from '../config/flexRoutines'
import type { CoreSet } from '../lib/flexSteps'
import { dedupeFlexByDate, type FlexEntry } from '../lib/flex'
import {
  calorieHitDates,
  calorieGoalOn,
  coalesceHelping,
  macrosForDate,
  MACROS,
  type MacroGrams,
  recordHelping,
  mergeCaloriesByDate,
  setDayTotal,
  totalForDate,
  type CalorieEntry,
} from '../lib/calories'
import { dedupeMeasurementsByDate, type MeasurementEntry } from '../lib/bodyComp'
import {
  applySessionSamples,
  isSaneDuration,
  mergeDurations,
  mergeExerciseAverages,
  normalizeExerciseAverages,
  type ExerciseAverages,
  type SessionDuration,
  type SessionTimeSamples,
  type WorkoutSplit,
} from '../lib/estimate'
import { sessionChallenges, metBaselines, type ChallengeOpts } from '../lib/challenge'
import { MEASUREMENT_HISTORY } from '../config/body'
import {
  weeklyStreakHistory,
  currentWeeklyGoals,
  type WeeklyGoalConfig,
  type WeekResult,
} from '../lib/weeklyStreak'
import { useCelebrate } from './CelebrationContext'
import {
  achievementCelebration,
  calorieGoalCelebration,
  composeCelebration,
  currentWeekCounts,
  detectPRs,
  newlyEarned,
  stretchDoneCelebration,
  type Celebration,
  type PR,
  type WeekCounts,
} from '../lib/celebration'
import {
  anglePRs as detectAnglePRs,
  completedFlexGoals,
  flexAngleCelebrations,
  type AnglePR,
  type CompletedFlexGoal,
} from '../lib/flexCelebration'
import { newRecords, type RecordSnapshot } from '../lib/records'
import { goalPaceNotes, type GoalPaceNote } from '../lib/goalPace'
import { graduationNote } from '../lib/graduation'
import { applyNotesEdit, type NotesEdit } from '../lib/discomfort'
import { cardioDates, mergeCardio, type CardioEntry } from '../lib/cardio'
import { activeDietDirection, setActiveCardioPlan, setActiveProfile } from '../lib/profileStore'
import { setActiveRules } from '../lib/rulesStore'
import { checkpointCelebration, newlyHitCheckpoints } from '../lib/cardioPlan'
import { ownerFlavour } from '../lib/profile'
import { stretchSessionDates } from '../lib/stretchRotation'

export type WeekProgress = {
  workouts: number
  flex: number
  calDays: number
  cardio: number
}

/**
 * Wall-clock split of a finished workout, measured by the guided flow, plus what
 * the estimator had projected that same workout would cost. The projection is
 * optional: a session finished by anything that doesn't price its own steps
 * simply has nothing to compare against.
 */
export type SessionDurationInput = {
  totalSec: number
  restSec: number
  projected?: WorkoutSplit
}

/**
 * Everything the full-screen workout-finish recap needs: PRs and new baselines
 * hit this session (the headline), the time split, and the "ambient" weekly-goal
 * / all-time-record celebration to play once the recap is dismissed.
 */
export type WorkoutFinishSummary = {
  prs: PR[]
  baselines: string[]
  totalSec: number
  activeSec: number
  restSec: number
  /** What the estimator expected that split to be, when it had a say. */
  projected: WorkoutSplit | null
  ambient: Celebration | null
  /**
   * How this session moved the locked goals it touched — whether it gained or
   * lost ground against the projection each goal committed to.
   */
  goalPace: GoalPaceNote[]
  /** One-off notes earned by this session (e.g. graduating to full leg raises). */
  notes: string[]
}

/** A finished Stretch + Core session, as handed to `finishStretch`. */
export type StretchFinishInput = {
  routine: FlexRoutineKey
  startSide?: 'left' | 'right'
  /** Whether the core block was part of the session (see stretchCore). */
  withCore: boolean
  /** The core sets actually completed, in order. */
  coreSets: CoreSet[]
  /** The exercise those sets were of, when it isn't the core block's sit-up. */
  coreExercise?: string
  /** The open holds held, by exercise, each set's `reps` its seconds (see lib/holdChallenge). */
  holds?: { exercise: string; sets: CoreSet[] }[]
  /** The wall clock, absent for a session whose start was never recorded. */
  duration?: SessionDurationInput
}

/**
 * Everything the full-screen stretch-finish recap shows — the flexibility
 * counterpart of {@link WorkoutFinishSummary}, and deliberately the same shape
 * where the two sessions have the same thing to say.
 *
 * The headline is what the session earned: the poses whose all-time best today's
 * readings beat, the goals those readings crossed, and the core block's own PRs
 * (its sets are workout rows, so a heavier plate on the mat sit-up is a PR like
 * any other). Then the clock, split and set beside the projection. The weekly-goal
 * and all-time-record cheers ride back as `ambient` to play once the recap is
 * dismissed, so the recap owns the moment rather than competing with it.
 */
export type StretchFinishSummary = {
  routine: FlexRoutineKey
  /** Whether the core block was part of the session, which the title says. */
  withCore: boolean
  anglePRs: AnglePR[]
  flexGoals: CompletedFlexGoal[]
  prs: PR[]
  totalSec: number
  activeSec: number
  restSec: number
  /** What the routine was projected to cost, when there was a projection. */
  projected: WorkoutSplit | null
  ambient: Celebration | null
}

/** A flexibility log: a stretch-session marker (angles omitted) and/or measurements. */
export type FlexMeasurement = {
  splitDeg?: number | null
  coldSplitDeg?: number | null
  warmSplitDeg?: number | null
  tailorsLeftDeg?: number | null
  tailorsRightDeg?: number | null
  tailorsColdLeftDeg?: number | null
  tailorsColdRightDeg?: number | null
  tailorsWarmLeftDeg?: number | null
  tailorsWarmRightDeg?: number | null
  coldToeTouchDeg?: number | null
  warmToeTouchDeg?: number | null
  coldLegLiftLeftDeg?: number | null
  coldLegLiftRightDeg?: number | null
  warmLegLiftLeftDeg?: number | null
  warmLegLiftRightDeg?: number | null
  pelvicTiltDeg?: number | null
  /** The routine(s) this log completes — omitted by a pure measurement. */
  routines?: FlexRoutineKey[]
  startSides?: FlexEntry['startSides']
  note?: string
  /** The day it belongs to, when logged after the fact; today otherwise. */
  date?: string
}

/** The angle fields a measurement can carry — one non-null makes it a reading. */
const FLEX_ANGLE_KEYS = [
  'splitDeg',
  'coldSplitDeg',
  'warmSplitDeg',
  'tailorsLeftDeg',
  'tailorsRightDeg',
  'tailorsColdLeftDeg',
  'tailorsColdRightDeg',
  'tailorsWarmLeftDeg',
  'tailorsWarmRightDeg',
  'coldToeTouchDeg',
  'warmToeTouchDeg',
  'coldLegLiftLeftDeg',
  'coldLegLiftRightDeg',
  'warmLegLiftLeftDeg',
  'warmLegLiftRightDeg',
  'pelvicTiltDeg',
] as const

export type SyncState = 'idle' | 'syncing' | 'offline' | 'error'

type DataContextValue = {
  workouts: WorkoutRow[]
  bodyWeights: BodyWeightEntry[]
  flexEntries: FlexEntry[]
  calorieEntries: CalorieEntry[]
  measurements: MeasurementEntry[]
  durations: SessionDuration[]
  cardioEntries: CardioEntry[]
  exerciseAverages: ExerciseAverages
  settings: Settings
  plan: Plan
  /** The blocks of each stretch routine, keyed by routine. */
  flexPlans: Record<FlexRoutineKey, FlexBlock[]>
  sync: SyncState
  lastSync: string | null
  pendingWrites: number
  saveError: string | null
  /** Whether the outbox's standing failure was the network or the backend refusing (lib/saveFailure). */
  saveErrorKind: SaveFailure['kind'] | null
  /** When the outbox tries a network failure again by itself, as epoch ms. */
  nextRetryAt: number | null
  streaks: StreakState
  streakHistory: WeekResult[]
  weekProgress: WeekProgress
  goals: WeeklyGoalConfig
  saveSession: (s: WorkoutSession, duration?: SessionDurationInput) => Promise<WorkoutFinishSummary>
  flagDiscomfort: (edit: NotesEdit) => Promise<void>
  logBodyWeight: (weightLbs: number, date?: string) => Promise<void>
  /**
   * Record a flex entry — an angle measurement, or a completed stretch session —
   * and hand back the "ambient" weekly-goal / all-time-record cheer it earned.
   *
   * `quiet` says the caller has a recap screen of its own that owns the moment
   * (see `finishStretch`); left to itself, a completed session cheers here.
   */
  logFlex: (measurement: FlexMeasurement, opts?: { quiet?: boolean }) => Promise<Celebration | null>
  /** Add `calories` (and grams of `macros`) to a day's log; any may be 0. */
  logCalories: (calories: number, date?: string, macros?: MacroGrams) => Promise<void>
  /** `id` may be minted by the caller, so a one-tap log can be undone before its save lands. */
  logCardio: (entry: Omit<CardioEntry, 'id'> & { id?: string }) => Promise<void>
  deleteCardio: (id: string) => Promise<void>
  logMeasurement: (m: Omit<MeasurementEntry, 'date'> & { date?: string }) => Promise<void>
  logSessionDuration: (entry: SessionDuration) => Promise<void>
  logExerciseTimes: (samples: SessionTimeSamples) => Promise<void>
  /**
   * The core sets of a Stretch + Core session — see the implementation. Returns
   * the PRs they set, which the finish recap leads with.
   */
  logCore: (sets: CoreSet[], note?: string, exerciseKey?: string) => PR[]
  /** File a finished Stretch + Core session and hand back its recap. */
  finishStretch: (input: StretchFinishInput) => Promise<StretchFinishSummary>
  /** A single at `weightLbs` on `exerciseKey`, the way a strength goal is settled. */
  /**
   * Log the set that settles a goal: a single at `weightLbs`, or on a lift capped
   * short of its target the set at the cap for `reps` (see goals.attemptReps).
   */
  logMaxAttempt: (exerciseKey: string, weightLbs: number, reps?: number) => Promise<void>
  logProgressPhoto: () => void
  importData: (rows: WorkoutRow[], bodyWeights: BodyWeightEntry[]) => Promise<void>
  updateSettings: (s: Settings) => void
  /**
   * Sign this device in to an account that already exists, then pull it down.
   * See the implementation for why this is not `updateSettings`.
   */
  signInToAccount: (fields: Partial<Settings>) => Promise<void>
  /**
   * Sign one of the owner's own devices in to the owner's account, which already
   * exists: keep what is on the device, and read the account before writing to it.
   */
  signInAsOwner: (fields: Partial<Settings>) => Promise<void>
  updatePlan: (p: Plan) => void
  updateFlexPlan: (routine: FlexRoutineKey, blocks: FlexBlock[]) => void
  refresh: () => Promise<void>
}

/** Shortest gap between full pulls triggered by resuming or reconnecting. */
const PULL_COOLDOWN_MS = 5 * 60_000

const Ctx = createContext<DataContextValue | null>(null)

// Before the first render, so the goals the very first frame computes are the
// profile's own rather than the shipped ones (see lib/profileStore).
setActiveProfile(storage.loadSettings().profile)
setActiveCardioPlan(storage.loadSettings().cardioPlan)
setActiveRules(storage.loadSettings().planRules)
setWeekStartDay(storage.loadSettings().weekStartDay)

export function DataProvider({ children }: { children: ReactNode }) {
  const [workouts, setWorkouts] = useState<WorkoutRow[]>(() => storage.loadWorkouts())
  const [bodyWeights, setBodyWeights] = useState<BodyWeightEntry[]>(() => storage.loadBodyWeights())
  const [flexEntries, setFlexEntries] = useState<FlexEntry[]>(() => storage.loadFlex())
  const [calorieEntries, setCalorieEntries] = useState<CalorieEntry[]>(() => storage.loadCalories())
  const [measurements, setMeasurements] = useState<MeasurementEntry[]>(() => storage.loadMeasurements())
  const [durations, setDurations] = useState<SessionDuration[]>(() => storage.loadDurations())
  const [exerciseAverages, setExerciseAverages] = useState<ExerciseAverages>(() =>
    storage.loadExerciseAverages(),
  )
  const [cardioEntries, setCardioEntries] = useState<CardioEntry[]>(() => storage.loadCardio())
  const [settings, setSettings] = useState<Settings>(() => storage.loadSettings())
  // Kept in step on every render rather than in an effect: the memos below read
  // the profile through pure lib functions, and an effect would run after them.
  setActiveProfile(settings.profile)
  setActiveCardioPlan(settings.cardioPlan)
  setActiveRules(settings.planRules)
  // The day weeks start on is read the same unnamed way (see lib/dates), so it
  // is a dependency of every memo below that sorts dates into weeks.
  setWeekStartDay(settings.weekStartDay)
  const weekStart = normalizeWeekStart(settings.weekStartDay)
  const profile = settings.profile
  const cardioPlan = settings.cardioPlan
  const [plan, setPlan] = useState<Plan>(() => storage.loadPlan())
  const [flexPlans, setFlexPlans] = useState<Record<FlexRoutineKey, FlexBlock[]>>(() =>
    storage.loadFlexPlans(),
  )
  const [queue, setQueue] = useState<QueuedWrite[]>(() => storage.loadQueue())
  const [sync, setSync] = useState<SyncState>('idle')
  const [saveFailure, setSaveFailure] = useState<SaveFailure | null>(null)
  const [nextRetryAt, setNextRetryAt] = useState<number | null>(null)
  const [localSaveError, setLocalSaveError] = useState<string | null>(null)
  const [lastSync, setLastSync] = useState<string | null>(() => storage.loadLastSync())

  const { celebrate } = useCelebrate()

  // Weekly-goal celebrations earned when this-week counts move before → after.
  const weeklyCelebrations = useCallback((before: WeekCounts, after: WeekCounts): Celebration[] => {
    const goals = currentWeeklyGoals()
    return newlyEarned(before, after, goals).map((key) => achievementCelebration(key, after, goals))
  }, [])

  const workoutRevision = useRef(0)
  const persistWorkouts = useCallback((rows: WorkoutRow[]) => {
    workoutRevision.current += 1
    setWorkouts(rows)
    storage.saveWorkouts(rows)
  }, [])
  const weightRevision = useRef(0)
  const persistWeights = useCallback((e: BodyWeightEntry[]) => {
    weightRevision.current += 1
    setBodyWeights(e)
    storage.saveBodyWeights(e)
  }, [])
  const persistFlex = useCallback((e: FlexEntry[]) => {
    setFlexEntries(e)
    storage.saveFlex(e)
  }, [])
  const persistCalories = useCallback((e: CalorieEntry[]) => {
    setCalorieEntries(e)
    storage.saveCalories(e)
  }, [])
  // The dates of the calorie taps made since this loaded, oldest first, so a
  // refresh can tell which dates were written while its fetch was out.
  const calorieTaps = useRef<string[]>([])
  const measurementRevision = useRef(0)
  const persistMeasurements = useCallback((e: MeasurementEntry[]) => {
    measurementRevision.current += 1
    setMeasurements(e)
    storage.saveMeasurements(e)
  }, [])
  const persistDurations = useCallback((e: SessionDuration[]) => {
    setDurations(e)
    storage.saveDurations(e)
  }, [])
  const persistExerciseAverages = useCallback((a: ExerciseAverages) => {
    setExerciseAverages(a)
    storage.saveExerciseAverages(a)
  }, [])
  /**
   * Record a write in the outbox before anything is sent. Returns the queued
   * write so the caller can ask, once the outbox has been pushed, whether its
   * own entry made it — see `deliver`.
   */
  const enqueue = useCallback((payload: WritePayload): QueuedWrite => {
    const w = newWrite(payload, uuid())
    try {
      setQueue(storage.updateQueue((q) => enqueued(q, w)))
      setLocalSaveError(null)
    } catch {
      setLocalSaveError('Could not save on this device. Keep this app open and free up browser storage before trying again.')
      throw new Error('Local backup could not be saved')
    }
    return w
  }, [])

  // Push the outbox in order, dropping each write only once the backend has
  // taken it. A write that fails stays queued and the rest still go, unless the
  // backend has stopped answering altogether.
  const runFlush = useCallback(async () => {
    if (!api.isConfigured()) return
    const failures: { write: QueuedWrite; message: string }[] = []
    // Writes in a row that got no answer stop the push and leave the rest for
    // the retry (lib/saveFailure, issue #80).
    let unanswered = 0
    for (const w of storage.loadQueue()) {
      if (unanswered >= GIVE_UP_AFTER_UNANSWERED) break
      try {
        if (w.type === 'session') await api.postSession(w.rows)
        else if (w.type === 'notes') await api.postNotes(w.edit)
        else if (w.type === 'bodyweight') await api.postBodyWeight(w.entry)
        else if (w.type === 'flex') await api.postFlex(w.entry)
        else if (w.type === 'calorie') await api.postCalorie(w.entry)
        else if (w.type === 'measurement') await api.postMeasurement(w.entry)
        else if (w.type === 'duration') await api.postDuration(w.entry)
        else if (w.type === 'exerciseTimes') await api.postExerciseTimes(w.samples)
        else if (w.type === 'plan') await api.postPlan(w.plan)
        else if (w.type === 'settings') await api.postSettings(w.settings)
        else if (w.type === 'cardio') await api.postCardio(w.entry)
        else if (w.type === 'cardioDelete') await api.deleteCardio(w.id)
        else throw new Error('This saved entry needs a newer app version. Update the app and retry.')
        setQueue(storage.updateQueue((q) => dequeued(q, w.id)))
        unanswered = unansweredRun(unanswered, null)
      } catch (error) {
        const failure = error instanceof Error ? error.message : 'Save failed'
        failures.push({ write: w, message: failure })
        unanswered = unansweredRun(unanswered, failure)
        continue
      }
    }
    setSaveFailure(summarizeFailures(failures.map((f) => f.message)))
    void reportSaveFailures(failures, storage.loadQueue().length)
  }, [])

  // One flush at a time. A day's calories are sent as a running total, so two
  // overlapping pushes can reach the sheet out of order and leave it on the
  // older number — the newer tap looks saved on this device and isn't.
  const flushChain = useRef<Promise<void>>(Promise.resolve())
  const flush = useCallback((): Promise<void> => {
    // Both arms run the next flush: a rejected link must not poison the chain.
    const next = flushChain.current.then(runFlush, runFlush)
    flushChain.current = next
    return next
  }, [runFlush])

  // A push that failed only for want of an answer tries again by itself, sooner
  // at first and then less often, while the app is on screen (issue #80). Before
  // this the outbox waited for the app to come back on screen or the phone to
  // come back online, so a phone left open kept its writes and the error until
  // someone tapped Retry. Off screen the timer does nothing: coming back on
  // screen pushes anyway. Every failed push, whoever started it, counts a try;
  // a push that empties the outbox, or is refused, starts the count over.
  const failedTries = useRef(0)
  useEffect(() => {
    if (saveFailure?.kind !== 'network') {
      failedTries.current = 0
      setNextRetryAt(null)
      return
    }
    const delay = retryDelayMs(failedTries.current)
    failedTries.current += 1
    setNextRetryAt(Date.now() + delay)
    const timer = window.setTimeout(() => {
      if (document.visibilityState === 'visible') void flush()
      else setNextRetryAt(null)
    }, delay)
    return () => window.clearTimeout(timer)
  }, [saveFailure, flush])

  /**
   * Push the outbox and report whether `w` landed. An id that's gone counts as
   * delivered: either the backend took it, or a newer write superseded it (a
   * later tap on the same day carries that day's total), and that write reports
   * for itself.
   */
  const deliver = useCallback(
    async (w: QueuedWrite): Promise<boolean> => {
      await flush()
      return !storage.loadQueue().some((x) => x.id === w.id)
    },
    [flush],
  )

  /**
   * Save settings locally and queue them for the backend, stamped with the
   * moment they were written — the stamp the merge orders two devices' copies by
   * (see lib/settingsSync). Queued rather than posted directly so a commitment
   * made offline still reaches the sheet, and silent because most settings
   * writes aren't a deliberate save the user is waiting on (a progress photo, a
   * lock adopting the goal's current curve).
   */
  const persistSettings = useCallback(
    (s: Settings) => {
      const next: Settings = { ...s, updatedAt: new Date().toISOString() }
      setSettings(next)
      storage.saveSettings(next)
      enqueue({ type: 'settings', settings: syncablePart(next) })
      void flush()
    },
    [enqueue, flush],
  )

  const refresh = useCallback(async () => {
    if (!api.isConfigured()) {
      setSync('offline')
      return
    }
    setSync('syncing')
    try {
      await flush()
      const weightsAtFetch = weightRevision.current
      const workoutsAtFetch = workoutRevision.current
      const pendingWorkouts = storage.loadQueue().flatMap((write) =>
        write.type === 'session' ? write.rows : [],
      )
      const pendingWeights = storage.loadQueue().flatMap((write) =>
        write.type === 'bodyweight' ? [write.entry] : [],
      )
      const [w, bw] = await Promise.all([api.fetchWorkouts(), api.fetchBodyWeight()])
      // The sheet still holds the stretch block's early sit-ups under the key the
      // training days' one has to itself now, so they're re-keyed as they arrive
      // (see lib/stretchCore.withMatSitups). A movement logged under a key it has
      // since been moved off is re-keyed the same way (see lib/renamedKeys).
      if (!Array.isArray(w)) throw new Error('Invalid workout response')
      persistWorkouts(withRenamedKeys(withMatSitups(reconcileWorkouts(
        w, pendingWorkouts, storage.loadWorkouts(), workoutsAtFetch, workoutRevision.current,
      ))))
      // A log (or newer refresh) made while this request was in flight must
      // survive even if its POST has already succeeded and left the outbox.
      // Failed writes present before the fetch also stay visible until retried.
      persistWeights(reconcileBodyWeights(
        bw, pendingWeights, storage.loadBodyWeights(), weightsAtFetch, weightRevision.current,
      ))
      setSync('idle')
      const now = new Date().toISOString()
      setLastSync(now)
      storage.saveLastSync(now)
    } catch {
      setSync('error')
    }
    // Best-effort extras — tolerate an older backend without these routes.
    try {
      const f = await api.fetchFlex()
      // Merge rather than replace: a fetched value wins for the field it carries,
      // but a field the backend has nothing for keeps this device's reading. A
      // deployment that predates a column (the cold/warm angles, say) returns
      // those as null for every row, and replacing wholesale would erase the
      // angles this session just measured.
      if (Array.isArray(f)) persistFlex(dedupeFlexByDate([...storage.loadFlex(), ...f]))
    } catch {
      /* ignore */
    }
    try {
      // Taken before the request leaves: a write still queued now, or a tap made
      // while it is out, may not be in what the sheet answers with.
      const tapsAtFetch = calorieTaps.current.length
      const pendingAtFetch = storage.loadQueue().flatMap((w) => (w.type === 'calorie' ? [w.entry.date] : []))
      const c = await api.fetchCalories()
      // Merge rather than replace: this device's local total wins for any date
      // it already has, so a fetch can't clobber optimistic taps (including a
      // −100 correction) the server hasn't recorded yet.
      //
      // Exactly once, the server has to win instead. Caches written while the
      // sheet still held a row per tap store those rows summed, and local-wins
      // gives no way back — no later fetch can correct a date this device
      // already has. Waiting for a *successful* fetch to spend the flag, rather
      // than clearing the cache at startup, keeps a tap made before the first
      // sync adding to a real total instead of restarting the day from zero.
      //
      // The server also wins whenever the outbox is empty: everything this
      // device logged has been accepted, so any difference left is an edit made
      // to the sheet directly, and local-wins would hide it forever. Except for
      // the dates written around the request: a tap made mid-request can land
      // and leave the outbox before the answer comes, an answer read before it
      // landed, and the server winning there undid the tap (issue #68).
      if (Array.isArray(c)) {
        const repaired = storage.caloriesRepaired()
        const settled = storage.loadQueue().length === 0
        const keepLocal = new Set([...pendingAtFetch, ...calorieTaps.current.slice(tapsAtFetch)])
        persistCalories(
          mergeCaloriesByDate(storage.loadCalories(), c, { serverWins: !repaired || settled, keepLocal }),
        )
        if (!repaired) storage.markCaloriesRepaired()
      }
    } catch {
      /* ignore */
    }
    try {
      const revision = measurementRevision.current
      const m = await api.fetchMeasurements()
      if (Array.isArray(m) && revision === measurementRevision.current) {
        const pending = storage.loadQueue().flatMap((w) => w.type === 'measurement' ? [w.entry] : [])
        persistMeasurements(dedupeMeasurementsByDate([...storage.loadMeasurements(), ...m, ...pending]))
      }
    } catch {
      /* ignore */
    }
    try {
      const c = await api.fetchCardio()
      // The account's list is the list, deletions included, apart from what this
      // device still has waiting to go: a pending entry is kept, a pending
      // delete stays deleted.
      if (Array.isArray(c)) {
        const pending = storage.loadQueue()
        const gone = new Set(pending.flatMap((w) => (w.type === 'cardioDelete' ? [w.id] : [])))
        const waiting = pending.flatMap((w) => (w.type === 'cardio' ? [w.entry] : []))
        const next = mergeCardio(c.filter((e) => !gone.has(e.id)), waiting)
        setCardioEntries(next)
        storage.saveCardio(next)
      }
    } catch {
      /* ignore — an older backend won't have this route */
    }
    try {
      const d = await api.fetchDurations()
      // Merge rather than replace: the Time-spent report reads this cache, and a
      // backend holding no duration rows returns [] — replacing wholesale would
      // erase every session this device recorded, including ones still queued.
      if (Array.isArray(d)) persistDurations(mergeDurations(storage.loadDurations(), d))
    } catch {
      /* ignore */
    }
    try {
      const ex = await api.fetchExerciseTimes()
      // The backend pools every device's samples, so it wins per exercise where
      // it has any — but it can't reset an average it has nothing for, or an
      // empty `active` map would wipe everything learned locally. Normalised on
      // the way in, so a backend still serving the old pooled rest *seconds*
      // degrades to "no rest samples" instead of a nonsense ratio.
      if (ex && typeof ex === 'object' && ex.active) {
        persistExerciseAverages(
          mergeExerciseAverages(storage.loadExerciseAverages(), normalizeExerciseAverages(ex)),
        )
      }
    } catch {
      /* ignore — an older backend won't have this route */
    }
    try {
      // Merge rather than replace, and in both directions: the account's copy
      // restores what this device lost (a reinstall's committed goals), while
      // anything only this device holds gets pushed up rather than dropped.
      //
      // `null` means the route works but nothing has been stored — a backend
      // without the route throws and lands in the catch. That distinction
      // matters: on the first sync after this shipped there is nothing up there
      // and the locks the user already committed have never queued a write of
      // their own, so this is the moment to seed the account with them rather
      // than wait for the next time a setting happens to change.
      const stored = await api.fetchSettings()
      const remote = stored && typeof stored === 'object' ? stored : null
      const local = storage.loadSettings()
      let merged = mergeSettings(local, remote)
      // A profile carried in from a phone set up as someone else can't stand on
      // the owner's account (see lib/accountProfile). Asking who owns the account
      // costs a request, so it happens once, and only when there is such a
      // profile to judge.
      if (needsOwnerCheck(merged)) {
        try {
          const who = await api.account(merged.accountToken!.trim())
          merged = { ...merged, accountOwner: who.owner === true }
        } catch {
          /* asked again next refresh */
        }
      }
      const repaired = repairedOwnerProfile(merged)
      if (repaired) merged = { ...merged, profile: repaired }
      if (!sameSyncedSettings(syncablePart(merged), remote)) {
        persistSettings(merged)
      } else if (
        !sameSyncedSettings(syncablePart(local), syncablePart(merged)) ||
        local.accountOwner !== merged.accountOwner
      ) {
        // The account only told this device things it didn't know; save them, but
        // don't push a copy identical to the one already up there.
        setSettings(merged)
        storage.saveSettings(merged)
      }
    } catch {
      /* ignore — an older backend won't have this route */
    }
    try {
      const p = await api.fetchPlan()
      if (p && p.push && p.pull) {
        // The sheet stores the plan without a revision marker, so reconcile the
        // fetched copy against this device's — a plan that predates a shipped
        // restructure gets it applied rather than overwriting the local one. Its
        // deletions come along the same way: a copy pushed before those were
        // recorded would otherwise re-adopt every default it dropped, and this
        // line saves the result.
        const local = storage.loadPlan()
        const merged = withPlanDefaults(withRemovedFrom(p, local), storage.loadPlanRevision())
        setPlan(merged)
        storage.savePlan(merged)
      }
    } catch {
      /* ignore */
    }
  }, [flush, persistWorkouts, persistWeights, persistFlex, persistCalories, persistMeasurements, persistDurations, persistExerciseAverages, persistSettings])

  // Initial sync, then re-sync whenever there's a fresh chance to: back online,
  // or back in the foreground. A phone that logged something and got locked
  // mid-request resumes without a remount, so visibility is the only moment
  // that retry happens before the next cold start.
  //
  // Resuming pulls as well as pushes. A row edited in the sheet by hand only
  // reaches the app on a fetch, and an installed PWA can sit in the background
  // for days without ever remounting — push-only meant those edits waited for a
  // cold start. Throttled, since a pull is a fistful of Apps Script round-trips
  // and app-switching shouldn't spend them.
  const lastPullRef = useRef(0)
  useEffect(() => {
    lastPullRef.current = Date.now()
    void refresh()
    const resync = () => {
      if (Date.now() - lastPullRef.current < PULL_COOLDOWN_MS) {
        void flush()
        return
      }
      lastPullRef.current = Date.now()
      void refresh()
    }
    const onOnline = () => resync()
    const onVisible = () => {
      if (document.visibilityState === 'visible') resync()
    }
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh, flush])

  // Progression inputs per exercise key, from the live plan — for challenge
  // detection (which lifts the session was asked to beat, and whether it did).
  const challengeOptsByKey = useMemo(() => {
    const m = new Map<string, ChallengeOpts>()
    for (const day of Object.values(plan)) {
      for (const e of day.exercises) {
        m.set(e.key, { repMin: e.repMin, repMax: e.repMax, bodyweight: e.bodyweight, increment: e.increment, weightCapLbs: e.weightCapLbs, repLadder: e.repLadder, sharedLoad: e.sharedLoad })
      }
    }
    return m
  }, [plan])

  const saveSession = useCallback(
    async (s: WorkoutSession, duration?: SessionDurationInput): Promise<WorkoutFinishSummary> => {
      const prev = storage.loadWorkouts()
      const rows = sessionToRows(s)
      const next = [...prev, ...rows]

      // The outbox entry is written synchronously; delivery runs in the
      // background so the finish recap can show immediately.
      const pending = enqueue({ type: 'session', rows })
      persistWorkouts(next) // optimistic, only after the durable write succeeds
      void deliver(pending)

      // Headline achievements shown in the finish recap.
      const prs = detectPRs(prev, rows)
      const baselines = metBaselines(sessionChallenges(prev, rows, challengeOptsByKey))

      // "Ambient" wins (weekly goals, all-time records) are handed back to play
      // as a transient celebration once the recap is dismissed — the recap owns
      // the PR / baseline moment, so those aren't duplicated here.
      let ambient: Celebration | null = null
      try {
        const flexDates = stretchSessionDates(storage.loadFlex())
        const cals = storage.loadCalories()
        const before = currentWeekCounts(prev, flexDates, cals)
        const after = currentWeekCounts(next, flexDates, cals)
        const beforeRec: RecordSnapshot = { workouts: prev, flexDates, calorieEntries: cals }
        const afterRec: RecordSnapshot = { workouts: next, flexDates, calorieEntries: cals }
        ambient = composeCelebration([
          ...weeklyCelebrations(before, after),
          ...newRecords(beforeRec, afterRec),
        ])
      } catch {
        /* a missed cheer must never break a save */
      }

      // Goal pacing + one-off progression notes. Same defensive framing as the
      // ambient cheers: a missing note must never break the save.
      let goalPace: GoalPaceNote[] = []
      const notes: string[] = []
      try {
        const s = storage.loadSettings()
        goalPace = goalPaceNotes(prev, rows, s.lockedGoals ?? {}, {
          bodyWeights: storage.loadBodyWeights(),
          measurements: storage.loadMeasurements(),
          heightIn: s.heightIn ?? 0,
        })
        const graduated = graduationNote(prev, rows)
        if (graduated) notes.push(graduated)
      } catch {
        /* pacing is commentary, not the save */
      }

      const totalSec = duration?.totalSec ?? 0
      const restSec = Math.max(0, Math.min(duration?.restSec ?? 0, totalSec))
      const projected = duration?.projected ?? null
      return {
        prs,
        baselines,
        totalSec,
        activeSec: totalSec - restSec,
        restSec,
        projected: projected && projected.totalSec > 0 ? projected : null,
        ambient,
        goalPace,
        notes,
      }
    },
    [challengeOptsByKey, deliver, enqueue, persistWorkouts, weeklyCelebrations],
  )

  /**
   * Set (or clear) a discomfort flag on an exercise in a session that has
   * already been saved — the knee you only notice on the drive home.
   *
   * The note is rewritten where it landed rather than logged again: it belongs
   * to the exercise, all of its set rows carry the same copy, and a fresh row
   * would read as a set that was never performed. Queued like every other write,
   * so a flag added offline still reaches the sheet — and it has to reach it,
   * since a refresh replaces this device's rows with the sheet's.
   */
  const flagDiscomfort = useCallback(
    async (edit: NotesEdit) => {
      persistWorkouts(applyNotesEdit(storage.loadWorkouts(), edit))
      await deliver(enqueue({ type: 'notes', edit }))
    },
    [deliver, enqueue, persistWorkouts],
  )

  const logBodyWeight = useCallback(
    async (weightLbs: number, date?: string) => {
      const entry: BodyWeightEntry = { date: date ?? toISODate(new Date()), weightLbs }
      persistWeights([...storage.loadBodyWeights(), entry])
      await deliver(enqueue({ type: 'bodyweight', entry }))
    },
    [deliver, enqueue, persistWeights],
  )

  const importData = useCallback(
    async (rows: WorkoutRow[], bws: BodyWeightEntry[]) => {
      if (rows.length) persistWorkouts([...storage.loadWorkouts(), ...rows])
      if (bws.length) persistWeights([...storage.loadBodyWeights(), ...bws])
      if (rows.length) {
        enqueue({ type: 'session', rows })
      }
      if (bws.length) {
        for (const entry of bws) enqueue({ type: 'bodyweight', entry })
      }
      await flush()
    },
    [enqueue, flush, persistWorkouts, persistWeights],
  )

  const logFlex = useCallback(
    async (m: FlexMeasurement, opts?: { quiet?: boolean }): Promise<Celebration | null> => {
      const entry: FlexEntry = {
        date: m.date ?? toISODate(new Date()),
        splitDeg: m.splitDeg ?? null,
        coldSplitDeg: m.coldSplitDeg ?? null,
        warmSplitDeg: m.warmSplitDeg ?? null,
        tailorsLeftDeg: m.tailorsLeftDeg ?? null,
        tailorsRightDeg: m.tailorsRightDeg ?? null,
        tailorsColdLeftDeg: m.tailorsColdLeftDeg ?? null,
        tailorsColdRightDeg: m.tailorsColdRightDeg ?? null,
        tailorsWarmLeftDeg: m.tailorsWarmLeftDeg ?? null,
        tailorsWarmRightDeg: m.tailorsWarmRightDeg ?? null,
        coldToeTouchDeg: m.coldToeTouchDeg ?? null,
        warmToeTouchDeg: m.warmToeTouchDeg ?? null,
        coldLegLiftLeftDeg: m.coldLegLiftLeftDeg ?? null,
        coldLegLiftRightDeg: m.coldLegLiftRightDeg ?? null,
        warmLegLiftLeftDeg: m.warmLegLiftLeftDeg ?? null,
        warmLegLiftRightDeg: m.warmLegLiftRightDeg ?? null,
        pelvicTiltDeg: m.pelvicTiltDeg ?? null,
        ...(m.routines?.length ? { routines: m.routines } : {}),
        ...(m.startSides ? { startSides: m.startSides } : {}),
        note: m.note,
      }
      const isMeasurement = FLEX_ANGLE_KEYS.some((k) => m[k] != null)
      const prevFlex = storage.loadFlex()
      const nextFlex = dedupeFlexByDate([...prevFlex, entry])
      persistFlex(nextFlex)
      // Worked out before the round-trip, and handed back rather than awaited: the
      // finish screen belongs to the moment you finished, not to whenever the
      // backend gets back to us.
      // Only a completed stretch session earns anything — a pure angle
      // measurement doesn't.
      let ambient: Celebration | null = null
      if (!isMeasurement) {
        try {
          const workoutsNow = storage.loadWorkouts()
          const cals = storage.loadCalories()
          const beforeFlexDates = stretchSessionDates(prevFlex)
          const afterFlexDates = stretchSessionDates(nextFlex)
          const before = currentWeekCounts(workoutsNow, beforeFlexDates, cals)
          const after = currentWeekCounts(workoutsNow, afterFlexDates, cals)
          const beforeRec: RecordSnapshot = { workouts: workoutsNow, flexDates: beforeFlexDates, calorieEntries: cals }
          const afterRec: RecordSnapshot = { workouts: workoutsNow, flexDates: afterFlexDates, calorieEntries: cals }
          ambient = composeCelebration([
            ...weeklyCelebrations(before, after),
            ...newRecords(beforeRec, afterRec),
          ])
          // A stretch logged with no recap screen behind it cheers the whole lot
          // here — the session done, and the angles measured along the way, which
          // are cheered at the end rather than when the camera caught them
          // mid-stretch. Where there is a recap it says all of that better, and
          // only the ambient wins are left to ride in after it.
          if (!opts?.quiet) {
            const cheer = composeCelebration([
              stretchDoneCelebration,
              ...flexAngleCelebrations(nextFlex),
              ambient,
            ])
            if (cheer) celebrate(cheer)
          }
        } catch {
          /* a missed cheer must never break a save */
        }
      }
      // Delivery runs in the background, so nothing on screen waits for it.
      void deliver(enqueue({ type: 'flex', entry }))
      return ambient
    },
    [celebrate, deliver, enqueue, persistFlex, weeklyCelebrations],
  )

  const logCalories = useCallback(
    // `calories` is the amount to add; a day is stored as one running-total entry.
    async (calories: number, date?: string, macros: MacroGrams = {}) => {
      const now = new Date()
      const day = date ?? toISODate(now)
      const prevCals = storage.loadCalories()
      // `calories` may be negative (a −100 correction); never let a day go below 0.
      const newTotal = Math.max(0, totalForDate(prevCals, day) + calories)
      // Each macro is a running total beside the calories, by the same rule.
      // All three go out with every write: the outbox keeps only the newest one
      // per date, so a total left off this tap would be lost with the last.
      const prevMacros = macrosForDate(prevCals, day)
      const newMacros: MacroGrams = {}
      for (const macro of MACROS) {
        newMacros[macro] = Math.max(0, prevMacros[macro] + (macros[macro] ?? 0))
      }
      // Stamp the log time only when logging TODAY. Backfilling an earlier day
      // says nothing about when that day's food was eaten, so it leaves the
      // existing timestamp (if any) alone rather than writing a misleading one.
      const loggedAt = day === toISODate(now) ? now.toISOString() : undefined
      // The helping rides along with the stamp, so the card can say what the last
      // tap was and not just when it was. A plate is logged as a burst of taps,
      // so the helping is the burst's running sum rather than whichever button
      // was pressed last. Backfills carry neither.
      const helping = loggedAt ? coalesceHelping(prevCals, day, calories, now) : undefined
      // The day's whole breakdown rides along too, so another device can list it.
      const helpings = loggedAt ? recordHelping(prevCals, day, calories, now, macros) : undefined
      const nextCals = setDayTotal(prevCals, day, newTotal, loggedAt, helping, helpings, newMacros)
      const entry: CalorieEntry = {
        date: day,
        calories: newTotal,
        ...newMacros,
        ...(loggedAt && { loggedAt, helpings, ...(helping != null && { lastAmount: helping }) }),
      }
      calorieTaps.current.push(day)
      persistCalories(nextCals)
      // Write-ahead: the outbox entry is on disk before the network is touched,
      // so a tap interrupted mid-POST — the phone sleeping, the PWA going to the
      // background, the tab closing — is still there to retry. Enqueuing also
      // coalesces, leaving at most the newest running total per date, so a stale
      // earlier total can never overwrite a newer one on the way out.
      await deliver(enqueue({ type: 'calorie', entry }))
      // Cheer: this date's total just crossed the goal + any weekly calorie-day goal.
      try {
        const dayGoal = calorieGoalOn(entry.date)
        // Only someone eating to gain is cheered for passing the number; for
        // anyone else the target is a ceiling, and going through it isn't a win.
        const crossed =
          activeDietDirection() === 'gain' &&
          totalForDate(prevCals, entry.date) < dayGoal && totalForDate(nextCals, entry.date) >= dayGoal
        const workoutsNow = storage.loadWorkouts()
        const flexDates = stretchSessionDates(storage.loadFlex())
        const before = currentWeekCounts(workoutsNow, flexDates, prevCals)
        const after = currentWeekCounts(workoutsNow, flexDates, nextCals)
        const beforeRec: RecordSnapshot = { workouts: workoutsNow, flexDates, calorieEntries: prevCals }
        const afterRec: RecordSnapshot = { workouts: workoutsNow, flexDates, calorieEntries: nextCals }
        celebrate(
          composeCelebration([
            crossed ? calorieGoalCelebration(dayGoal) : null,
            ...weeklyCelebrations(before, after),
            ...newRecords(beforeRec, afterRec),
          ]),
        )
      } catch {
        /* a missed cheer must never break a save */
      }
    },
    [celebrate, deliver, enqueue, persistCalories, weeklyCelebrations],
  )

  const logCardio = useCallback(
    async (input: Omit<CardioEntry, 'id'> & { id?: string }) => {
      const entry: CardioEntry = { ...input, id: input.id ?? uuid() }
      const prev = storage.loadCardio()
      const next = mergeCardio(prev, [entry])
      setCardioEntries(next)
      storage.saveCardio(next)
      await deliver(enqueue({ type: 'cardio', entry }))
      try {
        const workoutsNow = storage.loadWorkouts()
        const flexDates = stretchSessionDates(storage.loadFlex())
        const cals = storage.loadCalories()
        const now = new Date()
        // A session that meets a checkpoint of the cardio plan marks it hit.
        const plan = storage.loadSettings().cardioPlan
        const checkpoints = plan ? checkpointCelebration(plan, newlyHitCheckpoints(plan, prev, next)) : null
        celebrate(
          composeCelebration([
            checkpoints,
            ...weeklyCelebrations(
              currentWeekCounts(workoutsNow, flexDates, cals, now, cardioDates(prev)),
              currentWeekCounts(workoutsNow, flexDates, cals, now, cardioDates(next)),
            ),
          ]),
        )
      } catch {
        /* a missed cheer must never break a save */
      }
    },
    [celebrate, deliver, enqueue, weeklyCelebrations],
  )

  const deleteCardio = useCallback(
    async (id: string) => {
      const next = storage.loadCardio().filter((e) => e.id !== id)
      setCardioEntries(next)
      storage.saveCardio(next)
      await deliver(enqueue({ type: 'cardioDelete', id }))
    },
    [deliver, enqueue],
  )

  const logMeasurement = useCallback(
    async (m: Omit<MeasurementEntry, 'date'> & { date?: string }) => {
      const { date, ...rest } = m
      const day = date ?? toISODate(new Date())
      const previous = storage.loadMeasurements().find((entry) => entry.date === day)
      const entry: MeasurementEntry = { ...previous, date: day, ...rest }
      persistMeasurements(dedupeMeasurementsByDate([...storage.loadMeasurements(), entry]))
      await deliver(enqueue({ type: 'measurement', entry }))
    },
    [deliver, enqueue, persistMeasurements],
  )

  // Records a finished session's length for time-left learning + time-spent
  // reporting. Drops implausible durations so a backgrounded session can't
  // skew the numbers.
  const logSessionDuration = useCallback(
    async (entry: SessionDuration) => {
      if (!isSaneDuration(entry.totalSec)) return
      persistDurations([...storage.loadDurations(), entry])
      enqueue({ type: 'duration', entry })
      await flush()
    },
    [enqueue, flush, persistDurations],
  )

  // Folds a finished workout's per-exercise active times + rests into the
  // rolling averages that drive the time-left estimate. Optimistically updates
  // the local copy so the next session estimates well even before the backend
  // round-trips; a later fetch replaces it with the authoritative averages.
  const logExerciseTimes = useCallback(
    async (samples: SessionTimeSamples) => {
      if (samples.exercises.length === 0 && !(samples.restCount > 0)) return
      persistExerciseAverages(applySessionSamples(storage.loadExerciseAverages(), samples))
      enqueue({ type: 'exerciseTimes', samples })
      await flush()
    },
    [enqueue, flush, persistExerciseAverages],
  )

  // Logs the core sets done during a Stretch + Core session as workout rows (one
  // shared session_id, weight × reps per set) under the mat sit-up's own key, so
  // they build that movement's history and feed the core-progress series without
  // being mistaken for the incline sit-ups the training days press out (see
  // plan.MAT_SITUP_KEY). Cheered by the
  // finish recap rather than here: the PRs are returned for it to lead with.
  //
  // The key is what keeps the session out of the week's workout count, the streak
  // and the push variant's alternation (see session.SUPPLEMENTAL_EXERCISE_KEYS);
  // CORE_SESSION_NOTE says on the row itself which session it came out of, which is
  // what the rows written before the split are read by. The day_type is cosmetic —
  // nothing counts these rows as a push day.
  //
  // Synchronous, so the recap can be built in the same breath as the write: the
  // push to the backend is kicked off and left to finish on its own.
  const logCore = useCallback(
    (sets: CoreSet[], note = CORE_SESSION_NOTE, exerciseKey: string = STRETCH_CORE.key): PR[] => {
      const done = sets.filter((s) => s.reps > 0)
      if (done.length === 0) return []
      const sessionId = uuid()
      const date = toISODate(new Date())
      const rows: WorkoutRow[] = done.map((s, i) => ({
        session_id: sessionId,
        date,
        day_type: 'push',
        exercise: exerciseKey,
        set_number: i + 1,
        weight_lbs: s.weightLbs,
        reps: s.reps,
        notes: note,
        is_historical: false,
      }))
      const prev = storage.loadWorkouts()
      persistWorkouts([...prev, ...rows])
      enqueue({ type: 'session', rows })
      void flush()
      // Read the same way a workout's PRs are — these are workout rows, so a
      // heavier plate held on the mat sit-up is a PR like any other.
      return detectPRs(prev, rows)
    },
    [enqueue, flush, persistWorkouts],
  )

  /**
   * File a finished Stretch + Core session, and hand back its recap.
   *
   * The stretch flow's counterpart to `saveSession`: it records the session's
   * length, the core sets and the flex-day entry, and returns everything the
   * full-screen recap shows. Nothing here waits on the backend — every number the
   * recap needs comes off the local write, because the screen belongs to the
   * moment you put the phone down.
   */
  const finishStretch = useCallback(
    async (input: StretchFinishInput): Promise<StretchFinishSummary> => {
      const { routine, withCore, coreSets, duration } = input
      if (duration) {
        void logSessionDuration({
          date: toISODate(new Date()),
          kind: 'stretch',
          routine,
          totalSec: duration.totalSec,
          restSec: duration.restSec,
        })
      }
      const prs = logCore(coreSets, CORE_SESSION_NOTE, input.coreExercise)
      for (const hold of input.holds ?? []) logCore(hold.sets, CORE_SESSION_NOTE, hold.exercise)
      // Which routine was done is what the alternation reads off the log. The note
      // says whether the core block was part of it, since with it skipped "stretch
      // + core" would be a plain misstatement of what happened.
      const ambient = await logFlex(
        {
          note: 'stretch',
          routines: [routine],
          startSides: input.startSide ? { [routine]: input.startSide } : {},
        },
        { quiet: true },
      )
      // Read after that write, which is what puts today's readings in the log: an
      // angle PR is today's best against every earlier day rather than a
      // before/after diff (see lib/flexCelebration).
      let anglePRs: AnglePR[] = []
      let flexGoals: CompletedFlexGoal[] = []
      try {
        const entries = storage.loadFlex()
        anglePRs = detectAnglePRs(entries)
        flexGoals = completedFlexGoals(entries)
      } catch {
        /* a missed cheer must never break a save */
      }
      const totalSec = duration?.totalSec ?? 0
      const restSec = Math.max(0, Math.min(duration?.restSec ?? 0, totalSec))
      const projected = duration?.projected ?? null
      return {
        routine,
        withCore,
        anglePRs,
        flexGoals,
        prs,
        totalSec,
        activeSec: totalSec - restSec,
        restSec,
        projected: projected && projected.totalSec > 0 ? projected : null,
        ambient,
      }
    },
    [logCore, logFlex, logSessionDuration],
  )

  // Logs a one-rep max attempt as a workout row of its own: a real set on a real
  // lift, so it lands in that lift's history and PRs rather than in a private
  // ledger the charts can't see. It's what settles a strength goal (see
  // goals.GoalSpec's `singles`), and the goal row it was logged from turns over to
  // "goal reached!" as soon as this lands, which is feedback enough — hence no
  // toast. The day type is the day the lift is programmed on, cosmetically: one
  // single isn't a session, and the week's count leaves it out (see
  // session.trainingSessions).
  const logMaxAttempt = useCallback(
    async (exerciseKey: string, weightLbs: number, reps = 1) => {
      if (!(weightLbs > 0) || !(reps >= 1)) return
      const day = DAY_TYPES.find((t) => plan[t].exercises.some((e) => e.key === exerciseKey))
      const row = maxAttemptRow({
        sessionId: uuid(),
        date: toISODate(new Date()),
        dayType: day ?? 'fullbody',
        exercise: exerciseKey,
        weightLbs,
        reps: Math.round(reps),
      })
      persistWorkouts([...storage.loadWorkouts(), row])
      enqueue({ type: 'session', rows: [row] })
      await flush()
    },
    [enqueue, flush, persistWorkouts, plan],
  )

  const logProgressPhoto = useCallback(() => {
    persistSettings({ ...storage.loadSettings(), lastProgressPhoto: toISODate(new Date()) })
  }, [persistSettings])

  const updateSettings = useCallback((s: Settings) => persistSettings(s), [persistSettings])

  /**
   * Sign in to an existing account: save the key on this device and pull the
   * account down, without pushing anything of this device's first.
   *
   * `updateSettings` would be wrong here in the worst way. It stamps the
   * settings as written just now and queues them, and the backend takes a
   * newer copy over an older one — so a blank phone signing in would replace
   * the account's profile, goals and commitments with its own emptiness before
   * ever reading them. So the account fields are saved straight to the device
   * (they're device-local, there is nothing to sync), this device's settings
   * lose their stamp so the account's copy wins the merge and their profile so
   * the account's own (or its having none) stands (see lib/accountProfile), and any settings or
   * plan write still waiting in the outbox is dropped: those describe this
   * device as it was before it belonged to the account. Logged data in the
   * outbox stays and uploads — a workout is a workout whoever's phone it was on.
   */
  const signInToAccount = useCallback(
    async (fields: Partial<Settings>) => {
      const next = settingsForSignIn(storage.loadSettings(), fields)
      setQueue(storage.updateQueue((q) => q.filter((w) => w.type !== 'settings' && w.type !== 'plan')))
      setSettings(next)
      storage.saveSettings(next)
      await refresh()
    },
    [refresh],
  )

  /**
   * The owner signing in on a device that already holds something of theirs.
   * Unlike `signInToAccount` the device keeps its settings, stamp and outbox,
   * since they are the owner's. Unlike `updateSettings` nothing is pushed
   * first: the account fields are device-local, and the refresh merges the
   * account's copy in and pushes the union (see its settings step). Pushing
   * first is how a browser that had only been opened, never used, replaced the
   * account's commitments with none on 2026-11-25.
   */
  const signInAsOwner = useCallback(
    async (fields: Partial<Settings>) => {
      const next = { ...storage.loadSettings(), ...fields }
      setSettings(next)
      storage.saveSettings(next)
      await refresh()
    },
    [refresh],
  )

  const updatePlan = useCallback(
    (p: Plan) => {
      setPlan(p)
      storage.savePlan(p)
      void deliver(enqueue({ type: 'plan', plan: p }))
    },
    [deliver, enqueue],
  )

  // Flex routines persist per-device for now (not yet synced to the Sheet).
  const updateFlexPlan = useCallback((routine: FlexRoutineKey, blocks: FlexBlock[]) => {
    setFlexPlans((prev) => {
      const next = { ...prev, [routine]: blocks }
      storage.saveFlexPlans(next)
      return next
    })
  }, [])

  // Distinct dates trained — two sessions in a day count once. Supplemental
  // core-only sessions (the core block of a stretch) are excluded too, so neither
  // inflates the weekly workout goal.
  const workoutDates = useMemo(() => trainingDates(workouts), [workouts])
  // A date once per stretch session: two routines in a day count as two.
  const flexDates = useMemo(() => stretchSessionDates(flexEntries), [flexEntries])
  // `profile` is a dependency of each of these though none names it: the hit
  // rule and the goals are read through lib/profileStore.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const calHitDates = useMemo(() => calorieHitDates(calorieEntries), [calorieEntries, profile])
  const cardioDays = useMemo(() => cardioDates(cardioEntries), [cardioEntries])
  // Every completed week replayed, oldest first. The flame is this list's last
  // row rather than a second calculation, so the Progress breakdown always
  // explains the number the Today tab shows. The cardio plan is a dependency
  // the same unnamed way the profile is: it sets the weeks' cardio goals.
  const streakHistory = useMemo(
    () =>
      weeklyStreakHistory({
        workoutDates,
        flexDates,
        calorieHitDates: calHitDates,
        cardioDates: cardioDays,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workoutDates, flexDates, calHitDates, cardioDays, profile, cardioPlan, weekStart],
  )

  const streaks = useMemo<StreakState>(() => {
    const last = streakHistory[streakHistory.length - 1]
    return last ? { streak: last.streakAfter, freezes: last.freezesAfter } : { streak: 0, freezes: 0 }
  }, [streakHistory])

  const weekProgress = useMemo<WeekProgress>(() => {
    const wk = weekStartISO(toISODate(new Date()))
    const inWeek = (d: string) => weekStartISO(d) === wk
    return {
      workouts: workoutDates.filter(inWeek).length,
      flex: flexDates.filter(inWeek).length,
      calDays: calHitDates.filter(inWeek).length,
      cardio: cardioDays.filter(inWeek).length,
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workoutDates, flexDates, calHitDates, cardioDays, weekStart])

  // Merge read-only historical anchors (e.g. the 2025-10-31 baseline) with logged
  // measurements. Logged entries win on a shared date; history is never re-synced.
  const allMeasurements = useMemo(
    // The anchors are the owner's own body, so nobody else gets them.
    () => dedupeMeasurementsByDate([...(ownerFlavour(profile) ? MEASUREMENT_HISTORY : []), ...measurements]),
    [measurements, profile],
  )

  const value: DataContextValue = {
    workouts,
    bodyWeights,
    flexEntries,
    calorieEntries,
    measurements: allMeasurements,
    durations,
    cardioEntries,
    exerciseAverages,
    settings,
    plan,
    flexPlans,
    sync,
    lastSync,
    pendingWrites: queue.length,
    saveError: localSaveError ?? saveFailure?.message ?? null,
    saveErrorKind: localSaveError ? 'backend' : saveFailure?.kind ?? null,
    nextRetryAt: localSaveError ? null : nextRetryAt,
    streaks,
    streakHistory,
    weekProgress,
    goals: currentWeeklyGoals(),
    saveSession,
    flagDiscomfort,
    logBodyWeight,
    logFlex,
    logCalories,
    logCardio,
    deleteCardio,
    logMeasurement,
    logSessionDuration,
    logExerciseTimes,
    logCore,
    finishStretch,
    logMaxAttempt,
    logProgressPhoto,
    importData,
    updateSettings,
    signInToAccount,
    signInAsOwner,
    updatePlan,
    updateFlexPlan,
    refresh,
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useData(): DataContextValue {
  const c = useContext(Ctx)
  if (!c) throw new Error('useData must be used within DataProvider')
  return c
}
