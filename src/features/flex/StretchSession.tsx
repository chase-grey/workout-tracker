import { finishEarlyPrompt, loadWord } from '../../lib/sessionWords'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSessionFade } from '../../lib/useSessionFade'
import { MdBlock, MdBolt, MdCheckCircle, MdRadioButtonUnchecked, MdShowChart, MdTrackChanges } from 'react-icons/md'
import { useData } from '../../store/DataContext'
import { RestTimer, createHoldVariantSelector } from '../../components/RestTimer'
import { SessionProgress } from '../../components/SessionProgress'
import { ChecklistClock } from '../../components/ChecklistClock'
import { clockText, closeSet, endRest, restAfter, resumeSetClock, skipSpan, spentByExercise, type SetClock, type SetKeys } from '../../lib/setClock'
import { GetReady } from '../../components/GetReady'
import { HoldTimer } from '../../components/HoldTimer'
import { ChallengeHold } from '../../components/ChallengeHold'
import { holdChallenge } from '../../lib/holdChallenge'
import { isChallenge } from '../../lib/challenge'
import { FastForwardToggle } from '../../components/FastForwardToggle'
import { PauseOverlay } from '../../components/PauseOverlay'
import { ConfirmSheet } from '../../components/ConfirmSheet'
import { TitleWithHowTo } from '../../components/HowToButton'
import { HowToSheet } from '../../components/HowToSheet'
import { ExerciseHistorySheet } from '../../components/ExerciseHistorySheet'
import { RhythmGuide } from '../../components/RhythmGuide'
import { startsNewExercise } from '../../lib/fastMode'
import { KebabMenu, type MenuItem } from '../../components/KebabMenu'
import { ControlWord } from '../../components/ControlWord'
import { useControlLabel } from '../../lib/useControlLabel'
import { PhotoStep } from './PhotoStep'
import { formatDuration, type ExerciseTimeSample } from '../../lib/estimate'
import {
  buildSessionSteps,
  buildCoreSteps,
  carriedReps,
  carriedWeight,
  heldSets,
  loadedExerciseOf,
  loadedTarget,
  loggedExerciseOf,
  flexRoundKey,
  skipsFinalRepRest,
  stepWorkSec,
  SEC_PER_REP,
  type CoreSet,
  type CoreSetStep,
  type SessionStep,
} from '../../lib/flexSteps'
import { coldGate, gateAfterStep, shotMeasurement, type PhotoGate, type PhotoKind } from '../../lib/photoSteps'
import { dueGate } from '../../lib/photoCadence'
import { type MeasureResult } from '../../lib/measure'
import { type StretchFinishSummary } from '../../store/DataContext'
import { FLEX_ROUTINES, type FlexRoutineKey } from '../../config/flexRoutines'
import { priceStretchFlow, remainingTiming, stretchTimingKey, sumTiming, timeLeftByExercise } from '../../lib/remainingTiming'
import { useStepElapsed } from '../../lib/useStepElapsed'
import { canResumeRest, restScreenSec, staleRestSec } from '../../lib/rest'
import { useOnHidden } from '../../lib/useOnHidden'
import { useBackGuard } from '../../lib/useBackGuard'
import { leaveRest, resumeLeftRest, type LeftRest } from '../../lib/leftRest'
import { useWakeLock } from '../../lib/useWakeLock'
import { storage, type RestState } from '../../services/storage'
import { toISODate } from '../../lib/dates'
import { STRETCH_CORE } from '../../config/plan'
import {
  CORE_ENTRY_GET_READY_SEC,
  POST_PHOTO_GET_READY_SEC,
  settleInSec,
  holdsOnReady,
  settleInTapStartsCount,
} from '../../lib/settleIn'
import { targetLabel } from '../../lib/progression'
import { toWeight } from '../../lib/weightField'
import { createRhythmVariantSelector } from '../../lib/rhythmVariant'
import { TAP_ZONE, useScreenTap, useTapZone } from '../../lib/useScreenTap'
import { usePressAction } from '../../lib/usePressAction'
import { useEnterNext } from '../../lib/useEnterNext'
import { HOLD_SECOND_TAP_MS, isSecondTap } from '../../lib/holdTap'
import { nextUnfinishedStep, remainingFlow } from '../../lib/setFlow'
import { landingStep, setPosition, withSkipped } from '../../lib/skipped'
import { expectedProgress, projectedSoFar } from '../../lib/sessionPace'
import { offSecAt, resumeOffClock, runningOffSec, runningOffSecSince, sessionElapsedSec, stepOff, stepOn } from '../../lib/offClock'
import { unbroken } from '../../lib/unbroken'
import { sendScreenReportSoon } from '../../services/screenReport'
import { SheetHandle } from '../../components/SheetHandle'

/**
 * Seconds of rest the menu hands out where the routine prescribes none — the feet
 * and the calf holds run one straight into the next. Needing a minute is about the
 * body rather than the plan, so the option is always there; the length is what the
 * rest of the routine rests for.
 */
const MANUAL_REST_SEC = 60

/**
 * A photo screen waiting to be shown, and what the routine does once it closes:
 *   - 'start'   — the cold screen, which runs before the routine has begun: settle
 *                 in and go into the first stretch.
 *   - 'advance' — mid-routine: the set at `index` starts its rest and hands on.

 */
type PendingPhotos = { gate: PhotoGate; index: number | null; then: 'start' | 'advance' }

/**
 * Which leg, and which of the stretch's shapes: the calf stretch's foot angle, the
 * leg the floss is on. Empty for a stretch that is neither taken a side at a time
 * nor varied set to set, and for a core set.
 */
function stepPosition(s: SessionStep): string {
  if (s.kind !== 'flex') return ''
  return [s.side && unbroken(`${s.side} leg`), s.setLabel].filter(Boolean).join(' · ')
}

/**
 * Which set of how many, counting only the sets still in play: a set skipped from
 * the checklist comes out of the count, and the ones after it are numbered by the
 * ones you'll actually do (see lib/skipped.setPosition). `inPlay` is the run's
 * steps without the skipped ones; a round is in play while either side of it is.
 * Without it, the set as the routine wrote it — what a skipped row reads.
 */
function setOfLabel(s: SessionStep, inPlay?: readonly SessionStep[]): string {
  if (!inPlay) return unbroken(`set ${s.round + 1} of ${s.maxSets}`)
  const rounds = [...new Set(inPlay.filter((o) => o.exKey === s.exKey).map((o) => o.round))].sort((a, b) => a - b)
  const at = setPosition(rounds, s.round)
  return unbroken(`set ${at.number} of ${at.of}`)
}

/**
 * The big title. A stretch taken one leg at a time, in one of three shapes, is a
 * position before it is a name: which leg and which angle is the thing you need
 * off a glance with your head down, so it takes the title and the move's own name
 * drops to the line under it.
 */
const stepTitle = (s: SessionStep) => stepPosition(s) || s.exName

/**
 * The line under the title: the move, where the title gave its place away, and
 * the set. A flex set is paced by the guide and brightens when it's done, so it
 * has no count to state; a core set's target is said once, on its card, as the
 * lift workout's is, and a rep range beside it read as a second ask.
 */
function stepDetail(s: SessionStep, inPlay: readonly SessionStep[]): string {
  return [stepPosition(s) ? s.exName : '', setOfLabel(s, inPlay)].filter(Boolean).join(' · ')
}

type RoutineChecklistProps = {
  steps: SessionStep[]
  currentKey?: string
  done: Set<string>
  skipped: Set<string>
  /** Single sets dropped from this run, by step key (see lib/skipped). */
  skippedSteps: Set<string>
  /** Whether a set can leave the flow — the last one in play can't. */
  canSkipStep: (stepKey: string) => boolean
  timeLeft: Map<string, number>
  /** The session clock at the top: so far and left, working and resting. */
  clock: ReactNode
  /** What each finished exercise took, rest included, against its projection. */
  took: Map<string, number>
  projected: Map<string, number>
  onClose: () => void
  onJump: (stepKey: string) => void
  onToggleDone: (stepKey: string) => void
  onToggleSkipped: (exKey: string, skip: boolean) => void
  onToggleStepSkipped: (stepKey: string, skip: boolean) => void
  /** Put a skipped set back and go to it. */
  onUnskipStep: (stepKey: string) => void
  /**
   * The numbers a typed-in set holds, shown in its row the way the workout
   * checklist shows a lift's. Without `onEdit` they are only read.
   */
  loadOf: (step: CoreSetStep) => CoreSet
  onEditLoad?: (step: CoreSetStep, patch: Pick<CoreSet, 'weightLbs'> | Pick<CoreSet, 'reps'>) => void
}

