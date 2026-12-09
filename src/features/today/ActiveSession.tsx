import { finishEarlyPrompt, loadWord } from '../../lib/sessionWords'
import { useEffect, useMemo, useRef, useState, type KeyboardEventHandler, type ReactNode, type RefObject } from 'react'
import {
  MdAdd,
  MdBlock,
  MdBolt,
  MdCheckCircle,
  MdDragIndicator,
  MdFlag,
  MdRadioButtonUnchecked,
  MdShowChart,
  MdTrackChanges,
} from 'react-icons/md'
import type { SetLog, WorkoutSession } from '../../types'
import { useData, type SessionDurationInput } from '../../store/DataContext'
import {
  repRangeLabel,
  withCircuitRest,
  withCircuitRoundRest,
  type PlannedExercise,
} from '../../config/plan'
import { performedExercises, REST_RULES } from '../../lib/performed'
import type { RestRule } from '../../lib/groupRest'
import { hasShortForm } from '../../lib/sessionLength'
import { nextTargets, targetLabel, type Target } from '../../lib/progression'
import { goalsFor } from '../../lib/profileGoals'
import { goalCueForExercise } from '../../lib/goalCue'
import { isChallenge } from '../../lib/challenge'
import { gradeSet, type SetGrade } from '../../lib/setGrade'
import { progressionVariant } from '../../lib/pushVariant'
import { buildSetOrder, circuitStations, roundSteps } from '../../lib/circuit'
import { checklistSetEdit } from '../../lib/checklistEdit'
import { nextUnfinishedStep, remainingFlow } from '../../lib/setFlow'
import { nextFastMode, startsNewExercise, turboSetMs, type FastMode } from '../../lib/fastMode'
import {
  allInPlayDone,
  inPlayIndices,
  inPlayRounds,
  landingStep,
  resumeSkipped,
  setPosition,
  setsInPlay,
  toSkippedRecord,
} from '../../lib/skipped'
import { pairKeys } from '../../lib/pairedSides'
import { circuitMembers, circuitRunKeys, dayEntries, entryExercises, roundTally, sidelessName } from '../../lib/circuitEntry'
import { arrange, dropAt, isComboId } from '../../lib/arrangement'
import { DRAG_LEFT, DRAG_LIFTED, DRAG_ONTO, useDragCombine } from '../../lib/useDragCombine'
import { useFieldInView } from '../../lib/useFieldInView'
import { holdSideSwitch, pairsApart, roundCards, sidedRoundKey, sidePairPeer, sidesAgree, sideTitle } from '../../lib/sidePair'
import { ChecklistCircuit } from './ChecklistCircuit'
import {
  bankRest,
  canResumeRest,
  circuitRestLabel,
  CIRCUIT_REST_CHOICES,
  CIRCUIT_ROUND_REST_CHOICES,
  openRest,
  restAfterStep,
  restLabel,
  resumeRestTally,
  sessionRest,
  staleRestSec,
  upNextTargetLabel,
  type RestTally,
} from '../../lib/rest'
import { ExerciseHistorySheet } from '../../components/ExerciseHistorySheet'
import {
  formatDuration,
  WORK_PER_SET_SEC,
  type ExerciseTimeSample,
  type RemainingStep,
} from '../../lib/estimate'
import { toISODate } from '../../lib/dates'
import { toWeight } from '../../lib/weightField'
import { usePressAction } from '../../lib/usePressAction'
import { TAP_ZONE, useScreenTap, useTapZone } from '../../lib/useScreenTap'
import { useEnterNext } from '../../lib/useEnterNext'
import { useIdleTimeout } from '../../lib/useIdleTimeout'
import { useOnHidden } from '../../lib/useOnHidden'
import { useBackGuard } from '../../lib/useBackGuard'
import { leaveRest, resumeLeftRest, type LeftRest } from '../../lib/leftRest'
import { useWakeLock } from '../../lib/useWakeLock'
import { storage, type ActiveRest } from '../../services/storage'
import { useActiveSession } from './useActiveSession'
import { RestTimer } from '../../components/RestTimer'
import { GetReady } from '../../components/GetReady'
import { GET_READY_SEC } from '../../lib/settleIn'
import { HOLD_SECOND_TAP_MS, isSecondTap } from '../../lib/holdTap'
import { HoldTimer } from '../../components/HoldTimer'
import { createHoldVariantSelector } from '../../components/RestTimer'
import { SessionProgress } from '../../components/SessionProgress'
import { ChecklistClock } from '../../components/ChecklistClock'
import { clockText, closeSet, endRest, restAfter, resumeSetClock, skipSpan, spentByExercise, type SetClock, type SetKeys } from '../../lib/setClock'
import { remainingTiming, workoutTimingKey, sumTiming, timeLeftByExercise } from '../../lib/remainingTiming'
import { expectedProgress, projectedSoFar } from '../../lib/sessionPace'
import { offSecAt, resumeOffClock, runningOffSec, runningOffSecSince, sessionElapsedSec, stepOff, stepOn, type OffClock } from '../../lib/offClock'
import { useStepElapsed } from '../../lib/useStepElapsed'
import { PauseOverlay } from '../../components/PauseOverlay'
import { ConfirmSheet } from '../../components/ConfirmSheet'
import { HowToButton, TitleWithHowTo } from '../../components/HowToButton'
import { HowToSheet } from '../../components/HowToSheet'
import { KebabMenu, type MenuItem } from '../../components/KebabMenu'
import { FastForwardToggle } from '../../components/FastForwardToggle'
import { ControlWord } from '../../components/ControlWord'
import { useControlLabel } from '../../lib/useControlLabel'
import { SetCheer } from '../../components/SetCheer'
import { useSessionFade } from '../../lib/useSessionFade'
import { AD_HOC_SETS, adHocAdditions, defaultSets, exerciseOptions, matchTypedName } from '../../lib/adHocExercise'
import { unbroken } from '../../lib/unbroken'
import { sendScreenReportSoon } from '../../services/screenReport'
import { SheetHandle } from '../../components/SheetHandle'

type Props = {
  session: WorkoutSession
  controls: ReturnType<typeof useActiveSession>
  onFinish: (s: WorkoutSession, duration: SessionDurationInput) => void
}

/** Reject per-set active times outside this range (app left open / mis-taps). */
const MIN_SET_ACTIVE_SEC = 3
const MAX_SET_ACTIVE_SEC = 20 * 60

/**
 * A set screen left untouched this long pauses the workout itself.
 *
 * Short of turbo the set you're on waits for a tap — hands-free rolls out of
 * *rest* on its own — so a workout walked away from mid-set otherwise just sits
 * there live: the next set one stray pocket-tap from being logged, and every
 * minute you were gone charged to the exercise you stopped on. Rest is
 * deliberately exempt; a rest that's running is meant to run down untouched.
 *
 * It outlasts any turbo wait by a wide margin (see TURBO_MAX_SEC), so a workout
 * running itself forward is never pausing over its own sets — this only catches
 * turbo once it stops on the last set, which it leaves for you to finish.
 */
const IDLE_PAUSE_MS = 5 * 60 * 1000

/** One set of one exercise — the unit the guided workout flow steps through. */
type SetStep = {
  ex: PlannedExercise
  exIndex: number
  setIndex: number
  setCount: number
  stepKey: string
}

/**
 * Price a run of steps for the estimator: each set costs its exercise's learned
 * average active time plus its own prescribed rest scaled by the learned rest
 * ratio (structural fallbacks day one). The prescribed rest comes from
 * lib/rest.restAfterStep — the same source the ratio was measured against — so a
 * circuit station change isn't priced as a full inter-set rest, and the run has
 * to be in the order the flow will walk it, since every step's rest depends on
 * which step follows it.
 */
function priceFlow(flow: SetStep[]): RemainingStep[] {
  return flow.map((s, i, arr) => ({
    exercise: s.ex.key,
    fallbackActiveSec: WORK_PER_SET_SEC,
    prescribedRestSec: restAfterStep(s, arr[i + 1]),
  }))
}