/** The full routine stays visible here even when an exercise leaves today's flow. */
function RoutineChecklist({
  steps,
  currentKey,
  done,
  skipped,
  skippedSteps,
  canSkipStep,
  timeLeft,
  clock,
  took,
  projected,
  onClose,
  onJump,
  onToggleDone,
  onToggleSkipped,
  onToggleStepSkipped,
  onUnskipStep,
  loadOf,
  onEditLoad,
}: RoutineChecklistProps) {
  const exercises = steps.reduce<Array<{ key: string; name: string; blockLabel: string; steps: SessionStep[] }>>(
    (groups, step) => {
      const group = groups.find((item) => item.key === step.exKey)
      if (group) group.steps.push(step)
      else groups.push({ key: step.exKey, name: step.exName, blockLabel: step.blockLabel, steps: [step] })
      return groups
    },
    [],
  )
  const skipLabel = useControlLabel('skip')

  return (
    <div className="fixed inset-0 z-60 flex items-end bg-black/60" onClick={onClose}>
      <div
        className="max-h-[80vh] w-full overflow-y-auto rounded-t-3xl bg-surface p-4"
        onClick={(e) => e.stopPropagation()}
        style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
      >
        <SheetHandle onClose={onClose} />
        <h3 className="mb-3 text-lg font-bold">routine checklist</h3>
        {clock}
        <div className="flex flex-col gap-3">
          {exercises.map((exercise) => {
            const isSkipped = skipped.has(exercise.key)
            // Finished once every set still in play is done — not when every
            // set was skipped one by one.
            const live = exercise.steps.filter((step) => !skippedSteps.has(step.stepKey))
            const finished = !isSkipped && live.length > 0 && live.every((step) => done.has(step.stepKey))
            return (
              <section key={exercise.key} className="rounded-xl bg-surface-2/40 px-2 py-1">
                <div className="flex items-center gap-2">
                  <div className={`min-w-0 flex-1 py-2 ${isSkipped ? 'opacity-50' : ''}`}>
                    <span className="block text-[10px] tracking-wide text-neutral-500">{exercise.blockLabel}</span>
                    <span className="block font-semibold">
                      <span className={isSkipped ? 'line-through' : ''}>
                        <TitleWithHowTo title={exercise.name} exerciseKey={exercise.key} name={exercise.name} />
                      </span>
                    </span>
                    {!isSkipped && (timeLeft.get(exercise.key) ?? 0) > 0 && (
                      <span className="block text-xs text-neutral-500 tabular-nums">{formatDuration(timeLeft.get(exercise.key)!).replace(/^~/, '')}</span>
                    )}
                    {finished && (took.get(exercise.key) ?? 0) > 0 && (
                      <span className="block text-xs text-neutral-500 tabular-nums">
                        took {clockText(took.get(exercise.key)!)} · est {clockText(projected.get(exercise.key) ?? 0)}
                      </span>
                    )}
                  </div>
                  <button
                    onClick={() => {
                      skipLabel.used()
                      onToggleSkipped(exercise.key, !isSkipped)
                    }}
                    aria-label={isSkipped ? `unskip ${exercise.name}` : `skip ${exercise.name}`}
                    className="flex items-center p-2 text-2xl text-neutral-500"
                  >
                    <MdBlock className={isSkipped ? 'text-neutral-200' : 'text-neutral-600'} aria-hidden />
                    <ControlWord show={skipLabel.show} word={skipLabel.word} layout="inline" />
                  </button>
                </div>
                {!isSkipped && (
                  <div className="flex flex-col gap-1 pb-1">
                    {exercise.steps.map((step) => {
                      const isDone = done.has(step.stepKey)
                      const isStepSkipped = skippedSteps.has(step.stepKey)
                      // A typed-in set's numbers sit in its row, as a lift's do in
                      // the workout checklist: a set not yet done shows what it is
                      // prefilled with as the prompt it is, a done one as the
                      // record. Typing one in is the set being logged.
                      const load = step.kind === 'core' ? loadOf(step) : null
                      const field = 'min-h-[40px] w-full rounded-lg bg-surface-2 px-2 text-sm tabular-nums placeholder:text-neutral-600 focus:outline-none focus:ring-2 focus:ring-accent disabled:opacity-30'
                      const setName = [stepPosition(step), setOfLabel(step, isStepSkipped ? undefined : live)].filter(Boolean).join(' · ')
                      return (
                        <div
                          key={step.stepKey}
                          className={`flex items-center gap-2 rounded-xl px-2 ${step.stepKey === currentKey ? 'bg-surface-2' : ''}`}
                        >
                          <button
                            // A skipped set has no step to jump to until it's back
                            // in the flow, so choosing it puts it back.
                            onClick={() => (isStepSkipped ? onUnskipStep(step.stepKey) : onJump(step.stepKey))}
                            aria-label={load ? setName : undefined}
                            className={`py-2 text-left active:opacity-70 ${load ? 'shrink-0' : 'flex-1'} ${isStepSkipped ? 'opacity-50' : ''}`}
                          >
                            <span className={`block text-sm font-medium ${isStepSkipped ? 'line-through' : ''}`}>
                              {/* Beside its numbers a set is its number, as in the
                                  workout checklist; the count is in the header. */}
                              {load ? setName.replace(/\s+of\s+\d+$/, '') : setName}
                            </span>
                          </button>
                          {load && step.kind === 'core' && (
                            <>
                              <label className="flex min-w-0 flex-1 items-center gap-1">
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  aria-label={`${exercise.name} set ${step.round + 1} weight`}
                                  value={isDone ? load.weightLbs ?? '' : ''}
                                  placeholder={isDone || load.weightLbs == null ? '' : String(load.weightLbs)}
                                  onChange={(event) => onEditLoad?.(step, { weightLbs: toWeight(event.target.value) })}
                                  readOnly={!onEditLoad}
                                  disabled={isStepSkipped}
                                  className={field}
                                />
                                <span className="shrink-0 text-xs text-neutral-500">{loadWord({})}</span>
                              </label>
                              <label className="flex min-w-0 flex-1 items-center gap-1">
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  min="0"
                                  aria-label={`${exercise.name} set ${step.round + 1} reps`}
                                  value={isDone ? load.reps || '' : ''}
                                  placeholder={isDone ? '' : String(load.reps || '')}
                                  onChange={(event) => onEditLoad?.(step, { reps: Number(event.target.value) || 0 })}
                                  readOnly={!onEditLoad}
                                  disabled={isStepSkipped}
                                  className={field}
                                />
                                <span className="shrink-0 text-xs text-neutral-500">reps</span>
                              </label>
                            </>
                          )}
                          {/* One tap drops the set from this run, the same mark as
                              skipping the exercise. Not on a set already done,
                              nor on the last one in play; held in place when
                              absent so the checks stay lined up. */}
                          <button
                            onClick={() => {
                              skipLabel.used()
                              onToggleStepSkipped(step.stepKey, !isStepSkipped)
                            }}
                            disabled={!isStepSkipped && (isDone || !canSkipStep(step.stepKey))}
                            aria-label={isStepSkipped ? 'unskip set' : 'skip set'}
                            className="flex items-center p-2 text-xl text-neutral-500 disabled:invisible"
                          >
                            <MdBlock className={isStepSkipped ? 'text-neutral-200' : 'text-neutral-600'} aria-hidden />
                            <ControlWord show={skipLabel.show} word={skipLabel.word} layout="inline" />
                          </button>
                          <button
                            onClick={() => onToggleDone(step.stepKey)}
                            disabled={isStepSkipped}
                            aria-label={isDone ? 'mark incomplete' : 'mark complete'}
                            className="p-2 text-2xl disabled:invisible"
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
              </section>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/**
 * Guided stretching or standalone office abs, selected by the saved snapshot.
 * Stretching offers mobility sets and photos; office abs offers only core sets
 * and logs workout rows without recording a stretch day.
 */
export function StretchSession({
  routine,
  onClose,
  onFinish,
}: {
  routine: FlexRoutineKey
  onClose: () => void
  /**
   * A session that was logged rather than abandoned, with its recap. Called
   * alongside `onClose`, once the write has gone in — the recap screen takes it
   * from there (see StretchFinishOverlay).
   */
  onFinish: (summary: StretchFinishSummary) => void
}) {
  const {
    settings,
    flexPlans,
    workouts,
    flexEntries,
    logFlex,
    exerciseAverages,
    logExerciseTimes,
    finishStretch,
    logCore,
  } = useData()
  // Held for the session's lifetime: which Mon–Sun week the photo cadence is
  // measured against.
  const [today] = useState(() => toISODate(new Date()))
  // The whole flow resumes from this snapshot, read once on mount: an app switch
  // or accidental refresh drops you back where you were, not at the top.
  const [saved] = useState(() => storage.loadStretch())
  // Legacy active sessions already started left; preserve their step order.
  const [startSide] = useState(saved?.startSide ?? 'left')
  const [officeAbs] = useState(saved?.officeAbs ?? false)
  const withCore = officeAbs
  const [current, setCurrent] = useState(saved?.step ?? 0)
  const [done, setDone] = useState<Set<string>>(() => new Set(saved?.done ?? []))
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set(saved?.skipped ?? []))
  const [skippedSteps, setSkippedSteps] = useState<Set<string>>(() => new Set(saved?.skippedSteps ?? []))
  const [coreReps, setCoreReps] = useState<Record<number, number>>(() => saved?.coreReps ?? {})
  // Weight per core set. A round that's absent hasn't been touched and takes the
  // prescribed load; one present with null was deliberately cleared to bodyweight.
  const [coreWeights, setCoreWeights] = useState<Record<number, number | null>>(
    () => saved?.coreWeights ?? {},
  )
  // What each open hold ran to before it was tapped off (see lib/holdChallenge),
  // by step key. The ref is the copy the finish reads: the last one is written
  // in the same breath the session may be logged in.
  const [heldSecs, setHeldSecs] = useState<Record<string, number>>(() => saved?.heldSecs ?? {})
  const heldSecsRef = useRef(heldSecs)
  // The hold on screen, as its clock last read.
  const openHoldSec = useRef(0)
  // Rep the current stretch set has reached, persisted so a refresh mid-set
  // resumes the count instead of restarting at rep 1.
  const [rep, setRep] = useState(saved?.rep ?? 1)
  // A rest still running when the app closed picks up its real remaining time
  // (it's wall-clock based, so the time away counts) unless it's long stale.
  const [rest, setRest] = useState<RestState | null>(() =>
    saved?.rest && canResumeRest(saved.rest.endsAt, Date.now()) ? saved.rest : null,
  )
  // Hands-free: every rest rolls into the next set on its own and the
  // get-into-position count that stands alone at the crossing into the core block
  // is skipped, until the fast-forward toggle is switched back off. The count a
  // rest ends on stays: the rest gave up its seconds for it, so skipping it would
  // only mean arriving at the pose late. So does a side switch's: changing legs
  // takes the same five seconds whoever is driving, and without them the other
  // side's set starts while you're still turning over. And the way into a
  // stretch not yet started holds that count on "ready?" until you tap: setting up a
  // new pose takes as long as it takes. Stretch sets roll into their rest either
  // way. Kept in the session's snapshot so a reload mid-routine
  // doesn't quietly start waiting for taps again.
  const [fast, setFast] = useState(!!saved?.fast)
  // Fresh routines pause on a preview of the first exercise so the user can get
  // oriented before the get-ready countdown begins. Older saved sessions did not
  // have this field and are treated as already started for backwards compatibility.
  const [started, setStarted] = useState(saved?.started ?? true)
  // True so the routine opens with the same "get into position" countdown that
  // follows each rest — but not over a resumed rest, which owns the screen first,
  // and not when the session is already running itself forward.
  const [preparing, setPreparing] = useState(rest == null && !fast && started)
  const [showList, setShowList] = useState(false)
  // The question the menu is waiting on an answer to, as in ActiveSession.
  const [asking, setAsking] = useState<'finish' | 'exit' | null>(null)
  // The how-to sheet for the stretch on screen (see config/howTo). Session state
  // rather than the button's own, because a sheet over a stretch has to stop its
  // clock like every other one (see `routineLive`).
  const [howToFor, setHowToFor] = useState<{ key: string; name: string } | null>(null)
  // The recent-sessions sheet for the move on screen, for one whose sets are
  // logged (see flexSteps.loggedExerciseOf). A sheet like the how-to's.
  const [historyFor, setHistoryFor] = useState<ReturnType<typeof loggedExerciseOf>>(null)
  const historyLabel = useControlLabel('history')
  // A one-off, longer get-into-position count that replaces the upcoming set's
  // own — set when a photo screen hands the routine straight to a stretch, and
  // when a side switch replaces the settle-in with a reposition.
  const [readyOverrideSec, setReadyOverrideSec] = useState<number | null>(null)
  // The rest the last tap cut short, held so Android back can step into it again
  // (see lib/leftRest), with the set its seconds were running up on the set clock.
  const [leftRest, setLeftRest] = useState<(LeftRest<RestState> & { clockKey: SetKeys | null }) | null>(null)
  // Photo screens already offered this session, so resuming doesn't re-ask.
  const [seenGates, setSeenGates] = useState<Set<string>>(() => new Set(saved?.photoGates ?? []))
  // The cold shots open the session, before anything has warmed up. A resume
  // that's already past the first set is past that moment, so it doesn't re-ask,
  // and neither does a week that already has the readings.
  const [photos, setPhotos] = useState<PendingPhotos | null>(() => {
    if (officeAbs) return null
    const cold = coldGate(routine)
    if (seenGates.has(cold.id) || (saved?.step ?? 0) > 0 || (saved?.done?.length ?? 0) > 0) {
      return null
    }
    const gate = dueGate(cold, flexEntries, today, settings.photosOff)
    return gate ? { gate, index: null, then: 'start' } : null
  })
  // When the routine began (persisted so a resumed session still measures its
  // full length) and accumulated time spent on the rest screen.
  const [startedAt] = useState(saved?.startedAt)
  // A rest too stale to reopen is settled in as the session resumes: it never
  // reaches the rest screen, so nothing else banks it, and its seconds are in the
  // total either way. The snapshot effect below writes the result straight back.
  const [resumedRestSec] = useState(
    () => Math.max(0, saved?.restSec ?? 0) + staleRestSec(saved?.rest, Date.now()),
  )
  const timingSamples = useRef<Record<string, ExerciseTimeSample>>(saved?.timingSamples ?? {})
  const restLearning = useRef(saved?.restLearning ?? { totalSec: 0, prescribedSec: 0, count: 0 })
  const restAccumSec = useRef(resumedRestSec)
  // Initial value only: a resumed rest began before the reload, so credit it from
  // its real start rather than from now.
  const restStartRef = useRef(rest ? rest.endsAt - rest.seconds * 1000 : 0)
  // What each set has actually cost on the wall clock, its rest included — the
  // checklist's "took" beside each finished exercise. Saved with the snapshot.
  const setClock = useRef<SetClock>(resumeSetClock(saved?.setClock ?? null, startedAt ?? '', startedAt, Date.now()))
  // Time under the pause curtain and on the photo screens, which the session's
  // own clock leaves out: neither is stretching nor rest, so it moves no mark on
  // the progress bar and lands on no set, in no rest and in no logged length (see
  // lib/offClock). The workout keeps the same tally for its pauses.
  const [resumedOffClock] = useState(() => resumeOffClock(saved?.offClock, photos != null, Date.now()))
  const offClock = useRef(resumedOffClock)
  // A routine that went away paused comes back paused, with the time it was gone
  // still off the clock.
  const [paused, setPaused] = useState(() => photos == null && resumedOffClock.since > 0)
  // On "ready?", waiting for the tap (see GetReady's untilTap). The wait is as
  // long as finding the strap takes, so it is off the clock like a pause.
  const [waitingReady, setWaitingReady] = useState(false)
  // The count coming up was reached by a tap: a rest tapped away, the preview
  // tapped through, a checklist row. That tap is the answer "ready?" would ask
  // for, so the count runs from it instead of asking again (see
  // lib/settleIn's holdsOnReady). Anything that reaches a count without one, a
  // set ending on its clock or a rest rolled out hands-free, clears it.
  const [tappedIn, setTappedIn] = useState(false)

  /** Move the rest currently on the clock into the session's total. */
  const bankRest = () => {
    if (restStartRef.current) {
      // Less whatever of a pause still up has run over it: hands-free can roll a
      // rest out from under the curtain.
      const now = Date.now()
      const seconds = Math.max(0, (now - restStartRef.current) / 1000 - runningOffSecSince(offClock.current, restStartRef.current, now))
      restAccumSec.current += seconds
      restLearning.current.totalSec += seconds
      restLearning.current.prescribedSec += rest?.seconds ?? 0
      restLearning.current.count += 1
    }
    restStartRef.current = 0
  }

  const plan = flexPlans[routine] ?? FLEX_ROUTINES[routine].blocks
  const allSteps = useMemo(() => officeAbs ? buildCoreSteps() : buildSessionSteps(plan, { core: false, startSide }), [plan, officeAbs, startSide])
  // Skipping an exercise takes all of its sides and sets out of the live flow,
  // and skipping a set takes just that one; allSteps keeps them all available to
  // restore from the checklist.
  const steps = useMemo(
    () => allSteps.filter((step) => !skipped.has(step.exKey) && !skippedSteps.has(step.stepKey)),
    [allSteps, skipped, skippedSteps],
  )
  // A per-side round is two mounted guides, but it is one set: draw once for the
  // round so either side gets the same animation. A later round has another key
  // and therefore takes the next random choice from the rotation. The same goes
  // for a hold's countdown shape — every animation a set wears is asked for by
  // round (see lib/roundVariant).
  const [rhythmVariantFor] = useState(() => createRhythmVariantSelector())
  const [holdVariantFor] = useState(() => createHoldVariantSelector())
  const N = steps.length
  const safeCurrent = N ? Math.min(Math.max(0, current), N - 1) : 0

  // Progression target for the typed-in sets — weight and reps both prefilled and
  // both editable. Read from that movement's own history and nothing else: what
  // the training days press out on a strapped-in incline says nothing about what
  // to hold on the floor (see plan.MAT_SITUP_KEY). The movement is the office-abs
  // block's sit-up, or the routine's own loaded exercise (the hip thrust).
  const loaded = useMemo(
    () =>
      loadedExerciseOf(allSteps) ?? {
        key: STRETCH_CORE.key,
        repMin: STRETCH_CORE.repMin,
        repMax: STRETCH_CORE.repMax,
        increment: STRETCH_CORE.increment,
      },
    [allSteps],
  )
  const coreTarget = useMemo(() => loadedTarget(workouts, loaded), [workouts, loaded])
  // Whether that target asks for more than was done last time (see lib/challenge).
  const coreChallenge = useMemo(
    () => isChallenge(workouts, loaded.key, coreTarget, loaded.repMin),
    [workouts, loaded, coreTarget],
  )
  // The sit-ups keep their numbers per set. A routine's own loaded exercise
  // carries the last set's forward, reps and weight both, as a lift does (see
  // lib/carryForward): what the first set was done at is what the second asks
  // for. It's done with a plate or without, and the day there's none is said
  // once, on the first set.
  const coreRepsFor = (round: number) =>
    officeAbs ? coreReps[round] ?? coreTarget.reps : carriedReps(coreReps, round, coreTarget.reps)
  const coreWeightFor = (round: number) =>
    officeAbs
      ? round in coreWeights ? coreWeights[round] : coreTarget.weightLbs
      : carriedWeight(coreWeights, round, coreTarget.weightLbs)
  const coreLoadOf = (s: CoreSetStep): CoreSet => ({ reps: coreRepsFor(s.round), weightLbs: coreWeightFor(s.round) })

  useEffect(() => {
    storage.saveStretch({
      step: safeCurrent,
      startSide,
      done: [...done],
      started,
      startedAt,
      routine,
      core: withCore,
      officeAbs,
      coreReps,
      coreWeights,
      heldSecs,
      rep,
      skipped: [...skipped],
      skippedSteps: [...skippedSteps],
      rest,
      // Written on every snapshot: `rest` flipping to null is the tick right after
      // a rest was banked, so the two always go to storage together.
      restSec: restAccumSec.current,
      timingSamples: timingSamples.current,
      restLearning: restLearning.current,
      setClock: setClock.current,
      photoGates: [...seenGates],
      // Opening a photo screen marks a set done, closing one adds its gate, and a
      // pause flips `paused`, so each writes a snapshot with the tally as it stands.
      offClock: offClock.current,
      fast,
    })
  }, [safeCurrent, startSide, done, started, startedAt, routine, withCore, officeAbs, coreReps, coreWeights, heldSecs, rep, skipped, skippedSteps, rest, seenGates, fast, paused, waitingReady])

  // Leave the app — another app, or the screen going dark — and hands-free
  // switches off. Its rests and paced sets run on the wall clock, so they'd
  // otherwise keep rolling the routine forward while it's out of sight.
  useOnHidden(fast, () => setFast(false))

  // Android back (the button or the edge swipe) belongs to the checklist while
  // it is open. Close the sheet and keep the routine underneath active; the
  // session-level guard in App can handle a later press.
  useBackGuard(showList, () => setShowList(false))
  useBackGuard(asking != null, () => setAsking(null))
  useBackGuard(howToFor != null, () => setHowToFor(null))
  useBackGuard(historyFor != null, () => setHistoryFor(null))

  // Back into the rest the last tap cut short, with the seconds it had left (see
  // lib/leftRest). The same interval, not a new one: the slice before the tap was
  // banked as a whole rest, so its entry is taken back here and the close puts it
  // in again with both slices counted. The span since the tap goes on running up
  // on the set that was resting, where the rest it extends belongs, and the
  // get-into-position count the rest had handed on to stands down.
  const resumeRest = () => {
    if (!leftRest) return
    const now = Date.now()
    restLearning.current.prescribedSec -= leftRest.rest.seconds
    restLearning.current.count -= 1
    restStartRef.current = now
    if (leftRest.clockKey) setClock.current = restAfter(setClock.current, leftRest.clockKey)
    setPreparing(false)
    setRest(resumeLeftRest(leftRest, now))
  }

  // What back can step into lasts only until the flow moves on: a rest opening —
  // that one again, or the next set's — or the set screen changing hands.
  useEffect(() => {
    if (rest) setLeftRest(null)
  }, [rest])
  useEffect(() => {
    setLeftRest(null)
  }, [safeCurrent])

  // A static hold has nothing to animate, so it runs on a clock of its own — see
  // HoldTimer. Read here rather than beside the set below, because the wake lock
  // sits above the empty-routine return and needs it.
  const onScreen = steps[safeCurrent]
  const holdSec = onScreen?.kind === 'flex' ? onScreen.holdSec : undefined
  // A hold with nothing prescribed (see FlexExercise.openHold), and the time it
  // is asked to beat: a little past the last one, off that movement's own rows.
  const openHold = onScreen?.kind === 'flex' && !!onScreen.openHold
  const openHoldKey = openHold ? onScreen.exKey : null
  const holdTarget = useMemo(
    () => holdChallenge(workouts, openHoldKey ?? '', holdSec ?? 30),
    [workouts, openHoldKey, holdSec],
  )

  // Nothing between you and the set: no rest, no get-into-position count, no photo
  // screen, no sheet, no pause curtain. The rhythm guide paces only while this
  // holds and a hold's clock starts only then — a set counting down behind a
  // screen you're reading is counting time you weren't in the pose. The workout's
  // timed holds run on the same rule (see ActiveSession's setScreenLive).
  const readyToFinish = N > 0 && steps.every((step) => done.has(step.stepKey)) && photos == null
  const routineLive = !readyToFinish && started && rest == null && photos == null && !paused && !showList && asking == null && howToFor == null && historyFor == null
  const setLive = routineLive && !preparing

  // With nothing over the routine — the get-into-position count included, which
  // is where a tapped-past rest lands — Android back steps the routine itself
  // back: into the rest the last tap cut short, picking up the seconds it had
  // left. That one step only — a rest that ran out, or that the flow has since
  // moved past, leaves nothing to return to, and the press falls through to App's
  // guard.
  useBackGuard(leftRest != null && routineLive, resumeRest)

  // And while it's on, the screen stays lit — a paced routine is one nobody is
  // tapping, and the phone would dim mid-hold. A hold's clock runs unattended
  // whether or not the routine is hands-free, so ninety seconds of calf stretch
  // holds the screen open too. Not under the pause curtain, where there's nothing
  // to watch.
  useWakeLock((fast || (holdSec != null && setLive)) && !paused)

  const completed = useMemo(() => steps.filter((s) => done.has(s.stepKey)).length, [steps, done])

  const initialActiveSec = onScreen?.kind === 'flex' && !onScreen.holdSec && saved?.step === safeCurrent
    ? Math.max(0, (saved.rep ?? 1) - 1) * stepWorkSec(onScreen) / onScreen.reps : 0
  const readActiveSec = useStepElapsed(onScreen?.stepKey ?? '', setLive, initialActiveSec)
  const [estimateNow, setEstimateNow] = useState(Date.now)
  useEffect(() => {
    if (!rest) return
    const timer = window.setInterval(() => setEstimateNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [rest])
  const flow = remainingFlow(steps.map((s) => done.has(s.stepKey)), safeCurrent)
    .filter((i) => !done.has(steps[i].stepKey)).map((i) => steps[i])
  const priced = priceStretchFlow(flow, coreRepsFor, fast)
  if (priced[0] && onScreen && (rest || preparing)) priced[0].setupSec = readyOverrideSec ?? settleInSec(onScreen)
  if (priced[0] && flow[0]?.stepKey === onScreen?.stepKey && started && !preparing && !rest) priced[0].setupSec = 0
  const remainingRows = remainingTiming(exerciseAverages, priced,
    flow[0]?.stepKey === onScreen?.stepKey ? readActiveSec() : 0,
    rest ? Math.max(0, (rest.endsAt - Math.max(estimateNow, Date.now())) / 1000) : 0)
  const timeLeft = remainingRows.reduce((sum, row) => sum + row.totalSec, 0)
  const exerciseTimeLeft = timeLeftByExercise(remainingRows, (key) => allSteps.find((s) => s.stepKey === key)?.exKey)
  const exerciseOf = (key: string) => allSteps.find((s) => s.stepKey === key)?.exKey
  // The whole run priced, done sets and all: what the estimate says this routine
  // costs, against which both a finished stretch's time and the time so far are
  // read (see lib/sessionPace).
  const wholeRows = remainingTiming(exerciseAverages, priceStretchFlow(steps, coreRepsFor, fast))
  // The same pricing read against the clock, for the mark on the progress bar:
  // how much of the bar the projection says should be filled by now.
  const startedMs = startedAt ? Date.parse(startedAt) : NaN
  const expectedAt = (now: number) =>
    Number.isFinite(startedMs) ? expectedProgress(wholeRows, sessionElapsedSec(startedMs, now, offClock.current)) : null
  const checklistTiming = {
    clock: (
      <ChecklistClock
        activeLabel="stretching"
        startedAt={startedAt}
        readOffClockSec={(now) => offSecAt(offClock.current, now)}
        readRestSec={(now) => restAccumSec.current + (restStartRef.current ? Math.max(0, (now - restStartRef.current) / 1000) : 0)}
        projected={projectedSoFar(sumTiming(wholeRows), sumTiming(remainingRows))}
        left={sumTiming(remainingRows)}
      />
    ),
    // Read only while the checklist is up; the rest screen's tick keeps a running
    // rest live.
    took: showList ? spentByExercise(setClock.current, Date.now(), exerciseOf) : new Map<string, number>(),
    projected: showList ? timeLeftByExercise(wholeRows, exerciseOf) : new Map<string, number>(),
  }
  const projectedSplit = (doneSet: Set<string>) => {
    const rows = remainingTiming(exerciseAverages, priceStretchFlow(steps.filter((s) => doneSet.has(s.stepKey)), coreRepsFor, fast))
    return sumTiming(rows)
  }

  // Finish the session: file the length, the completed core sets (as workout rows,
  // weight × reps) and the stretch/flex day, then hand the recap on. `doneSet` is
  // passed explicitly so the set just completed is included without waiting for
  // the state update.
  const finishWith = (doneSet: Set<string>) => {
    // The rest screen carries the finish actions, so bank the rest still on the
    // clock rather than logging it as time stretching.
    bankRest()
    void logExerciseTimes({
      exercises: Object.entries(timingSamples.current).filter(([key]) => doneSet.has(key)).map(([, sample]) => sample),
      restTotalSec: restLearning.current.totalSec,
      restPrescribedSec: restLearning.current.prescribedSec,
      restCount: restLearning.current.count,
    })
    const coreSets = steps
      .filter((s): s is CoreSetStep => s.kind === 'core' && doneSet.has(s.stepKey))
      .map((s) => ({ reps: coreRepsFor(s.round), weightLbs: coreWeightFor(s.round) }))
    if (officeAbs) {
      logCore(coreSets, 'core')
      onClose()
      return
    }
    void finishStretch({
      routine,
      startSide: steps.filter((s) => s.kind === 'flex')
        .find((s) => s.side && doneSet.has(s.stepKey))?.side,
      // The core block may have been offered at session start and then skipped
      // from the checklist; don't describe that session as "stretch + core".
      withCore: withCore && !skipped.has(STRETCH_CORE.key),
      coreSets,
      coreExercise: loaded.key,
      holds: heldSets(steps, doneSet, heldSecsRef.current),
      duration: startedAt
        ? {
            totalSec: sessionElapsedSec(new Date(startedAt).getTime(), Date.now(), offClock.current),
            restSec: restAccumSec.current,
            projected: projectedSplit(doneSet),
          }
        : undefined,
    }).then((summary) => {
      onFinish(summary)
      onClose()
    }).catch(() => { /* Keep the session available; SaveStatus explains the failure. */ })
  }

  // A hold's first tap only marks where it landed; a second inside the window ends
  // the hold (see lib/holdTap). The mark comes off when the window closes.
  const [tapMark, setTapMark] = useState<{ x: number; y: number; at: number } | null>(null)
  useEffect(() => {
    if (!tapMark) return
    const timer = window.setTimeout(() => setTapMark(null), HOLD_SECOND_TAP_MS)
    return () => window.clearTimeout(timer)
  }, [tapMark])

  // Keep this hook before the empty-routine return so its order is stable across
  // sessions. It is disabled while an overlay or completion screen owns input.
  const screenTap = useScreenTap((at) => {
    if (N === 0 || !setLive) return
    // An open hold is over when you say so: the one tap, since the clock was
    // only ever waiting on it.
    if (openHold) {
      completeSetAndAdvance()
      return
    }
    if (holdSec) {
      const now = Date.now()
      if (!isSecondTap(tapMark?.at ?? null, now)) {
        setTapMark({ ...at, at: now })
        return
      }
      setTapMark(null)
      completeSetAndAdvance(false)
      return
    }
    completeSetAndAdvance()
  }, N > 0 && setLive)
  // The core set's card with no blank space left under it gets a `done` button
  // in its place, as the lift session's cards do (see useTapZone). Pressed
  // straight out of a field, so it takes the press handling the lift's does.
  const tapZone = useTapZone()
  const donePress = usePressAction(() => {
    if (N > 0 && setLive) completeSetAndAdvance()
  })

  // Enter in the core card's last field is the same tap, from the keyboard; in
  // the weight field it moves on to the reps (see useEnterNext). Only the core
  // set has fields, so there is no hold here for it to cut short.
  const fieldsRef = useRef<HTMLDivElement>(null)
  const fieldsEnter = useEnterNext(fieldsRef, () => {
    if (N > 0 && setLive) completeSetAndAdvance()
  })

  const fadeRef = useSessionFade(
    photos ? `photo:${photos.gate.id}` : readyToFinish ? 'finish' : !started ? 'preview' : rest ? 'rest' : preparing ? 'ready' : steps[safeCurrent]?.stepKey ?? 'empty',
  )

  if (N === 0) {
    const allSkipped = allSteps.length > 0
    // Nothing is in play to skip from here; a set can only come back.
    const restoreStep = (key: string) => {
      setSkippedSteps((current) => withSkipped(current, key, false))
      setCurrent(0)
      setPreparing(!fast)
    }
    return (
      <div className="flex min-h-full flex-col gap-4 pb-24 pt-16 text-center">
        <p className="text-neutral-500">
          {allSkipped ? 'all exercises skipped.' : 'no stretches in your routine. add some in settings → edit stretch routine.'}
        </p>
        {allSkipped ? (
          <>
            <button onClick={() => setShowList(true)} className="min-h-[44px] rounded-xl bg-surface font-medium">
              routine checklist
            </button>
            <button onClick={() => finishWith(done)} className="min-h-[56px] rounded-2xl bg-accent text-lg font-bold text-on-accent">
              finish
            </button>
          </>
        ) : (
          <button onClick={onClose} className="min-h-[44px] rounded-xl bg-surface font-medium">
            back
          </button>
        )}
        {showList && (
          <RoutineChecklist
            steps={allSteps}
            done={done}
            skipped={skipped}
            skippedSteps={skippedSteps}
            canSkipStep={() => false}
            timeLeft={exerciseTimeLeft}
            {...checklistTiming}
            onClose={() => setShowList(false)}
            loadOf={coreLoadOf}
            onJump={() => {}}
            onToggleDone={() => {}}
            onToggleStepSkipped={restoreStep}
            onUnskipStep={restoreStep}
            onToggleSkipped={(key, skip) => {
              setSkipped((current) => {
                const next = new Set(current)
                if (skip) next.add(key)
                else next.delete(key)
                return next
              })
              if (!skip) {
                setCurrent(0)
                setPreparing(!fast)
              }
            }}
          />
        )}
      </div>
    )
  }

  if (readyToFinish) {
    return (
      <div ref={fadeRef} className="flex min-h-full flex-1 items-center justify-center px-6">
        <button
          type="button"
          onClick={() => finishWith(done)}
          className="min-h-[56px] w-full max-w-sm rounded-2xl bg-accent text-lg font-bold text-on-accent active:opacity-80"
        >
          finish
        </button>
      </div>
    )
  }

  const step = steps[safeCurrent]
  // The step this one follows. It decides two things: whether the settle-in ahead
  // of this set is a reposition within a stretch already built or the full setup of
  // a new one, and whether a rest led into the set on screen.
  const prevStep = steps[safeCurrent - 1]

  const getReadySec = settleInSec(step, prevStep)

  // Whether any set of `target`'s exercise is logged yet, as of `doneSet`.
  const exerciseStarted = (target: SessionStep, doneSet: Set<string>) =>
    steps.some((s) => s.exKey === target.exKey && doneSet.has(s.stepKey))
  // The set on screen is the first of its exercise — where hands-free waits for
  // your tap before going on (see lib/fastMode's startsNewExercise).
  const intoNewExercise = startsNewExercise(prevStep?.exKey, step.exKey, exerciseStarted(step, done))
  // The same crossing with nothing in front of it: an exercise left at the head
  // of the routine by a skip. The routine's real opening is answered by the
  // preview's tap before this is ever read.
  const atUnstartedHead = prevStep == null && !exerciseStarted(step, done)

  // Route a captured angle into the right field. The shot fixes cold vs warm;
  // which pose it lands in follows the angles the camera actually returned, so
  // switching pose mid-capture still logs the reading somewhere sensible.
  const logMeasurement = (kind: PhotoKind, result: MeasureResult) => {
    void logFlex(shotMeasurement(kind, result))
  }

  const toggleDone = (key: string) =>
    setDone((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  // A number typed into a checklist set is that set being logged: it's marked
  // done, as the workout checklist marks a lift's (see lib/checklistEdit), and
  // the field left alone keeps what it was prefilled with.
  const editCoreLoad = (s: CoreSetStep, patch: Pick<CoreSet, 'weightLbs'> | Pick<CoreSet, 'reps'>) => {
    if ('reps' in patch) setCoreReps((prev) => ({ ...prev, [s.round]: patch.reps }))
    else setCoreWeights((prev) => ({ ...prev, [s.round]: patch.weightLbs }))
    setDone((prev) => (prev.has(s.stepKey) ? prev : new Set(prev).add(s.stepKey)))
  }

  /** Move to a different set — each one starts its rep count over. */
  const goToStep = (i: number) => {
    setCurrent(i)
    setRep(1)
  }

  /** Drop every set of an exercise from this run, or put the exercise back. */
  const setExerciseSkipped = (key: string, skip: boolean) => {
    const nextSkipped = new Set(skipped)
    if (skip) nextSkipped.add(key)
    else nextSkipped.delete(key)

    const nextSteps = allSteps.filter((candidate) => !nextSkipped.has(candidate.exKey))
    const leaving = skip && step.exKey === key
    const currentAllIndex = allSteps.findIndex((candidate) => candidate.stepKey === step.stepKey)
    const landing = leaving
      ? (allSteps.slice(currentAllIndex + 1).find((candidate) => !nextSkipped.has(candidate.exKey) && !done.has(candidate.stepKey))
        ?? nextSteps.find((candidate) => !done.has(candidate.stepKey))
        ?? nextSteps[0])
      : nextSteps.find((candidate) => candidate.stepKey === step.stepKey) ?? nextSteps[0]

    setSkipped(nextSkipped)
    setCurrent(landing ? nextSteps.findIndex((candidate) => candidate.stepKey === landing.stepKey) : 0)
    setRep(1)

    if (leaving) {
      // A rest or setup count aimed at the exercise being removed no longer has a
      // destination. Start the replacement exercise with its ordinary setup.
      if (rest) bankRest()
      setRest(null)
      setReadyOverrideSec(null)
      setTappedIn(false)
      setPreparing(!!landing && (!fast || !exerciseStarted(landing, done)) && settleInSec(landing) > 0)
    }
  }

  /**
   * Drop one set from this run, or put it back (see lib/skipped).
   *
   * The flow is rebuilt around it, so the set on screen is held by key. Skipping
   * the set on screen moves on to the next one still owed, the way skipping its
   * exercise would, and the rest or setup count that was leading into it goes
   * with it. With `jump`, putting a set back also goes to it, by the same path a
   * checklist jump takes.
   */
  const setStepSkipped = (key: string, skip: boolean, jump = false) => {
    if (skip && !steps.some((candidate) => candidate.stepKey !== key)) return
    const nextSkippedSteps = withSkipped(skippedSteps, key, skip)
    const nextSteps = allSteps.filter(
      (candidate) => !skipped.has(candidate.exKey) && !nextSkippedSteps.has(candidate.stepKey),
    )
    const landingKey = skip
      ? landingStep(steps.map((candidate) => candidate.stepKey), (k) => k !== key, (k) => done.has(k), step.stepKey)
      : jump ? key : step.stepKey
    const at = Math.max(0, nextSteps.findIndex((candidate) => candidate.stepKey === landingKey))
    const landing = nextSteps[at]
    setSkippedSteps(nextSkippedSteps)
    setCurrent(at)
    if (landingKey === step.stepKey) return
    setRep(1)
    if (rest) {
      bankRest()
      setClock.current = endRest(setClock.current, Date.now())
    }
    setRest(null)
    if (jump) {
      const ready = landing ? settleInSec(landing, step) : 0
      setReadyOverrideSec(ready > 0 ? ready : null)
      setTappedIn(true)
      setPreparing(ready > 0)
      setShowList(false)
      return
    }
    setReadyOverrideSec(null)
    setTappedIn(false)
    setPreparing(!!landing && (!fast || !exerciseStarted(landing, done)) && settleInSec(landing) > 0)
  }

  // Bank the rest slice just spent, then hand the screen to the get-ready count.
  //
  // Every rest ends on that count, however it ended: the rest was shortened by it
  // when it opened (see advanceFrom), so a rest run out hands-free and one cut
  // short by a tap both land on the same settle-in. The exception is a set with
  // no settle-in at all — one inside the core block — which goes straight on.
  const closeRest = () => {
    bankRest()
    setClock.current = endRest(setClock.current, Date.now())
    setRest(null)
    setPreparing(getReadySec > 0)
  }

  /**
   * Hand the screen to a count of `sec` before the coming set, with no rest.
   *
   * Hands-free there is no count, and no override is left behind either — a stale
   * one would still be on the clock when the next rest ended. A count of zero is
   * refused for a harder reason: `preparing` is what stands the rhythm guide and
   * the screen tap down, so a count that renders nothing would leave the routine
   * with no way forward at all.
   *
   * `fresh` is a crossing into an exercise not yet started, which keeps its count
   * hands-free too — held until you tap (see `intoNewExercise`).
   */
  const straightToGetReady = (sec: number, fresh = false) => {
    if ((fast && !fresh) || sec <= 0) {
      setPreparing(false)
      return
    }
    setReadyOverrideSec(sec)
    setPreparing(true)
  }

  // Start the finished set's rest and move on — or wrap up, on the last step.
  const advanceFrom = (index: number, doneSet: Set<string>) => {
    const next = nextUnfinishedStep(steps.map((step) => doneSet.has(step.stepKey)), index)
    const finished = steps[index]
    // A set's time runs on through the rest after it; anything else ends it here
    // (see lib/setClock).
    const endSetClock = () => { setClock.current = closeSet(setClock.current, finished.stepKey, Date.now()) }
    if (next == null) {
      endSetClock()
      return
    }
    const fresh = startsNewExercise(finished.exKey, steps[next].exKey, exerciseStarted(steps[next], doneSet))
    goToStep(next)
    // The tap that ends a set says the set is over, not that you're in position
    // for the next one. Only the tap off the rest that follows says that.
    setTappedIn(false)

    // Crossing from the mobility routine into the core block skips the rest — the
    // last stretch leaves you rested, so go straight to a get-into-position count
    // (or, running hands-free, straight to the set — once you've tapped in).
    if (finished.kind === 'flex' && steps[next].kind === 'core') {
      endSetClock()
      straightToGetReady(CORE_ENTRY_GET_READY_SEC, fresh)
      return
    }
    // The other side of the same round: a reposition, not a rest, so it must not
    // be banked into the rest tally — the session's time-left estimate reads that
    // number, and counting every leg swap as rest would drift it badly.
    //
    // Counted hands-free too, unlike the crossing into core: there's no rest in
    // front of it to have got you into position.
    if (finished.kind === 'flex' && finished.sideSwitchSec) {
      endSetClock()
      // The exercise's own count: some changes of side are a kneel and a re-set,
      // and the seconds are a setting (see settings/SideSwitchSetting).
      setReadyOverrideSec(finished.sideSwitchSec)
      setPreparing(true)
      return
    }
    // The rest ends on the coming set's settle-in, and those seconds come out of
    // the rest rather than being added after it (see lib/rest's restScreenSec):
    // what the stretch prescribes is how long until the next set starts, and a
    // routine of twelve sets would otherwise run minutes long.
    //
    // A stretch that prescribes no rest at all (the feet and calf holds) and one
    // whose whole rest is settle-in both hand straight to the count rather than
    // flashing a rest screen that's already over.
    const ready = settleInSec(steps[next], finished)
    const restSec = restScreenSec(finished.restSec, ready)
    if (restSec <= 0) {
      endSetClock()
      straightToGetReady(ready, fresh)
      return
    }
    restStartRef.current = Date.now()
    setClock.current = restAfter(setClock.current, finished.stepKey)
    setRest({ seconds: restSec, endsAt: Date.now() + restSec * 1000 })
  }

  // Complete the set before offering photos or the separate finish screen.
  // `sample` is off for a hold tapped short of its clock: what it ran isn't the
  // hold, so it says nothing about how long the stretch takes.
  const completeSetAndAdvance = (sample = true) => {
    const seconds = readActiveSec()
    // A resumed partial set cannot supply a complete historical observation.
    if (sample && !done.has(step.stepKey) && seconds >= 2 && seconds <= 600 && !(saved?.step === safeCurrent && (saved.rep ?? 1) > 1)) {
      const work = step.kind === 'flex' ? stepWorkSec(step) : coreRepsFor(step.round) * SEC_PER_REP
      timingSamples.current[step.stepKey] = { exercise: stretchTimingKey(step, work), totalActiveSec: seconds, sets: 1 }
    }
    if (step.kind === 'flex' && step.openHold) {
      heldSecsRef.current = { ...heldSecsRef.current, [step.stepKey]: Math.round(openHoldSec.current) }
      setHeldSecs(heldSecsRef.current)
    }
    const nextDone = new Set(done).add(step.stepKey)
    setDone(nextDone)
    // A photo moment holds the flow on its own screen first: the rest clock only
    // starts once you're through with the camera.
    const gate = dueGate(gateAfterStep(steps, safeCurrent, routine), flexEntries, today, settings.photosOff)
    if (gate && !seenGates.has(gate.id)) {
      offClock.current = stepOff(offClock.current, Date.now())
      setPhotos({ gate, index: safeCurrent, then: 'advance' })
      return
    }
    advanceFrom(safeCurrent, nextDone)
  }

  // The warm tailor's photo pauses between sets: taking or skipping it resumes
  // the normal rest. Other photo exits preview the coming exercise first. Photos
  // that close out the routine log it outright — the save/skip press already was
  // the deliberate one, so no finish button follows it.
  /**
   * A pause or a photo screen ended: its seconds come off the set clock's running
   * span, off a rest still on screen behind it, and out of the session's length.
   */
  const backOnTheClock = () => {
    const now = Date.now()
    setClock.current = skipSpan(setClock.current, runningOffSec(offClock.current, now), now)
    if (restStartRef.current) {
      restStartRef.current += runningOffSecSince(offClock.current, restStartRef.current, now) * 1000
    }
    offClock.current = stepOn(offClock.current, now)
  }
  const pauseRoutine = () => {
    offClock.current = stepOff(offClock.current, Date.now())
    setPaused(true)
  }
  // A pause lifted over "ready?" leaves the clock standing: the wait is still on.
  const resumeRoutine = () => {
    if (!waitingReady) backOnTheClock()
    setPaused(false)
  }
  // The wait on "ready?" began or ended. Ended under the pause curtain, the clock
  // stays stopped until the curtain lifts.
  const holdForReady = (holding: boolean) => {
    if (holding) offClock.current = stepOff(offClock.current, Date.now())
    else if (!paused) backOnTheClock()
    setWaitingReady(holding)
  }

  const closePhotos = (_tookAny: boolean) => {
    if (!photos) return
    // Before anything below starts a rest, closes the set or logs the routine:
    // the camera's seconds come off the set clock's running span and out of the
    // session's length.
    backOnTheClock()
    setSeenGates((prev) => new Set(prev).add(photos.gate.id))
    const { then, index } = photos
    setPhotos(null)
    if (then === 'advance' && index != null) {
      const next = nextUnfinishedStep(steps.map((step) => done.has(step.stepKey)), index)
      if (next == null) {
        advanceFrom(index, done)
        finishWith(done)
        return
      }
      if (photos.gate.id === 'warm-tailors') {
        advanceFrom(index, done)
        return
      }
      goToStep(next)
    }
    setStarted(false)
    setPreparing(false)
    setReadyOverrideSec(POST_PHOTO_GET_READY_SEC)
  }

  // Tapping the screen finishes the set — your hands are busy mid-stretch, so
  // the whole page is the target rather than one button. Controls (the kebab, the
  // core block's own fields) keep their own job, an overlay that owns the screen
  // swallows the tap, and the last set leads to a separate finish screen.
  // A timed hold takes two taps: it runs on a clock of its own and closes itself,
  // and a single stray tap shouldn't cut ninety seconds of it short.
  // The set ending itself is worth a buzz: mid-stretch you're rarely looking at
  // the screen, so rest starting would otherwise be silent (the rest timer buzzes
  // when it runs out for the same reason). Not for a hold, which buzzes at its
  // own target already.
  const intoRestOnTarget = () => {
    navigator.vibrate?.(200)
    completeSetAndAdvance()
  }

  // The rest that led into the set on screen: the one the step before it
  // prescribed (see advanceFrom). Zero when there wasn't one — the routine's
  // first set, a side switch, a stretch that rests not at all, and the crossing
  // out of the mobility routine into the core block, which hands you to the
  // sit-ups already rested off the last stretch.
  const restBeforeSec =
    !prevStep || (prevStep.kind === 'flex' && step.kind === 'core') ? 0 : prevStep.restSec

  // Rest again before the set on screen — for the rest that was cut short, or the
  // one hands-free rolled straight through. It runs and banks like any other, and
  // the get-into-position count follows it as usual, so you settle back into the
  // pose before the pace picks up again.
  const reopenRest = (sec: number) => {
    // Whatever count is on screen gives way to the rest, and the walk back from
    // the camera is already behind you: what follows this rest is the ordinary
    // settle-in for the coming set.
    setPreparing(false)
    setReadyOverrideSec(null)
    // Shortened by the count it ends on, like any other rest, and all count when
    // there's nothing left over for a rest screen.
    const restSec = restScreenSec(sec, getReadySec)
    if (restSec <= 0) {
      straightToGetReady(getReadySec)
      return
    }
    restStartRef.current = Date.now()
    setRest({ seconds: restSec, endsAt: Date.now() + restSec * 1000 })
  }

  // Shared by the header and the rest screen, so the same actions stay reachable
  // while resting instead of forcing you to end rest to get at them.
  const menuItems: MenuItem[] = [
    // Off the rest screen only — there's nothing to go back to while it's up. A set
    // the routine ran straight into (a side switch, or the feet and calf holds,
    // which prescribe no rest at all) still gets the option, since needing a minute
    // is about the body rather than the plan — it just doesn't call it going back.
    ...(rest == null
      ? [
          restBeforeSec > 0
            ? { label: 'back to rest', onClick: () => reopenRest(restBeforeSec) }
            : { label: 'take a rest', onClick: () => reopenRest(MANUAL_REST_SEC) },
        ]
      : []),
    { label: 'pause routine', onClick: pauseRoutine },
    // What this screen looks like on this phone, sent where `npm run
    // save-errors` reads it (see services/screenReport). In both sessions.
    { label: 'report screen', onClick: () => void sendScreenReportSoon('stretch session') },
    {
      label: 'finish and log',
      // Asks first while sets are left, as the lift workout's menu does: the
      // routine's own finish button only shows once there's nothing left to do.
      onClick: () => {
        if (finishEarlyPrompt(completed, N)) setAsking('finish')
        else finishWith(done)
      },
    },
    {
      label: 'discard routine',
      danger: true,
      // Nothing done is nothing lost; anything done is asked about, the way the
      // lift workout asks before it's discarded.
      onClick: () => {
        if (completed === 0) onClose()
        else setAsking('exit')
      },
    },
  ]

  // The top of the screen, built once and rendered on the set screen and on every
  // screen that covers it — the rest timer, the get-into-position count — so
  // nothing above the fold changes as the routine moves between them: the same
  // progress bar, the same stretch named, the same set of it coming, and the same
  // controls — reachable while you sit down or settle in as much as while you're
  // in the pose.
  //
  // Which set it names is right on all three: the flow advances *before* resting
  // (see advanceFrom), so through a rest and the count that follows it `step` is
  // already the set they lead into.
  const logged = loggedExerciseOf(step)
  const topBar = (
    <div className="flex flex-col gap-3">
      {/* How much of the whole routine is still ahead of you. */}
      <SessionProgress
        done={completed}
        total={N}
        unit="sets"
        timeLeftLabel={`${formatDuration(timeLeft)} left`}
        onTimeClick={() => setShowList(true)}
        expected={expectedAt}
      />

      <header className="flex items-start justify-between gap-2">
        {/* A tight line box on the session's type size (see .session-type) comes
            out a hair over the 44px controls beside it, so the title's first line
            sits on their centreline. */}
        <h2 className="min-w-0 text-3xl font-bold leading-tight">
          <TitleWithHowTo
            title={stepTitle(step)}
            exerciseKey={step.exKey}
            name={step.exName}
            onOpen={() => setHowToFor({ key: step.exKey, name: step.exName })}
          />
        </h2>
        {/* A tap on the rest screen ends rest, so these keep theirs to themselves. */}
        <div className="flex shrink-0 items-start" onClick={(e) => e.stopPropagation()}>
          {/* No turbo here: every stretch set already advances itself, and
              there's no learned per-set timing to run the core block's rep entry
              on. */}
          {/* A move whose sets are logged has past attempts to read this one
              against, as every lift does (see flexSteps.loggedExerciseOf). */}
          {logged && (
            <button
              onClick={() => {
                historyLabel.used()
                setHistoryFor(logged)
              }}
              aria-label={`recent sessions for ${logged.name}`}
              className="flex min-h-[44px] w-11 flex-col items-center justify-center rounded-xl text-neutral-400 active:bg-surface-2"
            >
              <MdShowChart className="text-2xl" aria-hidden />
              <ControlWord show={historyLabel.show} word={historyLabel.word} />
            </button>
          )}
          <FastForwardToggle mode={fast ? 'on' : 'off'} onPress={() => setFast(!fast)} />
          <KebabMenu items={menuItems} />
        </div>
      </header>

      {/* The move the position belongs to and which set of it — which leg and
          which of the calf stretch's three shapes are up in the title, where they
          can't be missed mid-stretch. Under the header rather than beside its
          controls, as the lift workout's is, so it has the whole width of the
          screen before it wraps. */}
      <p className="-mt-2 text-lg font-medium text-neutral-400">{stepDetail(step, steps)}</p>
    </div>
  )

  return (
    // session-type: every piece of text in here — the hold's title, the rep count,
    // the rest and settle-in screens over it — is read from the far end of a mat,
    // so the whole tree takes the larger type scale (see index.css).
    <div ref={fadeRef} className="session-type stretch-session flex min-h-full flex-col gap-3">
      {topBar}

      {!started && photos == null && (
        <button
          type="button"
          aria-label={`Begin ${step.exName}`}
          onClick={(event) => {
            event.stopPropagation()
            setStarted(true)
            setReadyOverrideSec(Math.max(POST_PHOTO_GET_READY_SEC, getReadySec))
            setTappedIn(true)
            setPreparing(true)
          }}
          className="keep-dark fixed inset-0 z-80 flex h-full w-full flex-col items-center justify-center gap-2 bg-black px-6 text-center focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-accent"
        >
          {/* Unlike the header, the move leads here: this is the screen you get set
              up from, and "right leg" alone doesn't say what to set up for. */}
          <span className="text-3xl font-bold">{step.exName}</span>
          {stepPosition(step) && <span className="text-lg text-neutral-400">{stepPosition(step)}</span>}
        </button>
      )}

      {step.kind === 'flex' ? (
        // A hold or a paced set has nothing to edit, so the guide and the space
        // under it are the tap zone. The header above is not.
        <div className="flex flex-1 flex-col" {...TAP_ZONE} {...screenTap}>
        {openHold ? (
          // Nothing prescribed: the clock counts up against the time to beat and
          // waits on the tap that ends it.
          <ChallengeHold
            key={step.stepKey}
            targetSec={holdTarget.targetSec}
            lastSec={holdTarget.lastSec}
            running={setLive}
            onTick={(sec) => {
              openHoldSec.current = sec
            }}
          />
        ) : holdSec ? (
          <HoldTimer
            key={step.stepKey}
            targetSec={holdSec}
            variant={holdVariantFor(flexRoundKey(step))}
            onVariantChange={(v) => holdVariantFor.keep(flexRoundKey(step), v)}
            // The set being on screen is the whole of the start signal, and the
            // count leading in is what covers getting into the pose. Standing the
            // clock down when it isn't (a rest reopened over it, the curtain, the
            // checklist) is the same call the rhythm guide's `running` makes.
            running={setLive}
            // And the clock closes the set, hands-free or not, exactly as the paced
            // sets close themselves on their target rep: ninety seconds is what was
            // prescribed, and waiting on a tap only means holding it longer. On the
            // closing set it stops at the finish button rather than logging the
            // session off a timer.
            onTargetEnd={() => completeSetAndAdvance()}
          />
        ) : (
          <RhythmGuide
            key={step.stepKey}
            tempo={step.tempo}
            forwardBack={step.exKey === 'sciatic_floss'}
            skipFinalRepRest={skipsFinalRepRest(step)}
            reps={step.reps}
            variant={rhythmVariantFor(flexRoundKey(step), step.tempo, step.exKey === 'sciatic_floss')}
            onVariantChange={(v) => rhythmVariantFor.keep(flexRoundKey(step), v)}
            running={setLive}
            startRep={rep}
            onRep={setRep}
            // A stretch set always ends itself: the target rep rolls it into its
            // rest whether or not the routine is running hands-free. Mid-pose there
            // is nothing to decide — the hold is over when the reps are done, and
            // waiting for a tap only means holding it longer than prescribed. On
            // the closing set (core skipped, so a stretch closes the routine) it
            // still ends itself, and then waits on the finish button rather than
            // logging the session on a timer.
            onTargetHit={intoRestOnTarget}
            // Same either way: with no tap coming, the guide brightens a step on
            // the rep that's about to end the set — and keeps its rep count off
            // the screen, since there's nothing left to time by it.
            endsOnTarget
          />
        )}
        </div>
      ) : (
        // The core set's card is where a tap reaches for a field, so neither it
        // nor the space around it ends the set; the blank space under it does.
        <>
        <div ref={fieldsRef} onKeyDown={fieldsEnter} className="flex flex-col gap-4 rounded-2xl bg-surface p-4">
          {/* What to go for, said the way the lift session says it: a target that
              is a step up from last time is a challenge, and wears the bolt. */}
          {coreChallenge ? (
            <p className="flex items-center justify-center gap-1.5 rounded-xl bg-accent/15 px-3 py-2 text-sm font-bold text-accent">
              <MdBolt aria-hidden />
              {targetLabel(coreTarget)}
            </p>
          ) : (
            <p className="flex items-center justify-center gap-1 text-sm font-medium text-accent">
              <MdTrackChanges aria-hidden />
              {targetLabel(coreTarget)}
            </p>
          )}
          {/* The same weight-and-reps pair the guided workout logs a set with — the
              plate is part of what was done, and prescribing the next set needs it. */}
          <div className="flex items-end justify-center gap-3">
            <label className="flex flex-1 flex-col items-center gap-1">
              <span className="text-xs tracking-wide text-neutral-500">{loadWord({})}</span>
              <input
                type="number"
                inputMode="decimal"
                placeholder=""
                value={coreWeightFor(step.round) ?? ''}
                onChange={(e) =>
                  setCoreWeights((prev) => ({ ...prev, [step.round]: toWeight(e.target.value) }))
                }
                className="min-h-[64px] w-full rounded-xl bg-surface-2 px-2 text-center text-3xl font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </label>
            <span className="pb-5 text-2xl text-neutral-600">×</span>
            <label className="flex flex-1 flex-col items-center gap-1">
              <span className="text-xs tracking-wide text-neutral-500">reps</span>
              <input
                type="number"
                inputMode="numeric"
                placeholder="reps"
                value={coreRepsFor(step.round) || ''}
                onChange={(e) =>
                  setCoreReps((prev) => ({ ...prev, [step.round]: Number(e.target.value) || 0 }))
                }
                className="min-h-[64px] w-full rounded-xl bg-surface-2 px-2 text-center text-3xl font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </label>
          </div>
        </div>
        {/* No blank space left under the card to tap: the same action, as a button.
            Not while the keyboard is up, where Enter is the tap (issue #70). */}
        {tapZone.wantsButton && (
          <button
            {...donePress}
            className="mt-1 flex min-h-[56px] shrink-0 items-center justify-center rounded-2xl bg-accent text-lg font-bold text-on-accent active:opacity-80"
          >
            done
          </button>
        )}
        {/* The tap zone: whatever the card leaves of the screen. */}
        <div ref={tapZone.ref} className="min-h-0 flex-1" {...TAP_ZONE} {...screenTap} />
        </>
      )}

      {rest != null && (
        <RestTimer
          seconds={rest.seconds}
          endsAt={rest.endsAt}
          // The same top of the screen the set behind it has — the bar, the stretch,
          // the set coming and this session's own controls all included, so nothing
          // up there moves when rest opens.
          header={topBar}
          fastMode={fast ? 'on' : 'off'}
          // A tap that cuts the rest short leaves it where back can find it (see
          // lib/leftRest); a rest that ran out leaves nothing. The same
          // tap is the "ready" the count after it would otherwise ask for; a
          // rest that rolled itself out hands-free was not asked anything.
          onClose={(expired) => {
            const left = leaveRest(rest, Date.now())
            setLeftRest(left && { ...left, clockKey: setClock.current.restingKey })
            setTappedIn(!expired)
            closeRest()
          }}
        />
      )}
      {/* The get-into-position count waits its turn behind a photo screen, and
          only shows for a set that has one — mobility sets, a side switch, and the
          first core set; skipped inside the core block, which rests instead. */}
      {started && preparing && photos == null && (readyOverrideSec ?? getReadySec) > 0 && (
        <GetReady
          // One count per set it leads into. A skip or a checklist jump can change
          // the set under a count already on screen, and the count kept running:
          // the seconds left for the stretch you skipped, and no "ready?" for the
          // one you landed on.
          key={`ready:${step.stepKey}`}
          seconds={readyOverrideSec ?? getReadySec}
          // The same top of the screen the set behind it has, exactly as rest
          // does — the bar, the stretch coming and the session's controls all
          // stay put and stay tappable while you settle into position.
          header={topBar}
          // Asked only of someone who hasn't just tapped to get here.
          untilTap={holdsOnReady(step, prevStep, routine, { tappedIn, handsFreeNewExercise: fast && (intoNewExercise || atUnstartedHead) })}
          // The tap off "ready?" is made with a hand that still has to get back
          // into the pose, so for a set on a clock it starts the count, and the
          // count starts the set. A typed-in set's tap puts its card up.
          tapStartsCount={settleInTapStartsCount(step)}
          onHold={holdForReady}
          onDone={() => {
            setPreparing(false)
            setReadyOverrideSec(null)
            setTappedIn(false)
          }}
        />
      )}
      {tapMark && setLive && !!holdSec && !openHold && (
        <span key={tapMark.at} aria-hidden className="hold-tap-mark" style={{ left: tapMark.x, top: tapMark.y }} />
      )}
      {paused && <PauseOverlay onResume={resumeRoutine} />}

      {howToFor && (
        <HowToSheet exerciseKey={howToFor.key} name={howToFor.name} onClose={() => setHowToFor(null)} />
      )}
      {historyFor && (
        <ExerciseHistorySheet
          exerciseKey={historyFor.key}
          name={historyFor.name}
          // What the set on screen is asking for: the typed-in sets' next
          // target, or the time an open hold is out to beat.
          target={
            historyFor.unit === 'sec'
              ? { weightLbs: null, reps: holdTarget.targetSec }
              : coreTarget
          }
          // An open hold is logged unloaded, in seconds (see flexSteps.heldSets).
          repsOnly={historyFor.unit === 'sec'}
          unit={historyFor.unit}
          onClose={() => setHistoryFor(null)}
        />
      )}
      {photos && <PhotoStep gate={photos.gate} onCapture={logMeasurement} onDone={closePhotos} />}

      {showList && (
        // Above the rest overlay (z-50) — reachable from the rest screen's menu.
        <RoutineChecklist
          steps={allSteps}
          currentKey={step.stepKey}
          done={done}
          skipped={skipped}
          timeLeft={exerciseTimeLeft}
          {...checklistTiming}
          onClose={() => setShowList(false)}
          loadOf={coreLoadOf}
          onEditLoad={editCoreLoad}
          onToggleDone={toggleDone}
          onToggleSkipped={setExerciseSkipped}
          skippedSteps={skippedSteps}
          canSkipStep={(key) => steps.some((candidate) => candidate.stepKey !== key)}
          onToggleStepSkipped={(key, skip) => setStepSkipped(key, skip)}
          onUnskipStep={(key) => setStepSkipped(key, false, true)}
          onJump={(stepKey) => {
            const i = steps.findIndex((candidate) => candidate.stepKey === stepKey)
            if (i < 0) return
            const destination = steps[i]
            // A checklist jump changes the physical position without following
            // the routine's normal rest transition, so put its setup in between.
            const ready = settleInSec(destination, step)
            goToStep(i)
            if (rest) {
              bankRest()
              setClock.current = endRest(setClock.current, Date.now())
              setRest(null)
            }
            setReadyOverrideSec(ready > 0 ? ready : null)
            setTappedIn(true)
            setPreparing(ready > 0)
            setShowList(false)
          }}
        />
      )}

      {asking === 'finish' && (
        <ConfirmSheet
          question={finishEarlyPrompt(completed, N) ?? 'finish and log?'}
          action="finish and log"
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            setAsking(null)
            finishWith(done)
          }}
        />
      )}
      {asking === 'exit' && (
        <ConfirmSheet
          question="discard this in-progress routine?"
          action="discard routine"
          danger
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            setAsking(null)
            onClose()
          }}
        />
      )}
    </div>
  )
}