/** Guided, one-set-at-a-time workout flow with a built-in rest after each set. */
export function ActiveSession({ session, controls, onFinish }: Props) {
  const {
    plan,
    workouts,
    bodyWeights,
    measurements,
    settings,
    exerciseAverages,
    logSessionDuration,
    logExerciseTimes,
    updatePlan,
  } = useData()
  const historyLabel = useControlLabel('history')
  const skipLabel = useControlLabel('skip')
  // A rest still running when the app closed resumes with its real remaining
  // time (it's wall-clock based, so the time away counts) unless it's long stale.
  const [rest, setRest] = useState<ActiveRest | null>(() => {
    const saved = storage.loadActiveRest()
    return saved && canResumeRest(saved.endsAt, Date.now()) ? saved : null
  })
  const [current, setCurrent] = useState(() => storage.loadActiveStep())
  // Resuming halfway through a set cannot supply a complete timing sample.
  const [resumedPartialKey] = useState(() => rest == null ? storage.loadActiveStepKey() : null)
  // A step to jump to as soon as it exists — a set added mid-rest, which only
  // appears in the flow once the log it's counted from has updated (see addSet).
  const [pendingStepKey, setPendingStepKey] = useState<string | null>(null)
  const [showList, setShowList] = useState(false)
  // The question the menu is waiting on an answer to (see ConfirmSheet). Which
  // question rather than what to do about it, so the answer acts on the workout
  // as it stands when it's given, not as it stood when the menu was opened.
  const [asking, setAsking] = useState<'finish' | 'discard' | null>(null)
  const [showAddExercise, setShowAddExercise] = useState(false)
  // The movement picked from the list, by key — '' is the blank name field.
  const [newExercisePick, setNewExercisePick] = useState('')
  const [newExerciseName, setNewExerciseName] = useState('')
  const [newExerciseSets, setNewExerciseSets] = useState(String(AD_HOC_SETS))
  // Time under the pause curtain, which the workout's own clock leaves out: a
  // pause is neither lifting nor rest, so it moves no mark on the progress bar
  // and lands on no set, in no rest and in no logged length (see lib/offClock).
  // Mirrored to storage like the rest tally, and a workout that went away paused
  // comes back paused, with the time it was gone still off the clock. The
  // stretch routine keeps the same tally, for its pauses and its photo screens.
  const [resumedOffClock] = useState(() => {
    const saved = storage.loadOffClock()
    return resumeOffClock(saved?.sessionId === session.sessionId ? saved : null, false, Date.now())
  })
  const offClock = useRef<OffClock>(resumedOffClock)
  const [paused, setPaused] = useState(resumedOffClock.since > 0)
  // The exercise whose history sheet is open: the one on screen, or on a round
  // screen whichever station's trend button was pressed.
  const [historyKey, setHistoryKey] = useState<string | null>(null)
  // The how-to sheet for a movement on the set screen (see config/howTo). Session
  // state rather than the button's own, because a sheet over a set has to count
  // as one for `setScreenLive`, like the history sheet beside it.
  const [howToKey, setHowToKey] = useState<string | null>(null)
  const [showCircuitRest, setShowCircuitRest] = useState(false)
  // The one-arm pairs split back into a card per side ("sides differ"), by the
  // key of the side that leads. Only the choice is held here: sides whose numbers
  // already differ are shown apart without it (see lib/sidePair.roundCards).
  const [apart, setApart] = useState<ReadonlySet<string>>(() => new Set())
  // The pairs that came up reading differently on the round now on screen.
  const [arrival, setArrival] = useState<{ round: string; apart: ReadonlySet<string> }>(() => ({
    round: '',
    apart: new Set(),
  }))
  // The rest the last tap cut short, held so Android back can step into it again
  // (see lib/leftRest), with the set its seconds were running up on the set clock.
  const [leftRest, setLeftRest] = useState<(LeftRest<ActiveRest> & { clockKey: SetKeys | null }) | null>(null)
  // The rest that led into a set, by that set's step key — what "back to rest"
  // reopens (see lib/rest.sessionRest). A rest resumed across a reload leads into
  // the set that was saved with it.
  const [ledIn, setLedIn] = useState<{ stepKey: string; seconds: number } | null>(() => {
    const stepKey = storage.loadActiveStepKey()
    return rest && stepKey ? { stepKey, seconds: rest.seconds } : null
  })
  // A first set that's a hold waits on a tap to begin (see `awaitingStart`).
  const [started, setStarted] = useState(false)
  // The set a tap just led into: a rest tapped away, the opening hold's start, a
  // checklist row. If it is a hold, a get-into-position count stands between that
  // tap and its clock (see `countingIn`).
  const [tappedInto, setTappedInto] = useState<string | null>(null)
  // The step a side switch is counting into: the break that is open is the turn
  // onto a hold's other side, and it is counted through, not waited on (see
  // lib/sidePair.holdSideSwitch).
  const [switchingInto, setSwitchingInto] = useState<string | null>(null)
  // The seconds the hold on screen has run, for the two taps that end it early.
  const heldSecRef = useRef(0)
  // Whether a timed hold's clock is running (see HoldTimer). While it is, the
  // clock is what says when the set is over, so turbo's own wait stands down.
  const [holdRunning, setHoldRunning] = useState(false)
  // The flourish for a set that hit its target, keyed by a counter so consecutive
  // on-target sets each get their own play rather than reusing a mid-flight one.
  const [cheer, setCheer] = useState<{ id: number; grade: SetGrade } | null>(null)
  const cheerId = useRef(0)
  // Hands-free: on, every rest from here rolls into the next set on its own; on
  // turbo the sets go with them, logging the numbers on screen after however long
  // the exercise usually takes (see lib/fastMode). A property of this workout
  // rather than of the plan, but mirrored to storage so a reload mid-workout
  // doesn't quietly start waiting for taps again.
  const [fastMode, setFastMode] = useState<FastMode>(() => storage.loadFastMode())
  const stepFast = () => setFastMode(nextFastMode(fastMode))
  // The exercises today isn't doing after all (see lib/skipped). Mirrored to
  // storage like the rest of the in-progress state, and keyed to this session so
  // it can't follow you into the next workout.
  const [skipped, setSkipped] = useState<Set<string>>(() =>
    resumeSkipped(storage.loadSkipped(), session.sessionId),
  )
  // Bumped by anything you do to the set on screen, to give turbo's clock the full
  // wait again: typing a weight is the one moment when the numbers about to be
  // logged are provably mid-edit.
  const [edits, setEdits] = useState(0)
  // Time spent on the rest-timer screen (the "resting" slice of the session),
  // alongside the rest that was prescribed and how many intervals were taken —
  // the estimator learns the ratio between taken and prescribed, not a flat
  // average (see lib/estimate: one pooled average can't span a 150s bench rest
  // and a 30s circuit station change).
  //
  // Mirrored to storage on every change, because the session's *total* length is
  // derived from its persisted `startedAt`: an hour-long workout outlives more
  // than one page load on a phone (a tab discard, a service-worker update), and a
  // tally that restarted at zero left all the rest before it counted as work.
  //
  // A rest that was running when the app went away and is too stale to reopen is
  // settled into the tally on the way past: it never reaches the rest screen, so
  // nothing else would ever bank it, and its seconds are already in the total.
  const [savedTally] = useState(() => {
    const resumed = resumeRestTally(storage.loadRestTally(), session.sessionId)
    const stale = staleRestSec(storage.loadActiveRest(), Date.now())
    return stale > 0 ? { ...resumed, takenSec: resumed.takenSec + stale } : resumed
  })
  const tally = useRef(savedTally)
  // What each set has actually cost on the wall clock, its rest included — the
  // checklist's "took" beside each finished exercise. Mirrored like the tally.
  const setClock = useRef<SetClock>(resumeSetClock(storage.loadSetClock(), session.sessionId, session.startedAt, Date.now()))
  // When the rest on screen opened — for a resumed one that's before the reload,
  // so it's credited from its real start.
  const restStartRef = useRef(rest ? rest.endsAt - rest.seconds * 1000 : 0)
  // Existing flow handlers use this marker to disqualify interrupted samples.
  // The active clock below measures time, excluding overlays and rest; completed
  // observations are persisted by set so reloads do not discard the history.
  const activeStartRef = useRef(Date.now())
  const [savedExerciseTimes] = useState(() => storage.loadActiveExerciseTimes())
  const activeSamples = useRef<Record<string, ExerciseTimeSample[]>>(
    savedExerciseTimes?.sessionId === session.sessionId ? savedExerciseTimes.samples : {},
  )

  const day = plan[session.dayType]
  // The day as this session is actually performing it: the A/B variant's set
  // counts and press order, how much of the day it's running (the short form
  // until the checklist opens it up — see SessionLength), which groups are
  // sitting this one out (see lib/groupRest), and which arm leads the
  // one-arm-at-a-time work — all pinned when the session started (see
  // lib/performed).
  //
  // Keyed once: a movement the short form left out can be added from the list
  // before the checklist opens the day up, and then the day prescribes what the
  // addition already carries. The day's own entry wins, since the log is one.
  //
  // A workout of one movement (see lib/soloSession) takes nothing from the day:
  // the movement it was opened for is carried as an addition, and is the list.
  const dayExercises = useMemo(() => {
    const own = session.solo ? [] : performedExercises(day, session)
    const have = new Set(own.map((e) => e.key))
    return [...own, ...(session.adHocExercises ?? []).filter((e) => !have.has(e.key))]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, session.solo, session.variant, session.length, session.startSide, session.startSides, session.restAbs, session.restNeck, session.adHocExercises])
  // And as the checklist has been dragged into shape since: reordered, and with
  // the circuits made or unmade there (see lib/arrangement). Everything below
  // reads this list, so a circuit made by hand is rotated, rested and listed by
  // the same code as one the plan defines.
  const exercises = useMemo(() => arrange(dayExercises, session.arrangement), [dayExercises, session.arrangement])

  // What the add-exercise sheet can offer (see lib/adHocExercise), grouped the
  // way the plan is: built only while it's open, since it reads the whole log.
  const addable = useMemo(
    () => (showAddExercise ? exerciseOptions(plan, workouts, exercises) : []),
    [showAddExercise, plan, workouts, exercises],
  )
  const addableGroups = useMemo(() => {
    const groups = new Map<string, typeof addable>()
    for (const o of addable) groups.set(o.group, [...(groups.get(o.group) ?? []), o])
    return [...groups]
  }, [addable])

  // Open the short session up to the whole day (see lib/sessionLength). The set on
  // screen is held by key across the reshaped step list, the way a skip holds it:
  // the full day can put sets and movements ahead of it, so its bare index would
  // land somewhere else.
  //
  // Resting off what the short day called a movement's last set, when the full
  // day has more of them, the rest leads into that movement's next set rather
  // than on to the next movement — the same re-aim a set added mid-rest gets (see
  // addSet). The rest itself runs on: it's a real rest whichever set it leads to.
  const expandToFullDay = () => {
    let held = step.stepKey
    if (rest?.isLastSetOfExercise) {
      const fullCount =
        performedExercises(day, { ...session, length: 'full' }).find((e) => e.key === rest.exKey)?.sets ?? 0
      const have = logFor(rest.exKey)?.sets.length ?? 0
      if (fullCount > have) held = `${rest.exKey}:${have}`
    }
    controls.expandToFull()
    setPendingStepKey(held)
  }

  // Bring a resting group back into a session that started without it (see
  // lib/groupRest). Its movements land where the day has them — the abs at the
  // top, ahead of whatever is on screen — so the set on screen is held by key
  // across the reshaped list the way the expansion above holds it: the workout
  // carries on from where it was, and the group is there in the checklist to
  // jump to.
  const bringBack = (rule: RestRule) => {
    const held = step.stepKey
    controls.restoreRested(rule)
    setPendingStepKey(held)
  }

  // The exercises actually being performed. Everything the workout is measured
  // against downstream — the step flow, the set count, the time left — is built
  // from this rather than from the day as written, so a skipped move stops being
  // owed the moment it's skipped instead of sitting in the estimate to the end.
  const inPlay = useMemo(() => exercises.filter((e) => !skipped.has(e.key)), [exercises, skipped])
  /**
   * What skipping `key` skips: its whole circuit when it's a station of one (see
   * lib/circuitEntry), else it and its other side when it's one of a sided pair
   * (see lib/pairedSides), else just it.
   */
  const unitKeys = (key: string) => {
    const run = circuitRunKeys(exercises, key)
    return run.length > 1 ? run : pairKeys(exercises.map((e) => e.key), key)
  }
  /**
   * Whether this exercise can be skipped — something has to be left to perform,
   * outside everything the skip takes with it, and a move whose every other set
   * has been skipped one by one is no help either.
   */
  const skippable = (key: string) => {
    const unit = unitKeys(key)
    return exercises.some((e) => !unit.includes(e.key) && !skipped.has(e.key)) && steps.some((s) => !unit.includes(s.ex.key))
  }
  /** `skipped` with `key` and everything it skips with taken out of today, or put back. */
  const withUnitSkipped = (key: string, skip: boolean) => {
    const next = new Set(skipped)
    for (const k of unitKeys(key)) {
      if (skip) next.add(k)
      else next.delete(k)
    }
    return next
  }

  // The checklist's rows — a circuit is one — and the drag that rearranges them.
  // What's dropped is a whole row (both sides of a one-limb pair travel
  // together, as they do everywhere else) or one movement out of a circuit; where
  // it lands is worked out in lib/arrangement, and the set on screen is held by
  // key across the reshaped flow, the way opening the day up holds it.
  const checklistEntries = useMemo(() => dayEntries(exercises), [exercises])
  const listScroller = useRef<HTMLDivElement>(null)
  const listDrag = useDragCombine(
    checklistEntries.map((entry) => entry.id),
    (dragId, target) => {
      const row = checklistEntries.find((entry) => entry.id === dragId)
      const lone = new Set(checklistEntries.flatMap((entry) => (entry.kind === 'exercise' ? [entry.exercise.key] : [])))
      const keys = row
        ? row.kind === 'circuit'
          ? entryExercises(row).map((e) => e.key)
          : pairKeys(exercises.map((e) => e.key), row.exercise.key).filter((k) => lone.has(k))
        : checklistEntries
            .flatMap((entry) => (entry.kind === 'circuit' ? circuitMembers(entry.stations) : []))
            .find((m) => `part:${m.keys[0]}` === dragId)?.keys ?? []
      const next = dropAt(dayExercises, session.arrangement, keys, target)
      if (next === (session.arrangement ?? null)) return
      setPendingStepKey(step.stepKey)
      controls.arrange(next)
    },
    listScroller,
  )

  const logFor = (key: string) => session.exercises.find((e) => e.exercise === key)
  const doneCount = (key: string) => logFor(key)?.sets.filter((s) => s.done && s.reps > 0).length ?? 0
  /** The sets of an exercise a single-set skip hasn't taken out of today. */
  const setsOwed = (key: string, planned: number) => {
    const l = logFor(key)
    return l ? setsInPlay(l.sets).length : planned
  }
  const isComplete = (key: string) => allInPlayDone(logFor(key)?.sets ?? [])

  // Flatten the workout into individual set-steps, one screen each. Driven by the
  // live log's set counts so an added/removed set reshapes the flow immediately.
  // buildSetOrder rotates through a circuit's stations instead of finishing one
  // station at a time (see lib/circuit).
  const steps = useMemo(() => {
    const counts = inPlay.map((ex) => logFor(ex.key)?.sets.length ?? ex.sets)
    return buildSetOrder(inPlay, counts).map(({ exIndex, setIndex }) => ({
      ex: inPlay[exIndex],
      exIndex,
      setIndex,
      setCount: counts[exIndex],
      stepKey: `${inPlay[exIndex].key}:${setIndex}`,
    }))
      // A set skipped from the checklist leaves the flow the way a skipped
      // exercise does, keeping its index: the sets around it are still the
      // set numbers they were.
      .filter((s) => !logFor(s.ex.key)?.sets[s.setIndex]?.skipped) satisfies SetStep[]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inPlay, session])

  const N = steps.length
  const safeCurrent = N ? Math.min(Math.max(0, current), N - 1) : 0
  const step = steps[safeCurrent]
  const planned = step.ex
  const log = logFor(planned.key)
  const set = log?.sets[step.setIndex]

  // Which steps are already logged, in step order. `done` alone rather than
  // doneCount's `done && reps > 0`: the checklist and the advance button both mark
  // sets done outright, and a step the flow can't get past is one it would keep
  // handing back (see lib/setFlow).
  const stepDone = useMemo(
    () => steps.map((s) => !!logFor(s.ex.key)?.sets[s.setIndex]?.done),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [steps, session],
  )
  // The sets on screen: this one, or for a circuit run a round at a time every
  // station's set of the round, entered together and logged with one tap (see
  // lib/circuit.roundSteps).
  const round = useMemo(
    () => roundSteps(inPlay, steps, stepDone, safeCurrent),
    [inPlay, steps, stepDone, safeCurrent],
  )
  const roundMode = !!step.ex.roundScreen && !!step.ex.circuit
  const roundOnScreen = round.map((i) => steps[i])
  // The set the rest is timed from: the round's last station, which is the one
  // that wraps the circuit.
  const lastOnScreen = roundOnScreen[roundOnScreen.length - 1] ?? step

  // Where "next" goes from here — the nearest set still owed, skipping the ones
  // already logged and the rest of the round being logged with this one, rather
  // than the step one along. Null once this is the last one left, which is what
  // makes the button say finish.
  const upcoming = useMemo(() => {
    const done = stepDone.slice()
    for (const i of round) done[i] = true
    return nextUnfinishedStep(done, safeCurrent)
  }, [stepDone, safeCurrent, round])
  const nextStep = upcoming == null ? null : steps[upcoming]
  const atLast = nextStep == null

  // Resume by step key when the saved one still exists: a plan change can reshape
  // the step list under a session that was already in progress, and the bare index
  // would then land on a different set.
  useEffect(() => {
    const savedKey = storage.loadActiveStepKey()
    if (!savedKey) return
    const idx = steps.findIndex((s) => s.stepKey === savedKey)
    if (idx >= 0 && idx !== safeCurrent) setCurrent(idx)
    // Only on mount: afterwards `current` is the source of truth, not storage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!pendingStepKey) return
    const idx = steps.findIndex((s) => s.stepKey === pendingStepKey)
    if (idx < 0) return
    setCurrent(idx)
    setPendingStepKey(null)
  }, [pendingStepKey, steps])

  useEffect(() => {
    storage.saveActiveStep(safeCurrent)
    storage.saveActiveStepKey(step?.stepKey ?? null)
  }, [safeCurrent, step?.stepKey])

  useEffect(() => {
    storage.saveActiveRest(rest)
  }, [rest])

  // What back can step into lasts only until the flow moves on: a rest opening —
  // that one again, or the next set's — or the set screen changing hands.
  useEffect(() => {
    if (rest) setLeftRest(null)
  }, [rest])
  useEffect(() => {
    setLeftRest(null)
  }, [safeCurrent])

  useEffect(() => {
    storage.saveFastMode(fastMode)
  }, [fastMode])

  useEffect(() => {
    storage.saveSkipped(toSkippedRecord(session.sessionId, skipped))
  }, [session.sessionId, skipped])

  // Mirror the tally the session resumed with. Ordinarily that's a no-op rewrite
  // of what's already stored, but a stale rest settled into it above is banked
  // nowhere else — and the effect above has just cleared the rest it came from,
  // so without this the seconds are lost to the next reload.
  useEffect(() => {
    storage.saveRestTally(savedTally)
  }, [savedTally])

  // Step away mid-set and the curtain comes down on its own (see IDLE_PAUSE_MS),
  // hands-free or not. Not armed over the rest screen, which is supposed to be
  // left alone, nor under an open sheet: a sheet sits above the pause curtain, and
  // reading one isn't being away.
  useIdleTimeout(
    rest == null && !paused && !showList && !showAddExercise && historyKey == null && howToKey == null && !showCircuitRest && asking == null,
    IDLE_PAUSE_MS,
    () => {
      // Drop this set's active-time slice rather than carry it into the pause: it
      // already spans five minutes of nobody being here, and the exercise's
      // average has nothing to learn from a set that was walked away from.
      activeStartRef.current = 0
      pauseWorkout()
    },
  )

  // Android back (the button or the edge swipe) closes the checklist and leaves you
  // in the workout: a press meant for the sheet on top doesn't reach past it to set
  // the whole session aside, which is what the guard underneath does (see App).
  useBackGuard(showList, () => setShowList(false))
  useBackGuard(showAddExercise, () => setShowAddExercise(false))
  useBackGuard(historyKey != null, () => setHistoryKey(null))
  useBackGuard(howToKey != null, () => setHowToKey(null))
  useBackGuard(showCircuitRest, () => setShowCircuitRest(false))
  useBackGuard(asking != null, () => setAsking(null))

  // Leave the app — another app, or the screen going dark — and hands-free
  // switches off. Its clocks are wall-clock, so they'd otherwise keep advancing
  // in the dark and you'd come back to a run of sets logged at their targets that
  // nobody did. Coming back to a set waiting on a tap is the recoverable one.
  useOnHidden(fastMode !== 'off', () => setFastMode('off'))

  // And while it's on, the screen stays lit: hands-free means nothing is being
  // tapped, and a phone left untouched dims and locks in less time than a rest
  // takes. A timed hold gets the same, hands-free or not — its clock started
  // itself and nobody is touching the screen through a plank either. Not under the
  // pause curtain, which is the state of nobody being here — there's nothing to
  // watch, so the phone can sleep as it normally would.
  useWakeLock((fastMode !== 'off' || holdRunning) && !paused)

  // The slot this lift is being trained in, for every read of its history: the
  // press that leads today is compared against the days it led, not against the
  // ones it followed four other exercises (see progressionVariant).
  const slot = useMemo(
    () => progressionVariant(planned.key, session.variant),
    [planned.key, session.variant],
  )

  // The whole day's targets in one read, so the exercises that share a load (the
  // tricep pair) show the one weight between them that the prefill computed.
  const targets = useMemo(
    () =>
      nextTargets(workouts, exercises, {
        variantFor: (key) => progressionVariant(key, session.variant),
      }),
    [workouts, exercises, session.variant],
  )

  const target: Target | undefined = targets.get(planned.key)

  // A "challenge" set: the prefilled target is a genuine step up from last time.
  const challenging = useMemo(
    () => (target ? isChallenge(workouts, planned.key, target, planned.repMin, slot) : false),
    [target, workouts, planned.key, planned.repMin, slot],
  )

  // The nudge from a goal riding on this lift: the weight to hit at the reps
  // you're about to do so this set lands on the goal's line. Only surfaced when
  // you're not already ahead of it — hitting a lower number isn't the ask — with
  // the exception of a goal waiting on a single, which is surfaced precisely
  // because the readings are already there (see goalCue's `ready`).
  const goals = useMemo(
    () => goalsFor(settings.profile, { workouts, bodyWeights, measurements, heightIn: settings.heightIn ?? 0 }),
    [workouts, bodyWeights, measurements, settings.heightIn, settings.profile],
  )
  const goalCue = useMemo(() => {
    const reps = target?.reps ?? planned.repMin
    return goalCueForExercise(settings.lockedGoals ?? {}, goals, planned.key, reps)
  }, [goals, settings.lockedGoals, target?.reps, planned.key, planned.repMin])

  const totals = useMemo(() => {
    let done = 0
    let all = 0
    for (const entry of dayEntries(exercises)) {
      // A circuit run a round at a time counts its rounds, since a round is what
      // one tap logs (see lib/circuitEntry.roundTally).
      if (entry.kind === 'circuit' && entry.stations.every((e) => e.roundScreen)) {
        const tally = roundTally(entry.stations.map((e) => logFor(e.key)?.sets ?? Array.from({ length: e.sets }, () => ({ setNumber: 0, weightLbs: null, reps: 0 }))))
        done += tally.done
        all += skipped.has(entry.stations[0].key) ? tally.done : tally.all
        continue
      }
      for (const e of entry.kind === 'circuit' ? entry.stations : [entry.exercise]) {
        const logged = doneCount(e.key)
        done += logged
        // A skipped exercise still counts whatever you'd already logged of it —
        // those sets happened — but stops owing the ones you're not going to do.
        // A single skipped set is owed no more than a skipped exercise is.
        all += skipped.has(e.key) ? logged : setsOwed(e.key, e.sets)
      }
    }
    return { done, all }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exercises, skipped, session])

  // The opening set of a workout, before anything is logged. Walking over and
  // loading the bar happen on this screen, so its seconds aren't a set's seconds:
  // the active-time average doesn't learn from it (see recordActiveForCurrent) and
  // turbo doesn't log it out from under you while you're still loading.
  const opening = !started && safeCurrent === 0 && totals.done === 0
  // Only a hold waits for a tap to begin, because only a hold has a clock on screen
  // that would otherwise run while you get down on the mat. A set of reps has
  // nothing to start — a start tap there changed nothing you could see, so it read
  // as a tap that didn't take — and its first tap logs it, like every other set's.
  const awaitingStart = opening && !!planned.timed

  // A hold's clock never starts on the tap that brought it up. The hand that
  // tapped still has to get back under you, so the tap starts the same
  // five-second count the stretch routine leads a hold in with, and the count
  // starts the clock. A rest hands-free rolled out by itself was not tapped, and
  // its own countdown was the warning: that hold starts as the rest ends.
  const countingIn = tappedInto === step.stepKey && !!planned.timed && !set?.done && rest == null

  const start = () => {
    activeStartRef.current = Date.now()
    setTappedInto(step.stepKey)
    setStarted(true)
  }

  const readActiveSec = useStepElapsed(step.stepKey, !opening && !set?.done &&
    rest == null && !countingIn && !paused && !showList && !showAddExercise && historyKey == null && howToKey == null && !showCircuitRest && asking == null)
  const [estimateNow, setEstimateNow] = useState(Date.now)
  useEffect(() => {
    if (!rest) return
    const timer = window.setInterval(() => setEstimateNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [rest])
  const remaining = remainingFlow(stepDone, safeCurrent).filter((i) => !stepDone[i]).map((i) => steps[i])
  const timingFor = (flow: SetStep[]) => priceFlow(flow).map((price, i) => ({
    ...price,
    exercise: workoutTimingKey(price.exercise, logFor(price.exercise)?.sets[flow[i].setIndex]?.reps ?? flow[i].ex.repMin),
    fallbackExercise: price.exercise,
    fixedActiveSec: flow[i].ex.timed ? logFor(price.exercise)?.sets[flow[i].setIndex]?.reps ?? flow[i].ex.repMin : undefined,
    key: flow[i].stepKey,
    label: `${flow[i].ex.name} · set ${flow[i].setIndex + 1}`,
  }))
  const remainingRows = remainingTiming(exerciseAverages, timingFor(remaining), remaining[0]?.stepKey === step.stepKey ? readActiveSec() : 0,
    rest ? Math.max(0, (rest.endsAt - Math.max(estimateNow, Date.now())) / 1000) : 0)
  const timeLeft = remainingRows.reduce((sum, row) => sum + row.totalSec, 0)
  const exerciseOf = (key: string) => steps.find((s) => s.stepKey === key)?.ex.key
  const exerciseTimeLeft = timeLeftByExercise(remainingRows, exerciseOf)
  // The whole flow priced, done sets and all: what the estimate says this workout
  // costs, against which both a finished exercise's time and the time so far are
  // read (see lib/sessionPace).
  const wholeRows = remainingTiming(exerciseAverages, timingFor(steps))
  // Read only while the checklist is up; the rest screen's tick keeps a running
  // rest live.
  const exerciseProjected = showList ? timeLeftByExercise(wholeRows, exerciseOf) : null
  // The same pricing read against the clock, for the mark on the progress bar:
  // how much of the bar the projection says should be filled by now. The bar
  // counts a circuit logged a round at a time in rounds (see `totals`), so each
  // of its stations fills its share of one.
  const pace = wholeRows.map((row, i) => {
    const s = steps[i]
    const sharing = s.ex.roundScreen && s.ex.circuit
      ? steps.filter((o) => o.ex.circuit === s.ex.circuit && o.setIndex === s.setIndex).length
      : 1
    return { activeSec: row.activeSec, restSec: row.restSec, units: 1 / sharing }
  })
  const startedMs = session.startedAt ? Date.parse(session.startedAt) : NaN
  const expectedAt = (now: number) =>
    Number.isFinite(startedMs) ? expectedProgress(pace, sessionElapsedSec(startedMs, now, offClock.current)) : null
  const exerciseSpent = showList ? spentByExercise(setClock.current, Date.now(), exerciseOf) : null

  // Type into the set on screen. Counted as an edit as well as stored, so turbo's
  // clock starts the wait over instead of logging a half-typed number.
  //
  // `alone` keeps the number on this side only — a side split from its pair.
  const editSet = (patch: Partial<SetLog>, at: SetStep = step, alone = false) => {
    controls.updateSet(at.ex.key, at.setIndex, patch, { alone })
    setEdits((n) => n + 1)
  }

  // A pair shown as one: what's typed is both sides' number for this round.
  const editPair = (patch: Partial<SetLog>, lead: SetStep, follow: SetStep) => {
    editSet(patch, lead)
    editSet(patch, follow)
  }

  // Whether a pair's two sets are shown as one: not split by hand, and reading
  // the same numbers when the round came up (see lib/sidePair.roundCards).
  //
  // Asked as the round arrives and not again while it's on screen. Asked on
  // every keystroke, two sides typed toward the same number matched halfway
  // there and their cards folded into one under the thumb: the field being
  // typed in was gone, the keyboard with it, and the screen jumped (2026-12-02).
  // Typing never rearranges the cards; only the two buttons on them do.
  const roundKey = roundMode ? step.stepKey : ''
  const apartNow = () =>
    new Set(
      pairsApart(roundOnScreen, (lead, follow) =>
        sidesAgree(logFor(lead.ex.key)?.sets[lead.setIndex], logFor(follow.ex.key)?.sets[follow.setIndex]),
      ),
    )
  const cameApart = arrival.round === roundKey ? arrival.apart : apartNow()
  if (arrival.round !== roundKey) setArrival({ round: roundKey, apart: cameApart })
  const sidesTogether = (lead: SetStep) => !apart.has(lead.ex.key) && !cameApart.has(lead.ex.key)

  const splitSides = (leadKey: string) => setApart(new Set([...apart, leadKey]))
  // Back to one entry: the other side takes the leading side's numbers.
  const joinSides = (lead: SetStep, follow: SetStep) => {
    const set = logFor(lead.ex.key)?.sets[lead.setIndex]
    if (set) editSet({ weightLbs: set.weightLbs, reps: set.reps }, follow, true)
    const rejoined = (keys: ReadonlySet<string>) =>
      new Set([...keys].filter((k) => k !== lead.ex.key && k !== follow.ex.key))
    setApart(rejoined(apart))
    setArrival({ round: roundKey, apart: rejoined(cameApart) })
  }

  const setExerciseComplete = (key: string, complete: boolean) => {
    const l = logFor(key)
    if (!l) return
    l.sets.forEach((s, i) => {
      if (!s.skipped) controls.updateSet(key, i, { done: complete })
    })
  }

  // A number typed into a checklist set is that set being logged: it's marked
  // done with the number, and the number carries to the exercise's pending sets
  // the way one logged from the set screen does (see lib/checklistEdit).
  const editChecklistSet = (key: string, index: number, patch: Pick<SetLog, 'weightLbs'> | Pick<SetLog, 'reps'>) => {
    const logged = logFor(key)?.sets[index]
    if (!logged) return
    const edit = checklistSetEdit(logged, patch)
    controls.updateSet(key, index, edit.patch)
    controls.carrySet(key, edit.carried)
  }

  // Land the set screen on a step from the checklist. An in-flight rest is banked
  // first; the time on the set being left is charged to nothing.
  const jumpToStep = (idx: number) => {
    if (idx >= 0) setCurrent(idx)
    setTappedInto(idx >= 0 ? steps[idx]?.stepKey ?? null : null)
    activeStartRef.current = Date.now()
    if (rest) closeRest()
    setShowList(false)
  }

  // Attribute the time spent on the current set screen to its exercise, so the
  // per-exercise averages learn how long each move really takes. Rejects out-of-
  // range slices (app left open, instant mis-tap) so they can't skew the average.
  //
  // A round screen is one stretch of time for every station on it, so each is
  // charged an even share — the stations are priced a set at a time, and the
  // share is what a set of each cost.
  const recordActiveForCurrent = () => {
    if (!activeStartRef.current) return
    const sec = readActiveSec()
    activeStartRef.current = 0
    if (sec < MIN_SET_ACTIVE_SEC || sec > MAX_SET_ACTIVE_SEC) return
    if (opening || fastMode === 'turbo') return
    const share = sec / roundOnScreen.length
    for (const s of roundOnScreen) {
      const logged = logFor(s.ex.key)?.sets[s.setIndex]
      if (logged?.done || s.stepKey === resumedPartialKey) continue
      // Keep the broad average for old consumers, and learn matching rep counts separately.
      activeSamples.current[s.stepKey] = [s.ex.key, workoutTimingKey(s.ex.key, logged?.reps ?? s.ex.repMin)]
        .map((exercise) => ({ exercise, totalActiveSec: share, sets: 1 }))
    }
    storage.saveActiveExerciseTimes({ sessionId: session.sessionId, samples: activeSamples.current })
  }

  /** Update the rest tally and mirror it, so a reload resumes it rather than restarting. */
  const commitTally = (next: RestTally) => {
    tally.current = next
    storage.saveRestTally(next)
  }

  const commitSetClock = (next: SetClock) => {
    setClock.current = next
    storage.saveSetClock(next)
  }

  /** When the rest on screen began, moved on by whatever of a pause still up has run over it. */
  const restStartLessPause = (now: number) =>
    restStartRef.current
      ? restStartRef.current + runningOffSecSince(offClock.current, restStartRef.current, now) * 1000
      : 0

  const commitOffClock = (next: OffClock) => {
    offClock.current = next
    storage.saveOffClock({ ...next, sessionId: session.sessionId })
  }
  const pauseWorkout = () => {
    commitOffClock(stepOff(offClock.current, Date.now()))
    setPaused(true)
  }
  // The pause's seconds come off the set clock's running span, off a rest still
  // on screen behind the curtain, and out of the workout's length.
  const resumeWorkout = () => {
    const now = Date.now()
    commitSetClock(skipSpan(setClock.current, runningOffSec(offClock.current, now), now))
    restStartRef.current = restStartLessPause(now)
    commitOffClock(stepOn(offClock.current, now))
    setPaused(false)
  }

  const finish = () => {
    const totalSec = session.startedAt
      ? sessionElapsedSec(new Date(session.startedAt).getTime(), Date.now(), offClock.current)
      : 0
    // The rest screen's own menu can finish the workout, so bank whatever rest is
    // still on the clock before reading the total off the tally.
    const rested = bankRest(tally.current, restStartLessPause(Date.now()), Date.now())
    commitTally(rested)
    restStartRef.current = 0
    const restSec = rested.takenSec
    if (session.startedAt) {
      void logSessionDuration({
        date: toISODate(new Date()),
        kind: 'workout',
        dayType: session.dayType,
        totalSec,
        restSec,
      })
    }
    // Fold this session's per-exercise active times + rests into the estimator.
    const performed = new Set(steps.filter((_, i) => stepDone[i] || round.includes(i)).map((s) => s.stepKey))
    const exercises = Object.entries(activeSamples.current).filter(([key]) => performed.has(key)).flatMap(([, samples]) => samples)
    void logExerciseTimes({
      exercises,
      restTotalSec: restSec,
      restPrescribedSec: rested.prescribedSec,
      restCount: rested.count,
    })
    storage.saveActiveExerciseTimes(null)

    const cleaned: WorkoutSession = {
      ...session,
      exercises: session.exercises
        .map((ex) => ({ ...ex, sets: ex.sets.filter((s) => s.done && s.reps > 0) }))
        .filter((ex) => ex.sets.length > 0),
    }
    // What the estimator said this workout would cost, so the recap can set the
    // clock beside the projection. Priced over the whole flow rather than what's
    // left, and read here at the end rather than frozen at the start: a workout
    // with two exercises skipped out of it was never going to take what the full
    // one would, and a recap comparing against that number would read as time
    // saved instead of work dropped.
    const projected = sumTiming(remainingTiming(exerciseAverages, timingFor(steps)))
    onFinish(cleaned, { totalSec, restSec, projected })
  }

  // Accumulate the just-ended rest slice and put the set it leads into on the
  // clock.
  const closeRest = () => {
    commitTally(bankRest(tally.current, restStartLessPause(Date.now()), Date.now()))
    commitSetClock(endRest(setClock.current, Date.now()))
    restStartRef.current = 0
    activeStartRef.current = Date.now()
    setRest(null)
  }

  // Back into the rest the last tap cut short, with the seconds it had left (see
  // lib/leftRest). It is the same interval, not a new one: it was counted and its
  // prescription banked when it opened, so only its clock restarts, and the span
  // since the tap — charged to nothing yet — goes on running up on the set that
  // was resting, where the rest it extends belongs. The time on this set screen
  // is dropped, as reopening a rest from the menu drops it.
  const resumeRest = () => {
    if (!leftRest) return
    const now = Date.now()
    activeStartRef.current = 0
    restStartRef.current = now
    if (leftRest.clockKey) commitSetClock(restAfter(setClock.current, leftRest.clockKey))
    setRest(resumeLeftRest(leftRest, now))
  }

  /**
   * Drop an exercise from today's workout, or bring one back.
   *
   * Either way the flattened step list is rebuilt around the exercises still in
   * play, so the set on screen is held by key rather than by index — the bare
   * index means a different set in the reshaped list. Skipping the exercise on
   * screen has no set to hold, so it moves on to the next one still owed (any set
   * of anything still in play, when nothing is owed) and ends the rest that was
   * counting down to the set just left.
   */
  const setExerciseSkipped = (key: string, skip: boolean) => {
    if (skip && !skippable(key)) return
    const pair = unitKeys(key)
    const leaving = skip && pair.includes(planned.key)
    const ahead = leaving
      ? remainingFlow(stepDone, safeCurrent).slice(1).find((i) => !pair.includes(steps[i].ex.key))
      : undefined
    const landing = leaving
      ? (ahead != null ? steps[ahead] : steps.find((s) => !pair.includes(s.ex.key)))
      : step
    const held = leaving ? (landing?.stepKey ?? null) : step.stepKey
    setSkipped(withUnitSkipped(key, skip))
    setPendingStepKey(held)
    if (leaving) {
      // Start the active-time clock over on the set we're landing on. The seconds
      // spent on the one we're skipping away from are dropped rather than charged
      // to it — it wasn't performed — and charging them to the next exercise would
      // inflate the very averages the time left is priced from.
      activeStartRef.current = Date.now()
      if (rest) closeRest()
    }
  }

  /** Tapping a skipped exercise in the checklist is deciding to do it after all. */
  const unskipAndJump = (key: string) => {
    setSkipped(withUnitSkipped(key, false))
    // Its steps don't exist yet, so land on it by key once they do — on the first
    // set still owed, as jumping to any other exercise does.
    // Not on a set skipped on its own, which stays out of the flow; and an
    // exercise with every set skipped has nowhere to land, so the screen stays.
    const sets = logFor(key)?.sets ?? []
    const owed = sets.findIndex((s) => !s.done && !s.skipped)
    const at = owed >= 0 ? owed : sets.length ? sets.findIndex((s) => !s.skipped) : 0
    setPendingStepKey(at >= 0 ? `${key}:${at}` : step.stepKey)
    // closeRest also banks an in-flight rest.
    activeStartRef.current = Date.now()
    if (rest) closeRest()
  }

  /**
   * Drop one set from today's workout, or put it back (see lib/skipped).
   *
   * Like an exercise skip, the flow is rebuilt around it, so the set on screen is
   * held by key. Skipping the set on screen moves on to the next one still owed
   * and ends the rest that was counting down to it; the seconds spent on it are
   * dropped, as they are for a skipped exercise. The last set left in play can't
   * go — finishing is what ends a workout.
   */
  //
  // A circuit's round is struck off the same way, as the one unit it is: every
  // station's set of the round at once.
  const setSetSkipped = (key: string | string[], index: number, skip: boolean) => {
    const keys = Array.isArray(key) ? key : [key]
    const targets = keys.map((k) => `${k}:${index}`)
    if (skip && !canSkipSet(targets)) return
    const done = new Set(steps.filter((_, i) => stepDone[i]).map((s) => s.stepKey))
    const held = skip
      ? landingStep(steps.map((s) => s.stepKey), (k) => !targets.includes(k), (k) => done.has(k), step.stepKey)
      : step.stepKey
    for (const k of keys) if (logFor(k)?.sets[index]) controls.updateSet(k, index, { skipped: skip })
    setPendingStepKey(held)
    if (held !== step.stepKey) {
      activeStartRef.current = Date.now()
      if (rest) closeRest()
    }
  }
  const canSkipSet = (stepKeys: string | string[]) => {
    const targets = Array.isArray(stepKeys) ? stepKeys : [stepKeys]
    return steps.some((s) => !targets.includes(s.stepKey))
  }

  /** Tapping a skipped set in the checklist is deciding to do it after all. */
  const unskipSetAndJump = (key: string | string[], index: number) => {
    const keys = Array.isArray(key) ? key : [key]
    for (const k of keys) if (logFor(k)?.sets[index]) controls.updateSet(k, index, { skipped: false })
    setPendingStepKey(`${keys.find((k) => logFor(k)?.sets[index]) ?? keys[0]}:${index}`)
    activeStartRef.current = Date.now()
    if (rest) closeRest()
    setShowList(false)
  }

  // Rest again before the set on screen — for the rest that was cut short, or the
  // one hands-free rolled straight through. The seconds count like any other rest,
  // and the time already spent on this set screen is dropped rather than carried
  // through the rest: an exercise's average has nothing to learn from a set that
  // was stood down from halfway.
  const reopenRest = (sec: number) => {
    if (sec <= 0) {
      activeStartRef.current = Date.now()
      return
    }
    activeStartRef.current = 0
    restStartRef.current = Date.now()
    commitTally(openRest(tally.current, sec))
    setRest({
      seconds: sec,
      endsAt: Date.now() + sec * 1000,
      exKey: planned.key,
      // This rest leads *into* the set on screen rather than away from one, so
      // adding a set is the ordinary extend-this-exercise case rather than a jump.
      isLastSetOfExercise: false,
    })
  }

  /**
   * Every rest number this screen shows or runs (see lib/rest.sessionRest): the
   * rest the timer opens with when the set on screen is logged, the one the header
   * lists, and the one "back to rest" reopens.
   *
   * What follows a set is a full inter-set rest within an exercise, whatever a
   * circuit station prescribes for the change to the next one, the round rest when
   * this station wraps the circuit, and a transition rest sized to the coming
   * exercise otherwise. It is derived from the step the flow will actually reach
   * rather than from the exercise's own number, because inside a circuit the two
   * differ by design: the Copenhagen pair gives ten seconds to turn over onto the
   * other side between its two stations and a full rest on the wrap into the next
   * round, and a header reading either of those for the other would be naming a
   * break you don't get.
   *
   * On a round screen it's timed from the round's last station, which is the one
   * that wraps the circuit.
   *
   * The header is up over the rest screen as well, by which time the flow has moved
   * on to the coming set — so while a rest runs it lists that rest, the one on the
   * clock under it, not the one the coming set will be followed by.
   */
  const rests = useMemo(
    () =>
      sessionRest({
        current: lastOnScreen,
        next: nextStep,
        runningSec: rest ? rest.seconds : null,
        ledInSec: ledIn?.stepKey === step.stepKey ? ledIn.seconds : null,
      }),
    [lastOnScreen, nextStep, rest, ledIn, step.stepKey],
  )

  // Mark the current set done and either rest into the next set or finish.
  //
  // `finalReps` is a set whose number was measured rather than typed: a timed hold
  // that ended itself hands over the seconds the clock really ran, which go into
  // the same field the reps do. Written with the set rather than before it, so the
  // cheer and the carry-forward below read what's being logged instead of the
  // prefilled prescription it replaced.
  //
  // A round screen logs every station on it at once, the same way.
  const completeSetAndAdvance = (finalReps?: number) => {
    recordActiveForCurrent()
    const logged = roundOnScreen.map((s) => {
      const l = logFor(s.ex.key)?.sets[s.setIndex]
      // Only the set on screen can have been measured — a round is never timed.
      const measured = s === step ? finalReps : undefined
      const reps = measured ?? l?.reps ?? 0
      controls.updateSet(s.ex.key, s.setIndex, { done: true, ...(measured != null && { reps: measured }) })
      return { s, l, reps }
    })
    if (!nextStep || upcoming == null) {
      // No cheer on the last set: finishing hands the screen straight to the
      // recap, which has its own (louder) celebration to give.
      finish()
      return
    }
    // Cheer what the numbers on screen actually were — the flourish plays over the
    // rest that's about to open, so nothing waits on it (see SetCheer). A round is
    // cheered as a whole: only when every station of it met its target, and as a
    // beat when any of them went past.
    const grades = logged.map(({ s, l, reps }) => gradeSet(l?.weightLbs ?? null, reps, targets.get(s.ex.key)))
    const grade = grades.every((g) => g != null) ? (grades.includes('beat') ? 'beat' : grades[0]) : null
    if (grade) {
      cheerId.current += 1
      setCheer({ id: cheerId.current, grade })
    }
    // Carry this set's actual weight/reps forward to the sets of this exercise
    // still to come, so after the first one they prefill what you just did rather
    // than the target (see carryLoggedSet). Every one of them, not only the next
    // screen: a circuit station's own next set is two stations away, and the
    // checklist can jump you to any of them.
    for (const { s, l, reps } of logged) {
      if (l) controls.carrySet(s.ex.key, { weightLbs: l.weightLbs ?? null, reps })
    }
    // The rest the header has been naming all along (see `rests`) — one
    // computation for both, so the break you get is the one you were shown.
    const restSec = rests.afterSec
    setLedIn({ stepKey: steps[upcoming].stepKey, seconds: restSec })
    // What the set clock charges this screen's time to: the set, or every set of
    // the round, which share it.
    const clockKeys = roundOnScreen.length > 1 ? roundOnScreen.map((s) => s.stepKey) : step.stepKey
    const coming = steps[upcoming]
    setSwitchingInto(
      holdSideSwitch(inPlay, { key: step.ex.key, setIndex: step.setIndex }, { key: coming.ex.key, setIndex: coming.setIndex })
        ? coming.stepKey
        : null,
    )
    setCurrent(upcoming)
    if (restSec <= 0) {
      // A station set to no rest goes straight on to the next move: a zero-second
      // timer would open already in overtime, and it isn't a rest to be counted.
      activeStartRef.current = Date.now()
      commitSetClock(closeSet(setClock.current, clockKeys, Date.now()))
      return
    }
    restStartRef.current = Date.now()
    commitSetClock(restAfter(setClock.current, clockKeys))
    // Banked as the rest opens, not when it closes: a reload mid-rest recovers the
    // seconds from the saved `endsAt`, but not that the interval ever happened.
    commitTally(openRest(tally.current, restSec))
    setRest({
      seconds: restSec,
      endsAt: Date.now() + restSec * 1000,
      exKey: lastOnScreen.ex.key,
      // Last of the sets still in play: a skipped final set isn't one to rest into.
      isLastSetOfExercise: !steps.some((s) => s.ex.key === lastOnScreen.ex.key && s.setIndex > lastOnScreen.setIndex),
    })
  }

  // Add a set to whichever exercise is in play. During an exercise's *final* rest
  // the new set is what the rest should lead into, so jump to it and drop out of
  // rest; anywhere else it just extends the exercise further down the flow.
  //
  // A circuit run a round at a time grows by a round — a set at every station —
  // since a set added to one station alone would be a round of one.
  const addSet = () => {
    const key = rest ? rest.exKey : planned.key
    const at = inPlay.findIndex((e) => e.key === key)
    const keys = inPlay[at]?.roundScreen ? circuitStations(inPlay, at).map((i) => inPlay[i].key) : [key]
    for (const k of keys) controls.addSet(k)
    if (rest?.isLastSetOfExercise) {
      // By key, not by index: the rest was leading somewhere else entirely once
      // sets can be done out of order, so where the new set lands in the reshaped
      // step list isn't the index `current` happens to sit at.
      setPendingStepKey(`${keys[0]}:${logFor(keys[0])?.sets.length ?? 0}`)
      closeRest()
    }
  }

  // The sheet asks for the movement and how many sets of it, and opens the count
  // on what the plan runs it for (see lib/adHocExercise.defaultSets).
  const pickNewExercise = (key: string) => {
    setNewExercisePick(key)
    setNewExerciseSets(String(defaultSets(addable.find((o) => o.key === key))))
  }

  const addAdHocExercise = () => {
    // A name typed in that the list already has is that movement, so its sets
    // go onto the history it has rather than opening a second one.
    const option = addable.find((o) => o.key === newExercisePick) ?? matchTypedName(newExerciseName, addable)
    if (!option && !newExerciseName.trim()) return
    const variantFor = (k: string) => progressionVariant(k, session.variant)
    // A movement the plan doesn't define has no rep range to prescribe from, so
    // it's read open-ended: whatever it was last done for, and the weight with it.
    const loose =
      option && !option.base
        ? nextTargets(workouts, [{ key: option.key, repMin: 1, repMax: 999 }], { variantFor }).get(option.key)
        : undefined
    // One side of a sided pair brings the other (see lib/adHocExercise).
    const additions = adHocAdditions(
      { name: newExerciseName, sets: Number(newExerciseSets), reps: loose?.reps },
      option,
      addable,
    )
    // The weight and reps aren't asked for: every set prefills the way a planned
    // one does at the start of a workout, with what beats the last time it was
    // done, and the set card is where the real numbers go.
    const targets = option?.base ? nextTargets(workouts, additions, { variantFor }) : null
    for (const exercise of additions) {
      const target = targets ? targets.get(exercise.key) : loose
      controls.addExercise(exercise, {
        weightLbs: target?.weightLbs ?? null,
        reps: target?.reps ?? exercise.repMin,
      })
    }
    setPendingStepKey(`${additions[0].key}:0`)
    activeStartRef.current = Date.now()
    if (rest) closeRest()
    setNewExercisePick('')
    setNewExerciseName('')
    setNewExerciseSets(String(AD_HOC_SETS))
    setShowAddExercise(false)
    setShowList(false)
  }

  const advancePress = usePressAction(completeSetAndAdvance)

  // Turbo: the set on screen logs itself, so a workout of prefilled targets runs
  // end to end without a tap. The wait is this exercise's own learned average
  // active time — what a set of it normally takes you, the same measurement the
  // time-left estimate is priced from — not one flat number across every lift.
  //
  // Held off in the places where accepting the numbers wouldn't be right: the
  // opening set (still yours, since you may still be loading the bar), a
  // set with no reps in it yet (there'd be nothing to log), and the last set of
  // all, which finishes the workout — that stays a deliberate press. Rest and any
  // overlay disarm it too: rest already advances itself, and reading the checklist
  // isn't standing at the bar.
  //
  // A hold with its clock running is the last of them, and the one place an
  // average would be wrong outright: the plank is over when its own prescribed
  // time is up, not when a set of it usually takes, so the clock closes that set
  // instead (see `holdEndsItself`).
  const advanceRef = useRef(completeSetAndAdvance)
  advanceRef.current = completeSetAndAdvance
  // Nothing between you and the set: no rest, no sheet, no pause. What
  // both the turbo wait and a self-ending hold need to be true before they can
  // close a set on their own.
  const setScreenLive =
    rest == null && !countingIn && !paused && !showList && !showAddExercise && historyKey == null && howToKey == null && !showCircuitRest && asking == null
  // With nothing over the set, Android back steps the workout itself back: into
  // the rest the last tap cut short, picking up the seconds it had left. That one
  // step only — a rest that ran out, or that the flow has since moved past,
  // leaves nothing to return to, and the press falls through to App's guard.
  useBackGuard(leftRest != null && setScreenLive, resumeRest)
  // A round screen waits for every station on it, back to back.
  const turboMs = roundOnScreen.reduce((sum, s) => sum + turboSetMs(exerciseAverages, s.ex.key), 0)
  const turboArmed =
    fastMode === 'turbo' &&
    !opening &&
    !atLast &&
    roundOnScreen.every((s) => (logFor(s.ex.key)?.sets[s.setIndex]?.reps ?? 0) > 0) &&
    !holdRunning &&
    setScreenLive
  useEffect(() => {
    if (!turboArmed) return
    const id = window.setTimeout(() => {
      // Mid-set you're rarely looking at the screen, so a set logging itself would
      // otherwise be silent (rest running out buzzes for the same reason).
      navigator.vibrate?.(200)
      advanceRef.current()
    }, turboMs)
    return () => window.clearTimeout(id)
    // Re-armed per set, and again whenever you touch this one's numbers — the wait
    // starts over rather than logging a weight you're halfway through typing.
  }, [turboArmed, turboMs, step.stepKey, edits])

  // A timed hold rolls into what follows it the moment the prescribed time is
  // up, hands-free or not, as a stretch's hold does: the clock, not you, is what
  // says a plank is done, and a tap is the one thing a hand holding you off the
  // floor can't give. The seconds the clock ran are what get logged.
  //
  // Held off on the last set of all, like turbo: finishing the workout stays a
  // deliberate press.
  const holdEndsItself = !atLast && setScreenLive
  // A hold on its own screen: nothing to type, so its shape is the screen.
  const holdScreen = !roundMode && !!set && !!planned.timed

  // A hold's shape is drawn once for the round and worn by both its sides, the
  // way the stretch session's are (see lib/roundVariant): the Copenhagen plank's
  // left and right are two exercises and two clocks, and one set.
  const [holdVariantFor] = useState(() => createHoldVariantSelector())
  const holdRoundKey = sidedRoundKey(inPlay, step.ex.key, step.setIndex)

  // Each set gets its own clock (see the HoldTimer's key below), so a hold left
  // running when the flow moves on doesn't leave the next set believing one is
  // under way.
  useEffect(() => {
    setHoldRunning(false)
    heldSecRef.current = 0
  }, [step.stepKey])

  // Tapping the blank space under the cards ends the set — the same target the
  // stretch routine gives a set, and for the same reason: a button is a small
  // thing to hit for hands that have just come off a bar. The header and the
  // cards, and the gaps around them, are outside it: a tap up there is a reach
  // for a field or a control, not a set finished. An overlay that owns the screen
  // swallows the tap rather than logging a set behind it, and the last set of all
  // still waits on its explicit finish button — ending the workout is not
  // something to trigger with a stray tap.
  //
  // A hold that opens the workout is the exception: there the first tap starts its
  // clock instead (see `awaitingStart`), so the plank isn't timed from the moment
  // the screen came up.
  const tapAdvance = () => {
    if (atLast || !setScreenLive) return
    if (awaitingStart) {
      start()
      return
    }
    completeSetAndAdvance()
  }
  // A hold closes itself on target, so a tap there can only be cutting it
  // short, and it takes two: the first marks the screen, a second inside the
  // window ends the hold with the seconds it had run (see lib/holdTap). The
  // mark comes off when the window closes.
  const [tapMark, setTapMark] = useState<{ x: number; y: number; at: number } | null>(null)
  useEffect(() => {
    if (!tapMark) return
    const timer = window.setTimeout(() => setTapMark(null), HOLD_SECOND_TAP_MS)
    return () => window.clearTimeout(timer)
  }, [tapMark])
  const screenTap = useScreenTap((at) => {
    if (!holdScreen || awaitingStart || atLast || !setScreenLive) {
      tapAdvance()
      return
    }
    const now = Date.now()
    if (!isSecondTap(tapMark?.at ?? null, now)) {
      setTapMark({ ...at, at: now })
      return
    }
    setTapMark(null)
    completeSetAndAdvance(Math.max(1, heldSecRef.current))
  }, !atLast && setScreenLive)
  // A round whose cards fill the screen leaves no blank space to tap, and gets a
  // `done` button in its place (see useTapZone). Pressed straight out of a field,
  // like the finish button, so it takes the same press handling.
  const tapZone = useTapZone()
  const donePress = usePressAction(tapAdvance)
  // A round's cards run past the bottom of the screen, so the button under them
  // rides the bottom edge instead of waiting at the end of a scroll, the way the
  // stack's own does (see EditableStack).
  const underRound = roundMode ? 'sticky bottom-2 z-10 shadow-lg shadow-black/50' : ''

  // Enter in the card's last field is the same tap, from the keyboard: the number
  // just typed is the set, and the thumb is already on the key. In an earlier
  // field it moves on to the next one (see useEnterNext). The last set of all
  // only closes the keyboard, as a tap there does nothing: ending the workout
  // keeps its button.
  const fieldsRef = useRef<HTMLDivElement>(null)
  const fieldsEnter = useEnterNext(fieldsRef, atLast ? undefined : tapAdvance)

  // The stations of the circuit in play, in the order they're rotated through —
  // the whole circuit rather than just the station on screen, because "rest only
  // after the lateral raise" is a statement about all of them.
  const stations = useMemo(
    () => circuitStations(inPlay, step.exIndex).map((i) => inPlay[i]),
    [inPlay, step.exIndex],
  )

  // Per-station rest, saved to the plan like auto-advance: it's a property of how
  // this circuit is run, not of today's session, so it holds for future ones too.
  const setCircuitRest = (key: string, sec: number | null) => {
    void updatePlan({ ...plan, [session.dayType]: withCircuitRest(day, key, sec) })
  }

  // The break after a full round of the circuit, set for the circuit rather than for
  // a station: whichever one runs last is the one that wraps, and for a pair of
  // sides that's a different station every session (see withCircuitRoundRest).
  const setCircuitRoundRest = (sec: number | null) => {
    if (!planned.circuit) return
    void updatePlan({
      ...plan,
      [session.dayType]: withCircuitRoundRest(day, planned.circuit, sec),
    })
  }

  const hint = targetLabel(target, planned.timed)
  const targetNumbers = target
    ? planned.timed
      ? `${target.reps}s`
      : target.weightLbs == null
        ? `${target.reps} reps`
        : `${target.weightLbs} × ${target.reps}`
    : null

  // Which set of how many this is, counting only the ones still in play: a set
  // skipped from the checklist comes out of the count, and the sets after it are
  // numbered by the ones you'll actually do (see lib/skipped.setPosition). On a
  // round screen it's the round of the circuit's rounds — its longest station's,
  // since a station that has run out of sets just drops out of the last ones (see
  // lib/circuit).
  const setsOf = (e: PlannedExercise) => logFor(e.key)?.sets ?? Array.from({ length: e.sets }, () => ({}))
  const position = setPosition(
    roundMode ? inPlayRounds(stations.map(setsOf)) : inPlayIndices(setsOf(planned)),
    step.setIndex,
  )

  // What each station of a round screen is going for: its target, whether that's a
  // step up from last time, and the goal riding on it — the same three cues the
  // set screen gives a single set.
  const roundCues = useMemo(
    () =>
      roundOnScreen.map((s) => {
        const t = targets.get(s.ex.key)
        const reps = t?.reps ?? s.ex.repMin
        return {
          hint: targetLabel(t, s.ex.timed),
          challenging: !!t && isChallenge(workouts, s.ex.key, t, s.ex.repMin, progressionVariant(s.ex.key, session.variant)),
          goal: goalCueForExercise(settings.lockedGoals ?? {}, goals, s.ex.key, reps),
        }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [round, steps, targets, workouts, goals, settings.lockedGoals, session.variant],
  )

  // The weight × reps entry for one set: the set on screen, or one station of a
  // round, which sits four to a screen and so takes a shorter field. `edit` is
  // where a typed number goes — this set, unless the card stands for both sides.
  const setFields = (
    at: SetStep,
    logged: SetLog,
    compact = false,
    edit: (patch: Partial<SetLog>) => void = (patch) => editSet(patch, at),
  ) => {
    const field = `${compact ? 'min-h-[52px] text-2xl' : 'min-h-[64px] text-3xl'} w-full rounded-xl bg-surface-2 px-2 text-center font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-accent`
    return (
      <div className="flex items-end justify-center gap-3">
        {/* A move that's never loaded (hanging raises) gets no weight field
            at all rather than an empty "added lbs" box. */}
        {!at.ex.repsOnly && (
          <>
            <label className="flex flex-1 flex-col items-center gap-1">
              <span className="text-xs tracking-wide text-neutral-500">
                {loadWord(at.ex)}
              </span>
              {/* A numbered stack is pinned at a whole setting, never a pound
                  figure, so its field reads as the 1–15 it is (see
                  PlannedExercise.stackSetting). */}
              <input
                type="number"
                inputMode={at.ex.stackSetting ? 'numeric' : 'decimal'}
                placeholder={at.ex.bodyweight ? 'bw' : at.ex.stackSetting && at.ex.weightCapLbs != null ? `1–${at.ex.weightCapLbs}` : ''}
                value={logged.weightLbs ?? ''}
                onChange={(e) => edit({ weightLbs: toWeight(e.target.value) })}
                className={field}
              />
            </label>
            <span className={`${compact ? 'pb-4' : 'pb-5'} text-2xl text-neutral-600`}>×</span>
          </>
        )}
        <label className="flex flex-1 flex-col items-center gap-1">
          <span className="text-xs tracking-wide text-neutral-500">reps</span>
          <input
            type="number"
            inputMode="numeric"
            placeholder="reps"
            value={logged.reps || ''}
            onChange={(e) => edit({ reps: Number(e.target.value) || 0 })}
            className={field}
          />
        </label>
      </div>
    )
  }

  // Shared by the header and the rest screen, so the same actions stay reachable
  // while resting instead of forcing you to end rest to get at them.
  const menuItems: MenuItem[] = [
    // Off the rest screen only — there's nothing to go back to while it's up, and
    // nothing to rest before if the workout hasn't started.
    ...(rest == null && !opening && rests.reopenSec > 0
      ? [{ label: 'back to rest', onClick: () => reopenRest(rests.reopenSec) }]
      : []),
    // Only inside a circuit: everywhere else the rest after a set is simply the
    // exercise's own, and there's nothing per-station to choose between.
    ...(stations.length > 0 && !isComboId(planned.circuit)
      ? [{ label: roundMode ? 'rest between rounds' : 'rest between these moves', onClick: () => setShowCircuitRest(true) }]
      : []),
    { label: roundMode ? 'add a round' : 'add a set', onClick: addSet },
    // Only while a group is sitting the session out — a block that's in the day
    // has nothing to bring back.
    ...REST_RULES.filter((rule) => session[rule.flag]).map((rule) => ({
      label: `bring ${rule.label} back`,
      onClick: () => bringBack(rule),
    })),
    { label: 'pause workout', onClick: pauseWorkout },
    // What this screen looks like on this phone, sent where `npm run
    // save-errors` reads it (see services/screenReport). In both sessions.
    { label: 'report screen', onClick: () => void sendScreenReportSoon('lift session') },
    {
      label: 'finish and log',
      // The last set's own button finishes a workout that's done; from here it can
      // be one set in, so it asks first, the way discarding does.
      onClick: () => {
        if (finishEarlyPrompt(totals.done, totals.all)) setAsking('finish')
        else finish()
      },
    },
    {
      label: 'discard workout',
      danger: true,
      onClick: () => setAsking('discard'),
    },
  ]

  // The top of the screen, built once and rendered on both the set screen and the
  // rest screen over it, so resting changes nothing above the fold: the same
  // progress bar, the same lift named, the same set of it coming, and the same
  // trend button — the history for the move is as readable while you sit down as
  // it is while you're standing at it.
  //
  // Which set it names is right either way: the flow advances *before* resting, so
  // through a rest `step` is already the set the rest leads into.
  // The last set of all is followed by no rest, so it lists none.
  // Nor is the turn onto a hold's other side, which is a count and not a rest.
  const switchAhead = rest
    ? switchingInto === step.stepKey
    : !!nextStep && holdSideSwitch(inPlay, { key: lastOnScreen.ex.key, setIndex: lastOnScreen.setIndex }, { key: nextStep.ex.key, setIndex: nextStep.setIndex })
  const restListed = rests.listedSec == null || switchAhead ? '' : ` · ${unbroken(`rest ${restLabel(rests.listedSec)}`)}`
  const named = sideTitle(planned)
  const topBar = (
    <div className="flex flex-col gap-3">
      {/* How much of the whole workout is still ahead of you. */}
      <SessionProgress
        done={totals.done}
        total={totals.all}
        unit="sets"
        timeLeftLabel={`${formatDuration(timeLeft)} left`}
        onTimeClick={() => setShowList(true)}
        expected={expectedAt}
      />

      <header className="flex items-start justify-between gap-2">
        {/* The controls beside it are 44px tap targets with their glyphs centred, so
            the name takes the same band: at the session's type size (see
            .session-type) a tight line box comes out a hair over 44px, so its first
            line lands on their centreline instead of riding above it, and a name
            long enough to wrap still starts level with them. */}
        <h2 className="min-w-0 text-3xl font-bold leading-tight">
          {/* A round screen has a how-to per station instead. */}
          {roundMode ? (
            planned.group
          ) : (
            <TitleWithHowTo
              title={named.title}
              exerciseKey={planned.key}
              name={planned.name}
              onOpen={() => setHowToKey(planned.key)}
            />
          )}
        </h2>
        {/* A tap on the rest screen ends rest, so these keep theirs to themselves. */}
        <div className="flex shrink-0 items-start" onClick={(e) => e.stopPropagation()}>
          {/* Puts the set in the context of the whole history for the lift. A round
              screen has one of these per station instead. */}
          {!roundMode && (
            <button
              onClick={() => {
                historyLabel.used()
                setHistoryKey(planned.key)
              }}
              aria-label={`recent sessions for ${planned.name}`}
              className="flex min-h-[44px] w-11 flex-col items-center justify-center rounded-xl text-neutral-400 active:bg-surface-2"
            >
              <MdShowChart className="text-2xl" aria-hidden />
              <ControlWord show={historyLabel.show} word={historyLabel.word} />
            </button>
          )}
          <FastForwardToggle mode={fastMode} onPress={stepFast} />
          <KebabMenu items={menuItems} />
        </div>
      </header>

      {/* The muscle group is left off a single lift: the name already says it. */}
      {roundMode ? (
        <p className="-mt-2 text-lg font-medium text-neutral-400">
          round{' '}<span className="tabular-nums">{position.number}/{position.of}</span>
          {restListed}
        </p>
      ) : (
        <p className="-mt-2 text-lg font-medium text-neutral-400">
          {/* One side of a movement is titled by its side (see
              sidePair.sideTitle), and the movement takes a line of its own. */}
          {named.movement && <span className="block">{named.movement}</span>}
          set{' '}<span className="tabular-nums">{position.number}/{position.of}</span>
          {/* The plan's range is said only when there's no target for the set: the
              card under this states the one number to go for, and a range beside
              it read as a second, different ask. */}
          {!target && ` · ${unbroken(`${repRangeLabel(planned)} ${planned.timed ? 'sec' : 'reps'}`)}`}
          {/* A hold has no card to state it. */}
          {target && planned.timed && hint && ` · ${unbroken(hint)}`}
          {restListed}
        </p>
      )}
    </div>
  )

  const historyEx = historyKey == null ? undefined : exercises.find((e) => e.key === historyKey)
  const howToEx = howToKey == null ? undefined : exercises.find((e) => e.key === howToKey)

  const fadeRef = useSessionFade(
    rest ? 'rest' : `${step.stepKey}:${awaitingStart ? 'preview' : 'work'}`,
  )

  return (
    // min-h-full: the tap zone at the bottom of this element is whatever height
    // the cards leave, so it has to reach the bottom of the screen rather than
    // stop where the set card does (the stretch routine's root fills the screen
    // the same way). session-type: every piece of text in
    // here, the rest and pause screens over it included, is read from across the
    // gym floor, so the whole tree takes the larger type scale (see index.css).
    <div ref={fadeRef} className="session-type flex min-h-full flex-col gap-3 pb-6">
      {topBar}

      {/* The card is where a tap reaches for a field, so neither it nor the
          space around it advances the set; the blank space under it does. */}
      {/* A hold has nothing to type, so its shape is the screen, and the tap
          zone, from under the header down, as a stretch's hold is. The clock
          runs itself from the moment the set is up, closes the set on the
          prescribed time and logs the seconds it ran. */}
      {holdScreen && (
        <div ref={tapZone.ref} className="hold-stage flex min-h-0 flex-1 flex-col" {...TAP_ZONE} {...screenTap}>
          <HoldTimer
            // A clock per set: a hold still running when the flow moves on is
            // this set's, and carrying it into the next one would hand that set
            // a hold that's already run past its time.
            key={step.stepKey}
            targetSec={target?.reps ?? planned.repMin}
            variant={holdVariantFor(holdRoundKey)}
            onVariantChange={(v) => holdVariantFor.keep(holdRoundKey, v)}
            // Started by the set being up rather than by a press, and stood
            // back down the moment it isn't: rest, the pause curtain and any
            // open sheet all hold the clock with its seconds banked, since a
            // hold counting down behind them is counting time you weren't
            // holding anything.
            running={setScreenLive && !awaitingStart}
            // The seconds on the clock aren't seconds spent standing at the set
            // screen deciding anything, so the exercise's active-time average
            // has nothing to learn from them (see recordActiveForCurrent).
            onStart={() => {
              activeStartRef.current = 0
              setHoldRunning(true)
            }}
            onTick={(sec) => {
              heldSecRef.current = sec
            }}
            // Both in one call, so what's written is the time the clock ran
            // rather than the prescription the set was prefilled with.
            onTargetEnd={
              holdEndsItself
                ? (held) => {
                    setHoldRunning(false)
                    completeSetAndAdvance(held)
                  }
                : undefined
            }
          />
        </div>
      )}

      {!roundMode && set && !planned.timed && (
        <div ref={fieldsRef} onKeyDown={fieldsEnter} className="flex flex-col gap-4 rounded-2xl bg-surface p-4">
          {/* What to go for on this set. */}
          {challenging && hint ? (
            <p className="flex items-center justify-center gap-1.5 rounded-xl bg-accent/15 px-3 py-2 text-sm font-bold text-accent">
              <MdBolt aria-hidden />
              {hint}
            </p>
          ) : (
            hint && (
              <p className="flex items-center justify-center gap-1 text-sm font-medium text-accent">
                <MdTrackChanges aria-hidden />
                {hint}
              </p>
            )
          )}
          {/* A goal that's ready shows through even when the reading is past the
              line — being ahead is exactly what makes the attempt the ask. */}
          {goalCue && (goalCue.ready || goalCue.standing !== 'ahead') && (
            <p
              className={`flex items-center justify-center gap-1.5 text-xs font-medium ${
                goalCue.ready ? 'text-accent-bright' : 'text-accent-2'
              }`}
            >
              <MdFlag aria-hidden />
              {goalCue.goalTitle}
              {goalCue.ready ? ' — ready: ' : ': '}
              {goalCue.weightLbs} × {goalCue.reps}
            </p>
          )}
          {setFields(step, set)}
        </div>
      )}

      {/* A round of the circuit: every station's set on one screen, entered as you
          go and logged together by the one tap that ends the round. */}
      {/* Both arms of a one-arm pair take one card, written to both sides, at
          the leading arm's place in the round; the other arm's place keeps a
          slim echo of it, since where it falls in the round is the pacing (see
          lib/sidePair.roundCards). "sides differ" splits it back into a card a
          side for the day they genuinely don't match. */}
      {roundMode && (
        <RoundCards fieldsRef={fieldsRef} onKeyDown={fieldsEnter}>
          {roundCards(roundOnScreen, sidesTogether).map((card) => {
            if (card.kind === 'echo') {
              const s = card.step
              const logged = logFor(s.ex.key)?.sets[s.setIndex]
              if (!logged) return null
              return (
                <div key={s.stepKey} className="flex items-center justify-between gap-2 rounded-2xl bg-surface px-4 py-1 text-neutral-400">
                  <h3 className="min-w-0 truncate font-semibold">{s.ex.name}</h3>
                  <div className="flex shrink-0 items-center gap-1">
                    <span className="text-sm tabular-nums">
                      {s.ex.repsOnly || logged.weightLbs == null ? `${logged.reps}` : `${logged.weightLbs} × ${logged.reps}`}
                    </span>
                    <button
                      onClick={() => {
                        historyLabel.used()
                        setHistoryKey(s.ex.key)
                      }}
                      aria-label={`recent sessions for ${s.ex.name}`}
                      className="flex min-h-[44px] w-11 flex-col items-center justify-center rounded-xl active:bg-surface-2"
                    >
                      <MdShowChart className="text-2xl" aria-hidden />
                      <ControlWord show={historyLabel.show} word={historyLabel.word} />
                    </button>
                  </div>
                </div>
              )
            }
            const s = card.kind === 'pair' ? card.lead : card.step
            const i = roundOnScreen.indexOf(s)
            const logged = logFor(s.ex.key)?.sets[s.setIndex]
            if (!logged) return null
            const { hint: cue, challenging: stepUp, goal } = roundCues[i] ?? {}
            // A side shown on its own card while its other side is on this screen
            // too: the pair was split, so it can be put back together.
            const peer = card.kind === 'one' ? sidePairPeer(roundOnScreen.map((o) => o.ex), s.ex.key) : null
            const mate = peer == null ? undefined : roundOnScreen.find((o) => o.ex.key === peer)
            const leadsMate = !!mate && roundOnScreen.indexOf(mate) > i
            const edit =
              card.kind === 'pair'
                ? (patch: Partial<SetLog>) => editPair(patch, card.lead, card.follow)
                : mate
                  ? (patch: Partial<SetLog>) => editSet(patch, s, true)
                  : undefined
            return (
              <div key={s.stepKey} className="flex flex-col gap-2 rounded-2xl bg-surface px-4 pb-4 pt-1">
                {/* The name is never cut short to make room for what's beside
                    it: the target and the sides button drop to a line of their
                    own when they don't fit. */}
                <div className="flex flex-wrap items-center justify-between gap-x-2">
                  <h3 className="flex min-w-0 items-center font-semibold">
                    <span className="min-w-0">
                      {card.kind === 'pair' ? `${sidelessName(s.ex.name)} · both sides` : s.ex.name}
                    </span>
                    <HowToButton inline exerciseKey={s.ex.key} name={s.ex.name} onOpen={() => setHowToKey(s.ex.key)} />
                  </h3>
                  <div className="ml-auto flex shrink-0 items-center gap-1">
                    {card.kind === 'pair' && (
                      <button
                        onClick={() => splitSides(s.ex.key)}
                        className="min-h-[44px] rounded-xl px-2 text-xs font-medium text-neutral-400 active:bg-surface-2"
                      >
                        sides differ
                      </button>
                    )}
                    {leadsMate && mate && (
                      <button
                        onClick={() => joinSides(s, mate)}
                        className="min-h-[44px] rounded-xl px-2 text-xs font-medium text-neutral-400 active:bg-surface-2"
                      >
                        same both sides
                      </button>
                    )}
                    {cue && (
                      <span
                        className={`flex items-center gap-1 text-xs font-medium ${
                          stepUp ? 'rounded-lg bg-accent/15 px-2 py-1 font-bold text-accent' : 'text-accent'
                        }`}
                      >
                        {stepUp ? <MdBolt aria-hidden /> : <MdTrackChanges aria-hidden />}
                        {cue}
                      </span>
                    )}
                    <button
                      onClick={() => {
                        historyLabel.used()
                        setHistoryKey(s.ex.key)
                      }}
                      aria-label={`recent sessions for ${s.ex.name}`}
                      className="flex min-h-[44px] w-11 flex-col items-center justify-center rounded-xl text-neutral-400 active:bg-surface-2"
                    >
                      <MdShowChart className="text-2xl" aria-hidden />
                      <ControlWord show={historyLabel.show} word={historyLabel.word} />
                    </button>
                  </div>
                </div>
                {goal && (goal.ready || goal.standing !== 'ahead') && (
                  <p
                    className={`flex items-center gap-1.5 text-xs font-medium ${
                      goal.ready ? 'text-accent-bright' : 'text-accent-2'
                    }`}
                  >
                    <MdFlag aria-hidden />
                    {goal.goalTitle}
                    {goal.ready ? ' — ready: ' : ': '}
                    {goal.weightLbs} × {goal.reps}
                  </p>
                )}
                {setFields(s, logged, true, edit)}
              </div>
            )
          })}
        </RoundCards>
      )}

      {/* Every other set advances on a tap in the blank space below (see
          tapAdvance); ending the
          whole workout is worth an explicit button. It fires on pointerup rather
          than on click, because it's pressed straight out of the reps field and the
          keyboard closing under the finger would otherwise swallow the tap (see
          usePressAction). */}
      {atLast && (
        <button
          {...advancePress}
          className={`mt-1 flex min-h-[56px] shrink-0 items-center justify-center gap-1 rounded-2xl bg-accent text-lg font-bold text-on-accent active:opacity-80 ${underRound}`}
        >
          finish workout
        </button>
      )}

      {/* No blank space left under the cards to tap: the same action, as a button.
          A round always has it. Its cards come to within a few points of the
          bottom of the screen, where the button came and went with the
          keyboard and with a card folding (2026-12-02). A single set's button
          stays away while the keyboard is up: Enter is the tap (issue #70). */}
      {!atLast && !holdScreen && (roundMode || tapZone.wantsButton) && (
        <button
          {...donePress}
          className={`mt-1 flex min-h-[56px] shrink-0 items-center justify-center gap-1 rounded-2xl bg-accent text-lg font-bold text-on-accent active:opacity-80 ${underRound}`}
        >
          {awaitingStart ? 'start' : 'done'}
        </button>
      )}

      {/* The tap zone: whatever the cards leave of the screen. */}
      {!holdScreen && <div ref={tapZone.ref} className="min-h-0 flex-1" {...TAP_ZONE} {...screenTap} />}
      {tapMark && holdScreen && setScreenLive && (
        <span key={tapMark.at} aria-hidden className="hold-tap-mark" style={{ left: tapMark.x, top: tapMark.y }} />
      )}

      {/* The turn onto a hold's other side is counted through, as the two legs
          of a stretch are: the other side starts as the count ends, and nothing
          waits on a tap from someone lying on their side. */}
      {rest != null && switchingInto === step.stepKey && (
        <GetReady
          key={`switch:${step.stepKey}`}
          seconds={Math.max(1, Math.ceil((rest.endsAt - Date.now()) / 1000))}
          header={topBar}
          onHold={() => {}}
          onDone={() => {
            setLeftRest(null)
            setTappedInto(null)
            setSwitchingInto(null)
            closeRest()
          }}
        />
      )}
      {rest != null && switchingInto !== step.stepKey && (
        <RestTimer
          seconds={rest.seconds}
          endsAt={rest.endsAt}
          // The same top of the screen the set behind it has — the bar, the lift,
          // the set coming, the trend button and this session's own controls all
          // included, so nothing up there moves when rest opens.
          header={topBar}
          // `targetNumbers` is the coming set's target: the numbers to walk back to
          // the bar with, on the rests that should carry them (see lib/rest).
          // By the set's place among the ones in play: with set one skipped, the
          // second is the first you'll load.
          upNextTarget={upNextTargetLabel(position.number - 1, targetNumbers)}
          // Hands-free stands down on the way into an exercise you haven't
          // started: the rest waits for your tap, with its seconds showing, and
          // the mode picks up again from that exercise's first set (see
          // lib/fastMode's startsNewExercise). The set on screen is already the
          // coming one — the flow moved on as the rest opened.
          fastMode={
            startsNewExercise(rest.exKey, planned.key, !!log?.sets.some((s) => s.done)) ? 'off' : fastMode
          }
          // A tap that cuts the rest short leaves it where back can find it (see
          // lib/leftRest); a rest that ran out leaves nothing.
          onClose={(expired) => {
            const left = leaveRest(rest, Date.now())
            setLeftRest(left && { ...left, clockKey: setClock.current.restingKey })
            // A tap into a hold gets the count before its clock (see `countingIn`).
            setTappedInto(expired ? null : step.stepKey)
            closeRest()
          }}
        />
      )}
      {/* Between the tap that brought a hold up and its clock: time to get the
          hand back under you. The stretch routine's count, under the same header. */}
      {countingIn && (
        <GetReady
          seconds={GET_READY_SEC}
          header={topBar}
          onHold={() => {}}
          onDone={() => {
            activeStartRef.current = Date.now()
            setTappedInto(null)
          }}
        />
      )}

      {/* Above the rest screen it plays over, and below the full-screen celebrations
          (z-60), which own the moment when one of them is up. */}
      {cheer && <SetCheer key={cheer.id} grade={cheer.grade} onDone={() => setCheer(null)} />}

      {paused && <PauseOverlay onResume={resumeWorkout} />}

      {howToEx && (
        <HowToSheet
          exerciseKey={howToEx.key}
          name={howToEx.name}
          dumbbells={!!howToEx.dumbbellPair}
          onClose={() => setHowToKey(null)}
        />
      )}

      {historyEx && (
        <ExerciseHistorySheet
          exerciseKey={historyEx.key}
          name={historyEx.name}
          target={targets.get(historyEx.key)}
          slot={progressionVariant(historyEx.key, session.variant) ?? undefined}
          // Only a genuinely unloadable move charts as reps: weighted pull-ups are
          // flagged `bodyweight` but do take added weight, so they keep the
          // weight-based metrics.
          repsOnly={!!historyEx.repsOnly}
          // A hold logs its seconds in the reps field, so its sets read as seconds
          // rather than as a count of something (see PlannedExercise.timed).
          unit={historyEx.timed ? 'sec' : 'rep'}
          onClose={() => setHistoryKey(null)}
        />
      )}

      {showCircuitRest && stations.length > 0 && (
        // Above the rest overlay (z-50) — reachable from the rest screen's menu.
        <div
          className="fixed inset-0 z-60 flex items-end bg-black/60"
          onClick={() => setShowCircuitRest(false)}
        >
          <div
            className="max-h-[80vh] w-full overflow-y-auto rounded-t-3xl bg-surface p-4"
            onClick={(e) => e.stopPropagation()}
            style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
          >
            <SheetHandle onClose={() => setShowCircuitRest(false)} />
            <h3 className="mb-3 text-lg font-bold">{roundMode ? 'rest between rounds' : 'rest between these moves'}</h3>
            <div className="flex flex-col gap-1">
              {/* One row per station, so a circuit that rests after only one of
                  them is set in one place instead of a move at a time. */}
              {/* Not on a round screen, whose stations go back to back with no rest
                  between them to set. */}
              {!roundMode && stations.map((e) => (
                <label key={e.key} className="flex items-center gap-3 rounded-xl px-2 py-1">
                  <span className="min-w-0 flex-1 truncate font-medium">after {e.name}</span>
                  <select
                    value={e.circuitRestSec ?? ''}
                    onChange={(ev) =>
                      setCircuitRest(e.key, ev.target.value === '' ? null : Number(ev.target.value))
                    }
                    className="min-h-[44px] shrink-0 rounded-xl bg-surface-2 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-accent"
                  >
                    {CIRCUIT_REST_CHOICES.map((sec) => (
                      <option key={sec ?? 'default'} value={sec ?? ''}>
                        {circuitRestLabel(sec)}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              {/* And the break after the whole round, which belongs to the circuit
                  rather than to any one station of it. Only where a round rest is
                  actually part of how the circuit is programmed — elsewhere the wrap
                  is sized to the coming exercise and there's nothing here to set. */}
              {(roundMode || stations.some((e) => e.circuitRoundRestSec != null)) && (
                <label className="flex items-center gap-3 rounded-xl px-2 py-1">
                  <span className="min-w-0 flex-1 truncate font-medium">after the round</span>
                  <select
                    value={planned.circuitRoundRestSec ?? ''}
                    onChange={(ev) =>
                      setCircuitRoundRest(ev.target.value === '' ? null : Number(ev.target.value))
                    }
                    className="min-h-[44px] shrink-0 rounded-xl bg-surface-2 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-accent"
                  >
                    {CIRCUIT_ROUND_REST_CHOICES.map((sec) => (
                      <option key={sec ?? 'default'} value={sec ?? ''}>
                        {circuitRestLabel(sec)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          </div>
        </div>
      )}

      {showList && (
        // Above the rest overlay (z-50) — reachable from the rest screen's menu.
        <div className="fixed inset-0 z-60 flex items-end bg-black/60" onClick={() => setShowList(false)}>
          <div
            ref={listScroller}
            className="max-h-[80vh] w-full overflow-y-auto rounded-t-3xl bg-surface p-4"
            onClick={(e) => e.stopPropagation()}
            style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
          >
            <SheetHandle onClose={() => setShowList(false)} />
            <h3 className="mb-3 text-lg font-bold">workout checklist</h3>
            <ChecklistClock
              startedAt={session.startedAt}
              readOffClockSec={(now) => offSecAt(offClock.current, now)}
              readRestSec={(now) => tally.current.takenSec + (restStartRef.current ? Math.max(0, (now - restStartRef.current) / 1000) : 0)}
              projected={projectedSoFar(sumTiming(wholeRows), sumTiming(remainingRows))}
              left={sumTiming(remainingRows)}
            />
            {/* A short session's way up to the whole day — there when the time
                turns out to be there, gone once it's been taken. Here rather than
                in the kebab: it's a decision about what today's workout is, made
                while reading what's left of it. Adding a single movement is at
                the foot of the list, where the new row will land. Only on a day whose short
                form is actually shorter: on a day that runs the same either way
                (every legacy starter template's) it would add nothing. */}
            {session.length === 'short' && hasShortForm(day) && (
              <div className="mb-3 flex gap-2">
                <button
                  onClick={expandToFullDay}
                  className="flex min-h-[44px] flex-1 items-center justify-center rounded-xl bg-surface-2 px-3 font-semibold active:opacity-80"
                >
                  do the full workout
                </button>
              </div>
            )}
            {/* The rows are dragged by their grips (see lib/useDragCombine): let
                go between two rows a row moves there, let go on one it joins it
                in a circuit. The line marks the gap, the ring the row. */}
            <div ref={listDrag.list} className="relative flex flex-col gap-1">
              {listDrag.gapTop != null && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 z-30 h-1 -translate-y-1/2 rounded-full bg-accent"
                  style={{ top: listDrag.gapTop }}
                />
              )}
              {checklistEntries.map((entry) => {
                // A circuit is one row, opening into its rounds (see ChecklistCircuit).
                if (entry.kind === 'circuit') {
                  const st = entry.stations
                  const keys = st.map((x) => x.key)
                  const lead = keys[0]
                  const sum = (m: Map<string, number> | null) => keys.reduce((n, k) => n + (m?.get(k) ?? 0), 0)
                  const stepOf = (r: number) => {
                    const owed = steps.findIndex((s, si) => keys.includes(s.ex.key) && s.setIndex === r && !stepDone[si])
                    return owed >= 0 ? owed : steps.findIndex((s) => keys.includes(s.ex.key) && s.setIndex === r)
                  }
                  const circuitSkipped = keys.every((k) => skipped.has(k))
                  const firstOwed = steps.findIndex((s, si) => keys.includes(s.ex.key) && !stepDone[si])
                  return (
                    <ChecklistCircuit
                      key={entry.id}
                      drag={{
                        row: listDrag.row(entry.id),
                        head: listDrag.part(entry.id),
                        handle: listDrag.handle(entry.id),
                        lifted: listDrag.draggingId === entry.id,
                        onto: listDrag.ontoId === entry.id,
                        part: (lead) => listDrag.part(`part:${lead}`),
                        partHandle: (lead) => listDrag.partHandle(`part:${lead}`, entry.id),
                        partLifted: (lead) => listDrag.draggingId === `part:${lead}`,
                      }}
                      stations={st}
                      logFor={logFor}
                      currentStepKey={step.stepKey}
                      skipped={circuitSkipped}
                      canSkip={skippable(lead)}
                      complete={keys.every((k) => isComplete(k))}
                      timeLeftSec={sum(exerciseTimeLeft)}
                      took={exerciseSpent ? { spentSec: sum(exerciseSpent), projectedSec: sum(exerciseProjected) } : undefined}
                      onJump={() => {
                        if (circuitSkipped) {
                          unskipAndJump(lead)
                          setShowList(false)
                        } else jumpToStep(firstOwed >= 0 ? firstOwed : steps.findIndex((s) => keys.includes(s.ex.key)))
                      }}
                      onToggleSkip={() => setExerciseSkipped(lead, !circuitSkipped)}
                      onToggleComplete={() => {
                        const complete = keys.every((k) => isComplete(k))
                        for (const k of keys) setExerciseComplete(k, !complete)
                      }}
                      onJumpRound={(r) => jumpToStep(stepOf(r))}
                      onSkipRound={(r, skip) => (skip ? setSetSkipped(keys, r, true) : unskipSetAndJump(keys, r))}
                      canSkipRound={(r) => canSkipSet(keys.map((k) => `${k}:${r}`))}
                      onRoundDone={(r, done) => {
                        for (const k of keys) {
                          const s = logFor(k)?.sets[r]
                          if (s && !s.skipped) controls.updateSet(k, r, { done })
                        }
                      }}
                      onEdit={(k, r, patch) => editChecklistSet(k, r, patch)}
                      apart={apart}
                      skipLabel={skipLabel}
                    />
                  )
                }
                const e = entry.exercise
                const isSkipped = skipped.has(e.key)
                const complete = isComplete(e.key)
                const exerciseLog = logFor(e.key)
                // Land on the first set of it still owed — picking an exercise you
                // half finished means carrying on with it, not redoing set one.
                // Falls back to its first set when they're all logged. By key
                // rather than by list position: the step list is built from the
                // exercises still in play, so the two only line up until a skip.
                const firstStep = steps.findIndex((s, si) => s.ex.key === e.key && !stepDone[si])
                const jumpStep = firstStep >= 0 ? firstStep : steps.findIndex((s) => s.ex.key === e.key)
                return (
                  <div
                    key={e.key}
                    ref={listDrag.row(entry.id)}
                    className={`rounded-xl px-2 ${planned.key === e.key ? 'bg-surface-2' : ''} ${listDrag.ontoId === entry.id ? DRAG_ONTO : ''}`}
                  >
                    <div
                      ref={listDrag.part(entry.id)}
                      className={`flex items-center gap-2 ${listDrag.draggingId === entry.id ? DRAG_LIFTED : ''}`}
                    >
                      <button
                        {...listDrag.handle(entry.id)}
                        aria-label={`move ${e.name}`}
                        className="-ml-2 flex min-h-[44px] w-9 shrink-0 cursor-grab items-center justify-center text-2xl text-neutral-600 active:cursor-grabbing"
                      >
                        <MdDragIndicator aria-hidden />
                      </button>
                      <button
                        onClick={() => {
                          // A skipped exercise has no step to jump to until it's
                          // back in the flow, so choosing it puts it back.
                          if (isSkipped) {
                            unskipAndJump(e.key)
                            setShowList(false)
                          } else jumpToStep(jumpStep)
                        }}
                        className={`flex-1 py-3 text-left active:opacity-70 ${isSkipped ? 'opacity-50' : ''}`}
                      >
                        <span className="text-[10px] tracking-wide text-neutral-500">{e.group}</span>
                        <span className={`block font-medium ${isSkipped ? 'line-through' : ''}`}>{e.name}</span>
                        <span className="text-xs text-neutral-500 tabular-nums">
                          {doneCount(e.key)}/{setsOwed(e.key, e.sets)} sets
                          {!isSkipped && (exerciseTimeLeft.get(e.key) ?? 0) > 0 && ` · ${formatDuration(exerciseTimeLeft.get(e.key)!).replace(/^~/, '')}`}
                          {complete && (exerciseSpent?.get(e.key) ?? 0) > 0 &&
                            ` · took ${clockText(exerciseSpent!.get(e.key)!)} · est ${clockText(exerciseProjected?.get(e.key) ?? 0)}`}
                        </span>
                      </button>
                      <HowToButton exerciseKey={e.key} name={e.name} dumbbells={!!e.dumbbellPair} />
                      {(isSkipped || skippable(e.key)) && (
                        <button
                          onClick={() => {
                            skipLabel.used()
                            setExerciseSkipped(e.key, !isSkipped)
                          }}
                          aria-label={isSkipped ? `unskip ${e.name}` : `skip ${e.name}`}
                          className="flex items-center p-2 text-2xl text-neutral-500"
                        >
                          <MdBlock className={isSkipped ? 'text-neutral-200' : 'text-neutral-600'} aria-hidden />
                          <ControlWord show={skipLabel.show} word={skipLabel.word} layout="inline" />
                        </button>
                      )}
                      {/* Nothing to mark done on an exercise that isn't being done. */}
                      {!isSkipped && (
                        <button
                          onClick={() => setExerciseComplete(e.key, !complete)}
                          aria-label={complete ? 'mark incomplete' : 'mark complete'}
                          className="p-2 text-2xl"
                        >
                          {complete ? (
                            <MdCheckCircle className="text-accent-2" aria-hidden />
                          ) : (
                            <MdRadioButtonUnchecked className="text-neutral-600" aria-hidden />
                          )}
                        </button>
                      )}
                    </div>
                    {!isSkipped && exerciseLog && (
                      <div className={`mb-2 flex flex-col gap-1 border-t border-neutral-200/10 pt-1 ${listDrag.draggingId === entry.id ? DRAG_LEFT : ''}`}>
                        {exerciseLog.sets.map((loggedSet, setIndex) => {
                          // A set not yet done holds its prefilled target (see
                          // lib/checklistEdit): shown as the prompt it is, not as
                          // a number logged. Only a done set reads as a record.
                          const isDone = !!loggedSet.done
                          const isSetSkipped = !!loggedSet.skipped
                          const stepIndex = steps.findIndex((s) => s.stepKey === `${e.key}:${setIndex}`)
                          const weightHint = loggedSet.weightLbs != null ? String(loggedSet.weightLbs) : e.bodyweight ? 'bw' : ''
                          const field = 'min-h-[40px] w-full rounded-lg bg-surface-2 px-2 text-sm tabular-nums placeholder:text-neutral-600 focus:outline-none focus:ring-2 focus:ring-accent disabled:opacity-30'
                          return (
                            <div
                              key={loggedSet.setNumber}
                              className={`flex items-center gap-2 rounded-lg px-1 ${step.stepKey === `${e.key}:${setIndex}` ? 'bg-surface-2/60' : ''}`}
                            >
                              <button
                                // A skipped set has no step to jump to until it's back
                                // in the flow, so choosing it puts it back.
                                onClick={() => (isSetSkipped ? unskipSetAndJump(e.key, setIndex) : jumpToStep(stepIndex))}
                                className={`min-h-[40px] w-10 shrink-0 text-left text-xs text-neutral-500 active:opacity-70 ${isSetSkipped ? 'line-through opacity-50' : ''}`}
                              >
                                {/* Numbered as the header numbers it; a skipped set
                                    keeps the number it was written with. */}
                                set {isSetSkipped ? setIndex + 1 : setPosition(inPlayIndices(exerciseLog.sets), setIndex).number}
                              </button>
                              {!e.repsOnly && (
                                <label className="flex min-w-0 flex-1 items-center gap-1">
                                  <span className="sr-only">set {setIndex + 1} weight</span>
                                  <input
                                    type="number"
                                    inputMode="decimal"
                                    aria-label={`${e.name} set ${setIndex + 1} weight`}
                                    value={isDone ? loggedSet.weightLbs ?? '' : ''}
                                    placeholder={isDone ? '' : weightHint}
                                    onClick={(event) => event.stopPropagation()}
                                    onChange={(event) => editChecklistSet(e.key, setIndex, { weightLbs: toWeight(event.target.value) })}
                                    disabled={isSetSkipped}
                                    className={field}
                                  />
                                  <span className="shrink-0 text-xs text-neutral-500">{loadWord(e)}</span>
                                </label>
                              )}
                              <label className="flex min-w-0 flex-1 items-center gap-1">
                                <span className="sr-only">set {setIndex + 1} reps</span>
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  min="0"
                                  aria-label={`${e.name} set ${setIndex + 1} reps`}
                                  value={isDone ? loggedSet.reps || '' : ''}
                                  placeholder={isDone ? '' : String(loggedSet.reps || '')}
                                  onClick={(event) => event.stopPropagation()}
                                  onChange={(event) => editChecklistSet(e.key, setIndex, { reps: Number(event.target.value) || 0 })}
                                  disabled={isSetSkipped}
                                  className={field}
                                />
                                <span className="text-xs text-neutral-500">reps</span>
                              </label>
                              {/* Marking done logs the set at the numbers it holds, as
                                  the set screen's tap would; unmarking takes back a
                                  set logged by a stray one. */}
                              {/* One tap drops the set from today, the same mark as
                                  skipping the whole exercise. Not on a set already
                                  logged — that's a record, taken back with its check
                                  — nor on the last set left in play. Held in place
                                  when absent so the columns stay lined up. */}
                              <button
                                onClick={() => {
                                  skipLabel.used()
                                  setSetSkipped(e.key, setIndex, !isSetSkipped)
                                }}
                                disabled={!isSetSkipped && (isDone || !canSkipSet(`${e.key}:${setIndex}`))}
                                aria-label={isSetSkipped ? `unskip set ${setIndex + 1}` : `skip set ${setIndex + 1}`}
                                className="flex items-center p-1 text-xl text-neutral-500 disabled:invisible"
                              >
                                <MdBlock className={isSetSkipped ? 'text-neutral-200' : 'text-neutral-600'} aria-hidden />
                                <ControlWord show={skipLabel.show} word={skipLabel.word} layout="inline" />
                              </button>
                              <button
                                onClick={() => controls.updateSet(e.key, setIndex, { done: !isDone })}
                                disabled={isSetSkipped}
                                aria-label={isDone ? `mark set ${setIndex + 1} incomplete` : `mark set ${setIndex + 1} complete`}
                                className="p-1 text-xl disabled:invisible"
                              >
                                {isDone ? (
                                  <MdCheckCircle className="text-accent-2" aria-hidden />
                                ) : (
                                  <MdRadioButtonUnchecked className="text-neutral-600" aria-hidden />
                                )}
                              </button>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })}
              {/* Adding a movement is an edit to this list, so it's made from
                  the list: the row it adds lands right here, at the end. */}
              <button
                onClick={() => setShowAddExercise(true)}
                className="mt-1 flex min-h-[48px] items-center justify-center gap-1 rounded-xl border border-dashed border-neutral-200/20 font-semibold text-neutral-300 active:bg-surface-2"
              >
                <MdAdd className="text-xl" aria-hidden />
                add an exercise
              </button>
            </div>
          </div>
        </div>
      )}

      {showAddExercise && (
        <div className="fixed inset-0 z-70 flex items-end bg-black/60" onClick={() => setShowAddExercise(false)}>
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-exercise-title"
            className="max-h-[80dvh] w-full overflow-y-auto rounded-t-3xl bg-surface p-4"
            onClick={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault()
              addAdHocExercise()
            }}
            style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
          >
            <SheetHandle onClose={() => setShowAddExercise(false)} />
            <h3 id="add-exercise-title" className="mb-3 text-lg font-bold">add an exercise</h3>
            <div className="flex flex-col gap-3">
              {/* A native select: the OS picker is the one list control that's
                  one thumb's work with a bar in the other hand. Grouped the way
                  the plan is, with everything logged but never planned last. */}
              <label className="flex flex-col gap-1">
                <span className="text-xs tracking-wide text-neutral-500">exercise</span>
                <select
                  value={newExercisePick}
                  onChange={(event) => pickNewExercise(event.target.value)}
                  className="min-h-[48px] rounded-xl bg-surface-2 px-3 focus:outline-none focus:ring-2 focus:ring-accent"
                >
                  <option value="">type my own</option>
                  {addableGroups.map(([group, options]) => (
                    <optgroup key={group} label={group}>
                      {options.map((o) => (
                        <option key={o.key} value={o.key}>{o.name}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              {newExercisePick === '' && (
                <label className="flex flex-col gap-1">
                  <span className="text-xs tracking-wide text-neutral-500">name</span>
                  <input
                    autoFocus
                    value={newExerciseName}
                    onChange={(event) => setNewExerciseName(event.target.value)}
                    placeholder="e.g. farmer carry"
                    className="min-h-[48px] rounded-xl bg-surface-2 px-3 focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                </label>
              )}
              <label className="flex flex-col gap-1">
                <span className="text-xs tracking-wide text-neutral-500">sets</span>
                <input type="number" min="1" max="20" inputMode="numeric" value={newExerciseSets} onChange={(event) => setNewExerciseSets(event.target.value)} className="min-h-[48px] rounded-xl bg-surface-2 px-3 tabular-nums focus:outline-none focus:ring-2 focus:ring-accent" />
              </label>
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setShowAddExercise(false)} className="min-h-[48px] flex-1 rounded-xl bg-surface-2 font-semibold active:opacity-70">cancel</button>
                <button type="submit" disabled={newExercisePick === '' && !newExerciseName.trim()} className="min-h-[48px] flex-1 rounded-xl bg-accent font-semibold text-on-accent disabled:opacity-40">add to workout</button>
              </div>
            </div>
          </form>
        </div>
      )}

      {asking === 'finish' && (
        <ConfirmSheet
          question={finishEarlyPrompt(totals.done, totals.all) ?? 'finish and log?'}
          action="finish and log"
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            setAsking(null)
            finish()
          }}
        />
      )}
      {asking === 'discard' && (
        <ConfirmSheet
          question="discard this in-progress workout?"
          action="discard workout"
          danger
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            setAsking(null)
            controls.clear()
          }}
        />
      )}
    </div>
  )
}

/**
 * The cards of a round. The button that ends the round rides the bottom of the
 * screen over them, which is where a browser leaves a field it has scrolled
 * clear of the keyboard, so the field being typed in is brought to the middle
 * of what's left instead (see useFieldInView).
 */
function RoundCards({
  fieldsRef,
  onKeyDown,
  children,
}: {
  fieldsRef: RefObject<HTMLDivElement | null>
  onKeyDown: KeyboardEventHandler<HTMLDivElement>
  children: ReactNode
}) {
  useFieldInView(fieldsRef)
  return (
    <div ref={fieldsRef} onKeyDown={onKeyDown} className="flex flex-col gap-3">
      {children}
    </div>
  )
}
