import { Fragment, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useData } from '../../store/DataContext'
import { isPaceCapped, type Projection } from '../../lib/predictions'
import { type Point } from '../../lib/progress'
import { calorieHitsByWeek } from '../../lib/calories'
import {
  attemptReps,
  attemptWeight,
  bodyWeightPoints,
  GOAL_IDS,
  goalCapLbs,
  isReached,
  isReadyToAttempt,
  liveLocks,
  projectGoal,
  PULLUP_GOAL_SETS,
  reachedDate,
  type GoalSpec,
} from '../../lib/goals'
import { exerciseName } from '../../config/plan'
import { setsByDate, type DaySets } from '../../lib/goalSets'
import { repsForE1RM } from '../../lib/epley'
import { isPinnedBand, orderGoalUnits, type GoalUnit } from '../../lib/goalOrder'
import { isLiftLadder, LIFT_LADDERS } from '../../lib/liftLadder'
import { goalsFor, TARGET_WEIGHT_GOAL_ID } from '../../lib/profileGoals'
import { hasPillar, ownerFlavour, readsBodyFat, weighsIn } from '../../lib/profile'
import { BODY_WEIGHT_STAR, goalStarKey, starredOf, withStarToggled } from '../../lib/progressStars'
import { StarButton } from '../../components/StarButton'
import type { SixPackStatus } from '../../services/storage'
import {
  adoptModel,
  expectedAt,
  clampToRange,
  canCommit,
  commitWindow,
  currentPaceSeries,
  currentPaceAt,
  lockProjectionByDate,
  paceAgainstLock,
  projectedSeries,
  relaxToCap,
  withinHorizon,
  type LockedProjection,
  type LockedProjections,
} from '../../lib/goalLock'
import {
  CHART_PAGE,
  CHART_SURFACE_2,
  LINE_CURRENT_PACE,
  LINE_GOAL,
  LINE_GOAL_LABEL,
  LINE_PRIMARY,
  LINE_SECONDARY,
  goalChartEnd,
  niceScale,
  timeXAxis,
  withTime,
} from '../../lib/chart'
import { daysBetween, parseISODate } from '../../lib/dates'
import { useChartReadout } from '../../lib/useChartReadout'
import { AxisBreak } from '../../components/AxisBreak'
import { ChartTag } from '../../components/ChartTag'
import { BodyWeightChart } from './BodyWeightChart'
import { CommitChart } from './CommitChart'
import { GoalSheet } from './GoalSheet'
import { FlexLadderBlock, ladderTitle, type Ladder } from './FlexLadderBlock'
import { LiftLadderBlock } from './LiftLadderBlock'
import { GoalTooltip } from './GoalTooltip'
import { goalLineMarks } from './goalLineMarks'
import { targetAtEta } from '../../lib/goalLine'
import { ladderGate, postureGate, shotMeasurement, type FlexLadder } from '../../lib/photoSteps'
import { pelvicTiltSeries } from '../../lib/flex'
import { stretchRoutinesFor } from '../../lib/flexSkills'
import { useBackGuard } from '../../lib/useBackGuard'
import { PhotoStep } from '../flex/PhotoStep'
import { WeightLogSheet } from '../today/WeightLogSheet'
import { MdBolt, MdCelebration, MdEditCalendar, MdExpandMore, MdLockOutline } from 'react-icons/md'
import { useLongPress } from '../../lib/useLongPress'

function fmtDate(iso: string | null): string {
  if (!iso) return '—'
  const [y, m, d] = iso.split('-')
  return `${m}/${d}/${y.slice(2)}`
}

const axisTick = { fill: '#737373', fontSize: 10 }

/**
 * Spread on anything inside a goal row that a tap is a reach for rather than a
 * tap on the goal: its charts, which answer a touch with a readout, and the
 * commitment prompts, whose finish line is dragged. The row opens its entry
 * screen from everywhere else (see GoalRow `onOpen`).
 */
const ROW_SHIELD = { 'data-goal-shield': '' } as const
const ROW_SHIELDED = 'button, input, label, a, [data-goal-shield]'

/** Merge the actual series with the locked projection into one row per date. */
function mergeActualProjected(actual: Point[], projected: Point[], currentPace: Point[]) {
  const m = new Map<string, { date: string; actual?: number; projected?: number; currentPace?: number }>()
  for (const p of actual) m.set(p.date, { ...(m.get(p.date) ?? { date: p.date }), actual: p.value })
  for (const p of projected) m.set(p.date, { ...(m.get(p.date) ?? { date: p.date }), projected: p.value })
  for (const p of currentPace) m.set(p.date, { ...(m.get(p.date) ?? { date: p.date }), currentPace: p.value })
  return [...m.values()].sort((a, b) => (a.date < b.date ? -1 : 1))
}

/**
 * Actual vs. projected for a locked goal: the whole logged history against the
 * line the lock committed to. The history before the lock isn't something the
 * projection was measured against, but it's the run-up that earned the pace — a
 * chart starting at the lock date shows one or two points and reads as a straight
 * segment. A marker on the lock date separates the two halves.
 *
 * Both ETAs are dots on the target line rather than text above the chart: the
 * locked one where the committed curve lands, and the one the current pace implies
 * where that pace would land instead — so the gap between the two dates is a
 * distance you can see.
 */
function LockChart({
  lock,
  actual,
  currentPace,
  revisedEta,
  behind,
  sets,
  unit,
}: {
  lock: LockedProjection
  actual: { date: string; value: number }[]
  currentPace: Point[]
  /** ETA implied by the pace actually being held, when it differs from the lock's. */
  revisedEta?: string | null
  behind?: boolean
  /** The sets behind each reading, for the tooltip (see goalSets.setsByDate). */
  sets?: Record<string, DaySets[]>
  unit: string
}) {
  const readout = useChartReadout()
  const end = goalChartEnd(actual, [{ lock }])
  const rows = useMemo(
    () =>
      withTime(
        mergeActualProjected(actual, projectedSeries(lock), currentPace.filter((p) => p.date <= end)).map((row) => ({
          ...row,
          projected: row.date >= lock.lockedAt ? expectedAt(lock, row.date) : undefined,
          currentPace: currentPaceAt(lock, currentPace, row.date),
        })),
      ),
    [lock, actual, currentPace, end],
  )

  const yScale = useMemo(
    () => niceScale(rows.flatMap((r) => [r.actual, r.projected, r.currentPace, (r as { goal?: number }).goal]).filter((v): v is number => v != null)),
    [rows],
  )

  const etaMs = parseISODate(lock.etaDate).getTime()
  const revisedMs = revisedEta && revisedEta !== lock.etaDate ? parseISODate(revisedEta).getTime() : null
  // Keep the chart focused on the commitment, with room for its date label.
  const xDomain = useMemo(() => {
    const ts = rows.map((r) => r.t)
    const min = Math.min(...ts)
    const max = Math.max(...ts)
    return [min, max + (max - min) * 0.07] as [number, number]
  }, [rows])

  // The curve runs from the corner the data started in to the target line, so
  // every tag goes in a corner the curve has already left: a rising goal frees
  // the top-left and bottom-right, a falling one the opposite pair. So a rising
  // goal's target sits high with its tag under the line, its lock rule carries
  // its tag along the bottom, and the ETA dates hang below the target line.
  const rising = lock.target > lock.startValue
  const tagSide = rising ? 'below' : 'above'
  // The second date gets its own row instead of sharing one, so two ETAs a few
  // days apart don't print on top of each other.
  const revisedNudge = rising ? 12 : -12

  return (
    <div className="mt-3 rounded-xl bg-surface-2 p-1" {...readout.card} {...ROW_SHIELD}>
      <ResponsiveContainer width="100%" height={140}>
        <LineChart data={rows} margin={{ top: 6, right: 8, bottom: 0, left: 0 }} {...readout.chart}>
          <CartesianGrid stroke={CHART_SURFACE_2} vertical={false} />
          <XAxis {...timeXAxis} domain={xDomain} tick={axisTick} />
          <YAxis
            tick={axisTick}
            width={40}
            domain={yScale.domain}
            ticks={yScale.ticks}
            allowDecimals={false}
            interval={0}
          />
          <AxisBreak broken={yScale.broken} bg={CHART_SURFACE_2} />
          <Tooltip {...readout.tooltip} content={<GoalTooltip sets={sets} unit={unit} lock={lock} />} />
          {/* Where the projection was frozen: history to the left, the commitment
              it's being measured against to the right. */}
          <ReferenceLine
            x={parseISODate(lock.lockedAt).getTime()}
            stroke={LINE_GOAL}
            strokeDasharray="3 3"
            label={<ChartTag text="locked" color={LINE_GOAL_LABEL} bg={CHART_SURFACE_2} side={tagSide} />}
          />
          {/* The target the line is climbing toward, so the goal reads off the
              chart without doing the mental math from the projected curve's end.
              For a target that moves with bodyweight the lock is already aimed
              at the weight it'll be met at (see goals.liveLocks), so this is
              where the curve lands. */}
          {goalLineMarks({
            target: lock.target,
            label: `goal ${lock.target}`,
            bg: CHART_SURFACE_2,
            side: tagSide,
          })}
          {/* The commitment: where the locked curve meets the goal. */}
          <ReferenceDot
            x={etaMs}
            y={lock.target}
            r={4}
            fill={LINE_GOAL}
            stroke={CHART_PAGE}
            label={
              <ChartTag text={fmtDate(lock.etaDate)} color={LINE_GOAL_LABEL} bg={CHART_SURFACE_2} align="center" side={tagSide} />
            }
          />
          {/* Where the pace being held now would land instead — dark green when
              that's later than the commitment, bright when it beats it. */}
          {revisedMs != null && revisedEta! <= end && (
            <ReferenceDot
              x={revisedMs}
              y={currentPace.at(-1)?.value ?? lock.target}
              r={4}
              fill={behind ? LINE_SECONDARY : LINE_PRIMARY}
              stroke={CHART_PAGE}
              label={
                <ChartTag
                  text={fmtDate(revisedEta!)}
                  color={behind ? LINE_SECONDARY : LINE_PRIMARY}
                  bg={CHART_SURFACE_2}
                  align="center"
                  side={tagSide}
                  nudge={revisedNudge}
                />
              }
            />
          )}
          <Line
            type="monotone"
            dataKey="projected"
            name="projected"
            stroke={LINE_SECONDARY}
            strokeWidth={2}
            strokeDasharray="4 4"
            dot={false}
            connectNulls
          />
          <Line
            type="monotone"
            dataKey="currentPace"
            name="current pace"
            stroke={LINE_CURRENT_PACE}
            strokeWidth={2}
            strokeDasharray="4 4"
            dot={false}
            connectNulls
          />
          <Line
            type="monotone"
            dataKey="actual"
            name="actual"
            stroke={LINE_PRIMARY}
            strokeWidth={2}
            dot={{ r: 2 }}
            connectNulls
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

/**
 * A goal's raw series against its target line, shown when the goal isn't close
 * enough to lock a projection yet — so the history is still visible instead of
 * only a bare "—". No projected line, because there isn't a reliable
 * one to draw.
 */
function DataChart({
  points,
  target,
  targetLabel,
  sets,
  unit,
}: {
  points: Point[]
  target: number
  targetLabel: string
  /** The sets behind each reading, for the tooltip (see goalSets.setsByDate). */
  sets?: Record<string, DaySets[]>
  unit: string
}) {
  const readout = useChartReadout()
  const rows = useMemo(() => withTime(points), [points])
  const yScale = useMemo(() => niceScale([...points.map((p) => p.value), target]), [points, target])

  return (
    <div className="mt-3 rounded-xl bg-surface-2 p-1" {...readout.card} {...ROW_SHIELD}>
      <ResponsiveContainer width="100%" height={120}>
        <LineChart data={rows} margin={{ top: 6, right: 8, bottom: 0, left: 0 }} {...readout.chart}>
          <CartesianGrid stroke={CHART_SURFACE_2} vertical={false} />
          <XAxis {...timeXAxis} tick={axisTick} />
          <YAxis
            tick={axisTick}
            width={40}
            domain={yScale.domain}
            ticks={yScale.ticks}
            allowDecimals={false}
            interval={0}
          />
          <AxisBreak broken={yScale.broken} bg={CHART_SURFACE_2} />
          <Tooltip {...readout.tooltip} content={<GoalTooltip sets={sets} unit={unit} />} />
          {goalLineMarks({
            target,
            label: targetLabel,
            bg: CHART_SURFACE_2,
            size: 10,
          })}
          <Line
            type="monotone"
            dataKey="value"
            name="actual"
            stroke={LINE_PRIMARY}
            strokeWidth={2}
            dot={{ r: 2 }}
            connectNulls
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

/**
 * The pace a projection is drawing its ETA from. Marked "max" when that's the
 * goal's cap rather than the measured pace (see predictions.capSlope), so
 * neither a fortnight of water weight reading +3 lbs/wk nor one extra rep on a
 * top set reading +23 lbs of 1RM a week looks like the app lost the plot when it
 * projects the ceiling instead.
 */
/**
 * A weekly pace at the precision it's good for: a tenth, or a hundredth for a
 * pace too slow to show in tenths. The fit carries three decimals, which read
 * as more than a few weeks of readings can know.
 */
function roundPace(perWeek: number): number {
  const places = Math.abs(perWeek) < 0.1 ? 100 : 10
  return Math.round(perWeek * places) / places
}

function paceLabel(proj: Projection, unit: string): string {
  const sign = proj.slopePerWeek > 0 ? '+' : ''
  return `${sign}${roundPace(proj.slopePerWeek)} ${unit}/wk${isPaceCapped(proj) ? ' max' : ''}`
}

/**
 * The lit-up state a goal reaches once its projected ETA lands within
 * {@link LOCK_HORIZON_MONTHS}: the projection isn't frozen on its own anymore, so
 * the row offers the commitment instead.
 *
 * The projected date is where the handle starts, and the chart is how it gets
 * moved — drag the finish line along the target and the curve you'd be signing
 * up for redraws against the machine's own, which stays where it is. The date
 * field is the same value spelled out, for setting it exactly.
 *
 * A goal further out than that, or with no projection at all, gets the same
 * prompt when its sheet is asked for a date (see GoalSheet, goalLock.commitWindow):
 * it opens on the estimate if there is one and on the horizon if there isn't,
 * and `onClose` gives it a way to be put away again, since nothing but the ask
 * put it there.
 */
function LockInPrompt({
  goal,
  proj,
  onLock,
  onClose,
}: {
  goal: GoalSpec
  proj: Projection
  onLock: (etaDate: string) => void
  onClose?: () => void
}) {
  const { range, start } = useMemo(() => commitWindow(proj, proj.etaDate), [proj])
  const [date, setDate] = useState(start)
  const valid = date >= range.soonest && date <= range.latest

  return (
    <div className="mt-2 rounded-xl bg-accent-2/10 p-3" {...ROW_SHIELD}>
      {proj.etaDate && (
        <p className="text-sm font-medium text-accent-2">
          <MdBolt className="inline align-text-bottom mr-1" aria-hidden />
          on track · eta {fmtDate(proj.etaDate)} ({paceLabel(proj, goal.unit)})
        </p>
      )}
      <CommitChart
        goalId={goal.id}
        proj={proj}
        points={goal.points}
        date={date}
        onChange={setDate}
        lift={goal.exerciseKey}
      />
      <div className="mt-3 flex items-center gap-2">
        <label className="flex flex-1 items-center gap-2 text-sm text-neutral-400">
          hit it by
          <input
            type="date"
            value={date}
            min={range.soonest}
            max={range.latest}
            onChange={(e) => setDate(e.target.value)}
            className="min-h-[36px] flex-1 rounded-lg bg-surface-2 px-2 text-sm text-neutral-200 [color-scheme:dark]"
          />
        </label>
        <button
          onClick={() => valid && onLock(date)}
          disabled={!valid}
          className="min-h-[36px] shrink-0 rounded-lg bg-accent px-3 text-sm font-medium text-on-accent active:opacity-70 disabled:opacity-40"
        >
          <MdLockOutline className="inline align-text-bottom mr-1" aria-hidden />
          commit
        </button>
      </div>
      {onClose && (
        <div className="mt-3 flex">
          <button onClick={onClose} className="ml-auto text-sm text-neutral-400 active:opacity-70">
            cancel
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * Changing a date already committed to, or letting the commitment go.
 *
 * A committed date is a promise, so it doesn't move on its own and it doesn't
 * move quietly: this reopens the same bargain the goal was committed through
 * (see {@link LockInPrompt}), starting from the date in force, and stores nothing
 * until commit. The estimate it bargains against is the one that has actually
 * moved since — the projection if the goal still trends toward the target, else
 * the pace it has really held since the lock (see paceAgainstLock) — and the same
 * window applies, so a date can only be re-signed where it could have been signed
 * in the first place.
 *
 * That window no longer closes at {@link LOCK_HORIZON_MONTHS}. A date can be set
 * on a goal however far out its estimate is, or with none (Chase, 2026-11-25; see
 * goalLock.commitWindow), so one that has drifted that far can be moved as well
 * as dropped.
 */
function RecommitPrompt({
  goal,
  proj,
  lock,
  revisedEta,
  onLock,
  onDrop,
  onClose,
}: {
  goal: GoalSpec
  proj: Projection
  lock: LockedProjection
  /** The date the pace held since the lock implies, when the goal no longer projects one. */
  revisedEta: string | null
  onLock: (etaDate: string) => void
  onDrop: () => void
  onClose: () => void
}) {
  const estimate = proj.onTrack ? proj.etaDate : revisedEta
  const range = useMemo(
    () => (canCommit(proj) ? commitWindow(proj, estimate).range : null),
    [proj, estimate],
  )
  // The date in force is where the handle starts — held inside the window, so a
  // commitment made from further out than the window now reaches opens on a date
  // it can actually be moved from.
  const [date, setDate] = useState(() => (range ? clampToRange(lock.etaDate, range) : lock.etaDate))
  const valid = range != null && date >= range.soonest && date <= range.latest

  return (
    <div className="mt-2 rounded-xl bg-accent-2/10 p-3" {...ROW_SHIELD}>
      <div className="flex items-baseline gap-2">
        <p className="text-sm font-medium text-accent-2">
          <MdLockOutline className="inline align-text-bottom mr-1" aria-hidden />
          committed {fmtDate(lock.etaDate)}
        </p>
        {estimate && estimate !== lock.etaDate && (
          <p className="text-sm text-neutral-500 tabular-nums">on pace for {fmtDate(estimate)}</p>
        )}
      </div>

      {range ? (
        <>
          <CommitChart
            goalId={goal.id}
            proj={proj}
            points={goal.points}
            date={date}
            onChange={setDate}
            estimate={estimate}
            lift={goal.exerciseKey}
          />
          <div className="mt-3 flex items-center gap-2">
            <label className="flex flex-1 items-center gap-2 text-sm text-neutral-400">
              hit it by
              <input
                type="date"
                value={date}
                min={range.soonest}
                max={range.latest}
                onChange={(e) => setDate(e.target.value)}
                className="min-h-[36px] flex-1 rounded-lg bg-surface-2 px-2 text-sm text-neutral-200 [color-scheme:dark]"
              />
            </label>
            <button
              onClick={() => valid && onLock(date)}
              disabled={!valid}
              className="min-h-[36px] shrink-0 rounded-lg bg-accent px-3 text-sm font-medium text-on-accent active:opacity-70 disabled:opacity-40"
            >
              <MdLockOutline className="inline align-text-bottom mr-1" aria-hidden />
              commit
            </button>
          </div>
        </>
      ) : null}

      <div className="mt-3 flex items-center gap-4">
        <button onClick={onDrop} className="text-sm text-accent-deep active:opacity-70">
          drop this commitment
        </button>
        <button onClick={onClose} className="ml-auto text-sm text-neutral-400 active:opacity-70">
          cancel
        </button>
      </div>
    </div>
  )
}

/**
 * The box a goal wears: a light green ring once it's committed, so the set of
 * things being tracked against a promise reads as a group; the darker accent,
 * drawn a step heavier, on the one being asked to commit — the darker green
 * gives up some of the contrast the lighter one has against the surface.
 *
 * A goal already met gets the brightest green there is, at full strength and with
 * a glow behind it, so the finished ones are the first thing the eye lands on.
 * Nothing else in the panel wears that green, so a cleared goal can't be mistaken
 * for one still being chased.
 *
 * A goal one single away from finishing (see {@link AttemptPrompt}) wears the same
 * bright green without the glow: it's the loudest thing in the panel short of a
 * goal that's actually landed, which is what an attempt waiting to be taken should
 * be.
 *
 * Shared with the bodyweight block, which draws the box once around its whole
 * group rather than once per row — reached goals leave their block for the band
 * at the top of the panel, so a block never wears the reached ring.
 */
function goalRing(lockable: boolean, committed: boolean, reached = false, ready = false): string {
  if (reached) return 'ring-2 ring-accent-bright shadow-[0_0_16px_-4px_var(--color-accent-bright)]'
  if (ready) return 'ring-2 ring-accent-bright'
  return lockable ? 'ring-2 ring-accent' : committed ? 'ring-1 ring-accent-2/60' : ''
}

/**
 * The ask a goal makes once its readings say the lift is in you: go and take the
 * single. It replaces the pace line and the commitment chart, because neither is
 * the question anymore — the goal isn't waiting on more sets, it's waiting on one
 * rep at the weight (see goals.GoalSpec's `singles`).
 *
 * Tapping it opens the weight, prefilled with what the goal takes on the lift it's
 * trained on — the plates, not the squat the target is written in (see
 * goals.attemptWeight). It's editable because an attempt is a real event with a
 * real number: going heavier than the goal asked deserves to be logged as what it
 * was, and a miss logged honestly leaves the goal open, which is the point of
 * settling it this way.
 *
 * On a lift that can't be loaded to the target, the single becomes a set: the
 * weight is pinned at the heaviest there is and the reps are what's asked and
 * what's editable (see goals.GoalSpec `capLbs`, goals.attemptReps).
 */
function AttemptPrompt({
  goal,
  exerciseKey,
  onLog,
}: {
  goal: GoalSpec
  /** The lift the attempt is taken on — the goal's own (see GoalSpec.exerciseKey). */
  exerciseKey: string
  onLog: (weightLbs: number, reps: number) => void
}) {
  const [open, setOpen] = useState(false)
  const needed = attemptWeight(goal, exerciseKey)
  const neededReps = attemptReps(goal, exerciseKey)
  const capped = goalCapLbs(goal, exerciseKey) != null
  const [weight, setWeight] = useState(String(needed))
  const [reps, setReps] = useState(String(neededReps))
  const entered = Number(weight)
  const enteredReps = capped ? Number(reps) : 1
  const valid =
    Number.isFinite(entered) && entered > 0 && Number.isInteger(enteredReps) && enteredReps >= 1

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="mt-2 w-full rounded-xl bg-accent-bright/10 p-3 text-left active:opacity-70"
      >
        <p className="text-sm font-medium text-accent-bright">
          <MdBolt className="inline align-text-bottom mr-1" aria-hidden />
          ready to try it · {needed} × {neededReps} {exerciseName(exerciseKey)}
        </p>
      </button>
    )
  }

  return (
    <div className="mt-2 rounded-xl bg-accent-bright/10 p-3" {...ROW_SHIELD}>
      <p className="text-sm font-medium text-accent-bright">
        <MdBolt className="inline align-text-bottom mr-1" aria-hidden />
        {exerciseName(exerciseKey)} {capped ? `set at ${needed}` : 'single'}
      </p>
      <div className="mt-3 flex items-center gap-2">
        {capped ? (
          <label className="flex flex-1 items-center gap-2 text-sm text-neutral-400">
            reps
            <input
              type="number"
              inputMode="numeric"
              value={reps}
              onChange={(e) => setReps(e.target.value)}
              aria-label={`reps at ${needed} lbs for ${goal.title}`}
              className="min-h-[36px] w-24 rounded-lg bg-surface-2 px-2 text-sm tabular-nums text-neutral-200"
            />
          </label>
        ) : (
          <label className="flex flex-1 items-center gap-2 text-sm text-neutral-400">
            lbs
            <input
              type="number"
              inputMode="decimal"
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
              aria-label={`weight lifted for ${goal.title}`}
              className="min-h-[36px] w-24 rounded-lg bg-surface-2 px-2 text-sm tabular-nums text-neutral-200"
            />
          </label>
        )}
        <button
          onClick={() => valid && onLog(entered, enteredReps)}
          disabled={!valid}
          className="min-h-[36px] shrink-0 rounded-lg bg-accent-bright px-3 text-sm font-medium text-black active:opacity-70 disabled:opacity-40"
        >
          log it
        </button>
      </div>
    </div>
  )
}

/**
 * One goal. Until its ETA comes within {@link LOCK_HORIZON_MONTHS} it shows the
 * live projection; once inside that horizon the row lights up and offers a
 * lock-in ({@link LockInPrompt}). Once locked, the row shows how the real numbers
 * track against the committed line, with a chart of actual vs projected and a way
 * to change the date or let the commitment go ({@link RecommitPrompt}).
 *
 * A goal still open is also the way in to logging toward it: a tap on the row,
 * wherever it lands that isn't a control or a chart of the row's own
 * ({@link ROW_SHIELD}), asks first (see GoalSheet) and then opens the screen its
 * readings come off (see `onOpen`). The same sheet is where a goal the row
 * hasn't lit up for is given a date. The title is the same action as a real
 * button, for a keyboard or a screen reader.
 */
function GoalRow({
  goal,
  proj,
  lock,
  onOpen,
  openLabel = 'open',
  onDrop,
  onLock,
  onLogAttempt,
  showData,
  sets,
  chartedAbove = false,
  grouped = false,
  children,
}: {
  goal: GoalSpec
  proj: Projection
  lock?: LockedProjection
  /**
   * Open the screen this goal is logged on: the workout, for the one lift it's
   * read off; the camera, for the one pose; the weigh-in sheet.
   */
  onOpen?: () => void
  /** That screen, as the words on the sheet's button: `log a weigh-in`. */
  openLabel?: string
  /** Let a commitment go, putting the goal back to a live projection. */
  onDrop: () => void
  /** Commit the goal to a target date — the first one, or a changed one. */
  onLock: (etaDate: string) => void
  /**
   * Log the single that settles the goal, once it's ready to be attempted — or,
   * on a lift capped short of the target, the set at the cap (see AttemptPrompt).
   */
  onLogAttempt: (weightLbs: number, reps: number) => void
  /** Plot the goal's own series (with its target line) while it's unlocked. */
  showData?: boolean
  /**
   * The sets each of the goal's readings came off, for its chart's tooltip — the
   * session as it was performed, rather than the one number the line plots (see
   * goalSets). Absent for a goal no lift feeds.
   */
  sets?: Record<string, DaySets[]>
  /**
   * This goal's line is already drawn on a shared chart above the row (the
   * bodyweight pair, a flexibility ladder). No chart inside the row, and the
   * dates that would have been dots on it are written out here instead, where
   * the row names which goal they belong to.
   */
  chartedAbove?: boolean
  /**
   * This row sits inside a block that draws one box around the whole group, so
   * it doesn't draw its own — see {@link goalRing}.
   */
  grouped?: boolean
  children?: React.ReactNode
}) {
  // Open only while the date is being changed, and closed again by committing or
  // cancelling — a committed goal reads as a commitment the rest of the time.
  const [editing, setEditing] = useState(false)
  // The sheet a tap raises, and the date prompt it can open on a goal that
  // isn't offering one by itself.
  const [asking, setAsking] = useState(false)
  const [committing, setCommitting] = useState(false)
  const has = Number.isFinite(proj.current)
  const reached = isReached(goal)
  const doneDate = reached ? reachedDate(goal) : null
  // How the finish landed against the date the goal committed to. Only a finish
  // at or before that date gets said out loud — one that ran late is left as
  // just the date, which tells that story on its own for anyone who wants it.
  const earlyBy = lock && doneDate ? daysBetween(doneDate, lock.etaDate) : null
  const scheduleNote =
    earlyBy == null || earlyBy < 0
      ? null
      : earlyBy === 0
        ? 'right on schedule'
        : `${earlyBy} ${earlyBy === 1 ? 'day' : 'days'} early`
  // The readings are there and the single isn't: what the row asks for is the
  // attempt, not a commitment or a pace (see AttemptPrompt).
  const ready = isReadyToAttempt(goal)
  // Within reach but not yet committed: the row lights up and offers a lock-in,
  // rather than freezing the projection on its own. A goal already at its target
  // has nothing left to commit to.
  const lockable = !lock && !reached && !ready && withinHorizon(proj)
  // Any other open goal with a reading can be given a date too, when asked.
  const datable = !lock && !reached && !ready && !lockable && canCommit(proj)
  const dating = datable && committing
  // A committed goal shows the target its line lands on, which is what the pace
  // reading is measured against. For a bench or squat multiple that is the weight
  // the goal follows today carried to the committed date (see goals.liveLocks),
  // so it moves with the scale. A reached goal shows no target at all: it was
  // met against the one that stood the day it was hit (see isReached).
  const shownTarget = lock && !reached ? lock.target : goal.target
  // A target the lift can't be loaded to is also said as what it comes to on the
  // lift itself: the heaviest load there is, for the reps whose estimate reaches
  // the target (see goals.GoalSpec `capLbs`). Read off the target shown, so a
  // locked goal's ask matches the number it's measured against.
  const cap = goal.exerciseKey ? goalCapLbs({ ...goal, target: shownTarget }, goal.exerciseKey) : null
  const capAsk =
    cap != null && goal.exerciseKey
      ? `${cap} × ${repsForE1RM(shownTarget / (goal.scaleByKey?.[goal.exerciseKey] ?? 1), cap)}`
      : null
  // The date of the latest reading: the pace is measured against the line on that
  // date, not against today, so a goal sits where the last session left it rather
  // than drifting behind as rest days pass (see paceAgainstLock).
  const lastReadingDate = goal.points.length ? goal.points[goal.points.length - 1].date : null
  const pace =
    lock && has && !reached && lastReadingDate
      ? paceAgainstLock(lock, proj.current, lastReadingDate, proj.slopePerWeek, undefined, proj)
      : null
  const ring = grouped ? '' : goalRing(lockable, !!lock && !reached, reached, ready)
  // A goal already met has nothing left to enter.
  const open = reached ? undefined : onOpen
  const ask = open ? () => setAsking(true) : undefined
  const onRowClick = ask
    ? (e: MouseEvent<HTMLDivElement>) => {
        if (!(e.target as Element).closest(ROW_SHIELDED)) ask()
      }
    : undefined
  const dateAction = lock ? (editing ? undefined : 'change date') : datable && !committing ? 'commit to a date' : undefined

  return (
    <div
      className={`rounded-2xl bg-surface p-4 ${ring} ${open ? 'cursor-pointer active:bg-surface-2' : ''}`}
      onClick={onRowClick}
    >
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="font-semibold">
          {open ? (
            <button onClick={ask} className="text-left font-semibold">
              {goal.title}
            </button>
          ) : (
            goal.title
          )}
        </h4>
        {/* A goal charted above already shows how far along it is, so the row
            spends its corner on the thing the chart no longer says: the date it
            lands on — committed if it's locked, projected if it isn't. */}
        {chartedAbove ? (
          !reached && (
            <span className="shrink-0 text-sm text-neutral-400 tabular-nums">
              {lock && <MdLockOutline className="mr-1 inline align-text-bottom" aria-hidden />}
              {fmtDate(lock ? lock.etaDate : proj.etaDate)}
            </span>
          )
        ) : (
          // A reached goal drops the reading entirely: "goal reached!" below is
          // the whole story, and a milestone that slid back after being met (see
          // goals.isReached) would otherwise sit under its own target.
          !reached && (
            <span className="text-sm text-neutral-400 tabular-nums">
              {has ? `${proj.current}` : '—'} → {shownTarget} {goal.unit}
              {capAsk && ` · ${capAsk}`}
            </span>
          )
        )}
      </div>

      {reached ? (
        <p className="mt-1 text-sm text-accent-2">
          <MdCelebration className="inline align-text-bottom mr-1" aria-hidden />
          goal reached!
          {doneDate && <span className="tabular-nums"> · {fmtDate(doneDate)}</span>}
          {scheduleNote && ` · ${scheduleNote}`}
        </p>
      ) : ready && goal.exerciseKey ? (
        <AttemptPrompt goal={goal} exerciseKey={goal.exerciseKey} onLog={onLogAttempt} />
      ) : lock && editing ? (
        <RecommitPrompt
          goal={goal}
          proj={proj}
          lock={lock}
          revisedEta={pace?.revisedEta ?? null}
          onLock={(etaDate) => {
            onLock(etaDate)
            setEditing(false)
          }}
          onDrop={() => {
            onDrop()
            setEditing(false)
          }}
          onClose={() => setEditing(false)}
        />
      ) : lock ? (
        <>
          {/* The row with its own chart puts both ETAs on it; a row charted above
              carries them as text, since the shared chart can't say which of two
              goals a date belongs to. */}
          <div className="mt-1 flex items-baseline gap-2">
            {pace && (
              <p
                className={`text-sm font-medium ${
                  pace.status === 'behind' ? 'text-accent-deep' : 'text-accent-2'
                }`}
              >
                {pace.status === 'on'
                  ? 'right on the line'
                  : pace.status === 'ahead'
                    ? `${Math.abs(pace.aheadBy)} ${goal.unit} ahead of the line`
                    : `${Math.abs(pace.aheadBy)} ${goal.unit} behind the line`}
              </p>
            )}
            {chartedAbove && pace?.revisedEta && pace.revisedEta !== lock.etaDate && (
              <p className="text-sm text-neutral-500 tabular-nums">
                on pace for {fmtDate(pace.revisedEta)}
              </p>
            )}
            {/* Says what it opens, rather than leaving an icon to imply that a
                committed date can be re-derived by tapping it. */}
            <button
              onClick={() => setEditing(true)}
              aria-label={`change the date committed to for ${goal.title}`}
              className="ml-auto shrink-0 rounded-lg bg-surface-2 px-2 py-1 text-xs text-neutral-400 active:opacity-70"
            >
              <MdEditCalendar className="mr-1 inline align-text-bottom text-sm" aria-hidden />
              change date
            </button>
          </div>
          {!chartedAbove && (
            <LockChart
              lock={lock}
              actual={goal.points}
              currentPace={currentPaceSeries(lock, proj, lastReadingDate ?? undefined)}
              revisedEta={pace?.revisedEta ?? null}
              behind={pace?.status === 'behind'}
              sets={sets}
              unit={goal.unit}
            />
          )}
        </>
      ) : lockable ? (
        <LockInPrompt goal={goal} proj={proj} onLock={onLock} />
      ) : dating ? (
        <LockInPrompt
          goal={goal}
          proj={proj}
          onLock={(etaDate) => {
            onLock(etaDate)
            setCommitting(false)
          }}
          onClose={() => setCommitting(false)}
        />
      ) : proj.onTrack ? (
        <p className="mt-1 text-sm text-accent-2">
          on track · eta {fmtDate(proj.etaDate)} ({paceLabel(proj, goal.unit)})
        </p>
      ) : has && (proj.basis.thin || proj.beyondHorizon) ? (
        // A goal with no reading at all says nothing here: the dash in its
        // corner already does, and a line per goal asking for data was most of a
        // screen of nothing.
        <p className="mt-1 text-sm text-neutral-500">
          {proj.basis.thin ? 'not enough recent data to project.' : 'too far to predict yet.'}
        </p>
      ) : null}

      {/* Only when no projection chart is already drawn: a locked goal has its
          LockChart and a lockable one its CommitChart, both of which run the
          projection on as an extension of the same history this would re-plot —
          so a separate raw-history chart below them is a redundant second graph.
          A row charted above has that history on the shared chart already. The
          bare data chart is for the states with no projection to show. */}
      {showData && !chartedAbove && !reached && !lock && !lockable && !dating && goal.points.length > 0 && (
        <DataChart
          points={goal.points}
          target={targetAtEta(proj)}
          targetLabel={`goal ${targetAtEta(proj)}`}
          sets={sets}
          unit={goal.unit}
        />
      )}

      {children}

      {asking && open && (
        <GoalSheet
          title={goal.title}
          action={openLabel}
          onAction={() => {
            setAsking(false)
            open()
          }}
          dateAction={dateAction}
          onDate={() => {
            setAsking(false)
            if (lock) setEditing(true)
            else setCommitting(true)
          }}
          onCancel={() => setAsking(false)}
        />
      )}
    </div>
  )
}

/**
 * A block of goals with nothing logged against any of them, folded to its name.
 * An empty chart over three or four rungs that each say there's no data was a
 * screen and a half per pose; the block is still one tap away.
 */
function EmptyGoalGroup({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-col gap-3">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex min-h-[48px] items-center gap-2 rounded-2xl bg-surface px-4 text-left active:opacity-70"
      >
        {/* The name alone: a title's aside ("lower is deeper") is about a chart that isn't drawn here. */}
        <span className="min-w-0 truncate font-semibold">{title.replace(/ \(.*\)$/, '')}</span>
        <span className="shrink-0 text-sm text-neutral-500">
          {count} {count === 1 ? 'goal' : 'goals'} · no data yet
        </span>
        <MdExpandMore className={`ml-auto shrink-0 text-xl text-neutral-500 ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && children}
    </div>
  )
}

/**
 * A reached goal, held to fold the reached goals away or to take this one off
 * (see CLAUDE.md, "Changing something is a hold"). The innermost hold wins, so
 * this one answers before the page's own.
 */
function ReachedGoal({
  children,
  onCollapse,
  onRemove,
}: {
  children: ReactNode
  onCollapse: () => void
  onRemove: () => void
}) {
  const [open, setOpen] = useState(false)
  const hold = useLongPress(() => setOpen(true))
  const item = 'block w-full px-4 py-3 text-left text-sm active:bg-surface-2'
  return (
    <div className="relative" {...hold}>
      {children}
      {open && (
        <div data-no-hold>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="menu-pop absolute right-2 top-10 z-50 w-56 overflow-hidden rounded-xl border border-border bg-surface shadow-lg">
            <button
              className={item}
              onClick={() => {
                setOpen(false)
                onCollapse()
              }}
            >
              collapse reached goals
            </button>
            <button
              className={item}
              onClick={() => {
                setOpen(false)
                onRemove()
              }}
            >
              remove this goal
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * The family a goal belongs to, so related committed goals cluster together in
 * the panel rather than being split apart by an unrelated goal that happens to
 * land between their dates. The two squat targets share a family, each
 * flexibility ladder is its own, and the bodyweight pair (already one block) is
 * another — everything else stands alone.
 */
/** The goals that read off the shared body weight chart: the owner's two, or a profile's own target. */
function isWeightGoal(g: GoalSpec): boolean {
  return g.id === GOAL_IDS.weight180 || g.id === GOAL_IDS.weight190 || g.id === TARGET_WEIGHT_GOAL_ID
}

function goalFamily(g: GoalSpec): string {
  if (isWeightGoal(g)) return 'bodyweight'
  if (g.exerciseKey) return `lift:${g.exerciseKey}`
  return `flex:${g.id.split('_')[0]}`
}

const FLEX_LADDERS: FlexLadder[] = ['split', 'tailors', 'toeTouch', 'legLift']

/** The posture goal's id, for the reached band's hide and show. Not a GoalSpec: nothing projects it. */
const POSTURE_GOAL_ID = 'neutral_pelvis'

/** The pose a flexibility rung is measured on, or null for any other goal. */
function flexLadderOf(g: GoalSpec): FlexLadder | null {
  return FLEX_LADDERS.find((l) => goalFamily(g) === `flex:${l}`) ?? null
}

const SIX_PACK_OPTIONS: { value: SixPackStatus; label: string }[] = [
  { value: 'none', label: 'not yet' },
  { value: 'close', label: 'close' },
  { value: 'have', label: 'got it' },
]

/**
 * The six-pack goal, answered rather than projected. A body-fat estimate off a
 * tape measure can't see abs, and the mirror can — so this one is called by eye,
 * and calling it "got it" is what draws the ab lines on the strength map.
 *
 * The posture goal is called the same way, off the weekly side-on photo. The
 * tilt measured on that photo rides along as `reading` — it's only as steady as
 * the two dots were placed, so it informs the call rather than making it — and
 * `onOpen` takes a tap on the title to the camera for a new one.
 */
function SixPackRow({
  title,
  status,
  onChange,
  reading,
  onOpen,
}: {
  title: string
  status: SixPackStatus
  onChange: (s: SixPackStatus) => void
  reading?: React.ReactNode
  onOpen?: () => void
}) {
  // Called "got it" is this goal's version of reached, so it wears the same ring
  // the projected goals get when they land — it sits in the reached band with
  // them, and one of the group missing the outline would read as unfinished.
  const head = (
    <>
      <h4 className="font-semibold">{title}</h4>
      {reading}
    </>
  )
  return (
    <div className={`rounded-2xl bg-surface p-4 ${goalRing(false, false, status === 'have')}`}>
      {onOpen ? (
        <button onClick={onOpen} className="flex min-h-11 w-full items-baseline justify-between gap-3 text-left active:opacity-70">
          {head}
        </button>
      ) : (
        head
      )}
      <div role="radiogroup" aria-label={title} className="mt-3 flex gap-1 rounded-xl bg-surface-2 p-1">
        {SIX_PACK_OPTIONS.map((o) => (
          <button
            key={o.value}
            role="radio"
            aria-checked={status === o.value}
            onClick={() => onChange(o.value)}
            className={`min-h-[36px] flex-1 rounded-lg px-2 text-sm font-medium ${
              status === o.value ? 'bg-accent text-on-accent' : 'text-neutral-400'
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * `underBodyWeight` is drawn inside the body weight block, under its goal rows
 * and within its outline, wherever that block has floated to in the panel's
 * order — the place for the body composition charts, which read the same
 * weigh-ins the weight chart does and belong in the same card rather than a
 * screen further down.
 */
export function GoalsPanel({
  underBodyWeight,
  onStartLift,
  pinned,
  editing = false,
}: {
  underBodyWeight?: ReactNode
  /**
   * The page's starred cards, drawn under the reached goals and the starred
   * goal blocks, ahead of every goal still open (see lib/progressStars).
   */
  pinned?: ReactNode
  /** Draw the card's editor instead: its blocks by name, each with its star. */
  editing?: boolean
  /**
   * Start a workout of one movement, for the lift goal that was tapped (see
   * lib/soloSession). `minSets` is the sets a goal counted across sets reads.
   */
  onStartLift?: (exerciseKey: string, minSets?: number) => void
}) {
  // The pose whose photo screen a tapped stretch goal has opened, and whether a
  // tapped bodyweight goal has the weigh-in sheet up.
  const [photoLadder, setPhotoLadder] = useState<FlexLadder | 'posture' | null>(null)
  const [weighing, setWeighing] = useState(false)
  useBackGuard(photoLadder != null || weighing, () => {
    setPhotoLadder(null)
    setWeighing(false)
  })
  // Read through a ref: the ladder blocks below are memoised on the goals, not on
  // this prop, and would otherwise keep calling the handler they were built with.
  const startLift = useRef(onStartLift)
  startLift.current = onStartLift

  const {
    workouts,
    bodyWeights,
    measurements,
    flexEntries,
    settings,
    calorieEntries,
    updateSettings,
    logMaxAttempt,
    logFlex,
  } = useData()
  const heightIn = settings.heightIn ?? 0

  // Where a tapped goal goes to be logged: the screen its readings already come
  // off, narrowed to the one thing the goal is about. A lift goal opens a workout
  // of that lift, a stretch rung the camera on that pose (which takes a typed
  // angle too — see CameraMeasure), a bodyweight goal the weigh-in sheet. The
  // row asks before any of them (see GoalSheet), under the words `openLabel`
  // gives that screen. The six-pack is answered in its own row and never comes
  // through here.
  const openLabel = (g: GoalSpec): string =>
    isWeightGoal(g)
      ? 'log a weigh-in'
      : g.exerciseKey
        ? `start ${exerciseName(g.exerciseKey)} workout`
        : 'take a photo'
  const openGoal = (g: GoalSpec) => {
    if (isWeightGoal(g)) {
      setWeighing(true)
    } else if (g.exerciseKey) {
      startLift.current?.(g.exerciseKey, g.measure === 'reps' ? PULLUP_GOAL_SETS : undefined)
    } else {
      const ladder = flexLadderOf(g)
      if (ladder) setPhotoLadder(ladder)
    }
  }
  const dietOn = hasPillar(settings.profile, 'diet')
  const scale = weighsIn(settings.profile)

  const goals = useMemo(
    () => goalsFor(settings.profile, { workouts, bodyWeights, measurements, heightIn, flexEntries }),
    [workouts, bodyWeights, measurements, heightIn, flexEntries, settings.profile],
  )

  const projections = useMemo(() => new Map(goals.map((g) => [g.id, projectGoal(g)])), [goals])

  // The commitments as they were stored, which is what gets written back, and as
  // they're read: a lock on a bodyweight multiple aims at the weight it follows
  // today rather than the one forecast when it was made (see goals.liveLocks).
  const stored = useMemo(() => settings.lockedGoals ?? {}, [settings.lockedGoals])
  const locked = useMemo(() => liveLocks(stored, goals), [stored, goals])

  // Keep existing locks drawn against the goal's current curve shape — its decay
  // and how much taper the series has left to spend (see adoptModel). Locking
  // itself is a deliberate act now (see lockIn) — a goal within reach lights up
  // and waits to be committed rather than snapshotting itself. This effect only
  // bends locks the user already made: a lock frozen before strength projections
  // tapered carries no decay and would draw dead straight, so it adopts the
  // goal's decay without touching the ETA it committed to. Done as an effect
  // because it writes settings, and only when something changed so it can't loop.
  //
  // Adopting the shape can leave the date behind it, which is the one case where
  // a committed date does move: a lock frozen off an uncapped fit can be
  // committed to a pace its goal now refuses to project from, and reads ahead of
  // its own line and late for its own date at once (see relaxToCap). Relaxing
  // runs after the bend, since the span the ceiling buys depends on the taper it
  // just adopted, and only ever pushes a date later.
  useEffect(() => {
    // The editor is a second copy of the panel; the one on the page does this.
    if (editing) return
    const next: LockedProjections = { ...stored }
    let changed = false
    for (const g of goals) {
      const existing = next[g.id]
      if (!existing) continue
      const bent = adoptModel(existing, g.decayPerWeek, projections.get(g.id)?.paceFloorFraction)
      const relaxed = relaxToCap(bent, g.capPerWeek)
      if (relaxed !== existing) {
        next[g.id] = relaxed
        changed = true
      }
    }
    if (changed) updateSettings({ ...settings, lockedGoals: next })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goals, projections])

  // Let a commitment go, putting the goal back to a live projection. The only way
  // a lock leaves other than by being met: nothing re-derives or clears one on its
  // own. The button that used to re-freeze the lock from today's pace did exactly
  // that, with none of the checks a commitment goes through — a stalled goal could
  // be signed up to a date years out, or lose its commitment, in one tap.
  const dropCommitment = (goal: GoalSpec) => {
    const next: LockedProjections = { ...stored }
    delete next[goal.id]
    updateSettings({ ...settings, lockedGoals: next })
  }

  // Commit a goal to a target date — the one it projects, or one the user nudged
  // sooner or later, or one picked with no projection to nudge (see
  // goalLock.commitWindow). This is the deliberate lock the lit-up
  // row offers in place of the old automatic snapshot, and the same path a
  // committed goal changes its date through (see RecommitPrompt).
  const lockIn = (goal: GoalSpec, etaDate: string) => {
    const proj = projections.get(goal.id)
    if (!proj) return
    const fresh = lockProjectionByDate(goal.id, proj, etaDate)
    if (!fresh) return
    updateSettings({ ...settings, lockedGoals: { ...stored, [goal.id]: fresh } })
  }

  // The weigh-ins the two bodyweight goals are projected from — shown alongside
  // them, since the goals are only as good as the log behind them.
  const weightPoints = useMemo(() => bodyWeightPoints(bodyWeights), [bodyWeights])
  const latestWeight = weightPoints.length ? weightPoints[weightPoints.length - 1].value : null

  // The eating behind the curve, one number per week: how many days hit the
  // calorie goal. It lights up the Mondays on the weigh-in chart's axis.
  const calorieWeeks = useMemo(
    () => (dietOn ? calorieHitsByWeek(calorieEntries) : undefined),
    [calorieEntries, dietOn],
  )

  // The two bodyweight goals, which share one chart instead of drawing the same
  // weigh-in history over again apiece.
  const weightGoals = useMemo(
    () => goals.filter(isWeightGoal),
    [goals],
  )

  // What the shared chart draws per goal: the target line always, and the
  // committed curve once the goal is locked and still open. A lock froze the
  // target it committed to, so the line comes off the lock rather than the live
  // goal — or the chart and the row below would disagree.
  const weightGoalLines = useMemo(
    () =>
      weightGoals.map((g) => {
        const lock = isReached(g) ? undefined : locked[g.id]
        return {
          label:
            g.id === TARGET_WEIGHT_GOAL_ID ? `goal ${g.target}` : g.title.replace('bodyweight → ', 'goal '),
          target: lock ? lock.target : g.target,
          lock,
          currentPace: currentPaceSeries(lock, projections.get(g.id)!, g.points.at(-1)?.date),
        }
      }),
    [weightGoals, locked, projections],
  )

  // The sets behind every lift goal's readings, so its chart's tooltip can show
  // the session as it was performed (see goalSets). Held by the lifts a goal
  // counts rather than by goal, because the four pull-up rungs read one series
  // and the two squat targets another — one record each, not one per rung.
  const setsByLifts = useMemo(() => {
    const m = new Map<string, Record<string, DaySets[]>>()
    for (const g of goals) {
      if (!g.exerciseKey) continue
      const keys = [g.exerciseKey, ...(g.alsoCounts ?? [])]
      const id = keys.join('+')
      if (!m.has(id)) m.set(id, setsByDate(workouts, keys))
    }
    return m
  }, [goals, workouts])

  const setsFor = (g: GoalSpec): Record<string, DaySets[]> | undefined =>
    g.exerciseKey ? setsByLifts.get([g.exerciseKey, ...(g.alsoCounts ?? [])].join('+')) : undefined

  /* Lift and flexibility goals plot their own series; body-composition ones are
     already charted by the block above them, and sit inside the box that block
     draws around itself. */
  const goalRow = (g: GoalSpec, inBlock = false) => (
    <GoalRow
      key={g.id}
      goal={g}
      proj={projections.get(g.id)!}
      lock={locked[g.id]}
      onOpen={() => openGoal(g)}
      openLabel={openLabel(g)}
      onDrop={() => dropCommitment(g)}
      onLock={(etaDate) => lockIn(g, etaDate)}
      onLogAttempt={(weightLbs, reps) => {
        if (g.exerciseKey) void logMaxAttempt(g.exerciseKey, weightLbs, reps)
      }}
      showData={g.exerciseKey != null || g.milestone}
      sets={setsFor(g)}
      chartedAbove={inBlock}
      grouped={inBlock}
    />
  )

  // A block wears one box around its whole group — the chart and every row —
  // rather than a box per row with the chart they read off left outside it. It
  // takes the strongest state any of its goals is in: an attempt waiting to be
  // taken first, then the bright ask if one is within reach, otherwise the
  // committed green. A grouped row draws no box of its own, so a rung asking for
  // its single would go unmarked if the block didn't wear that state for it.
  const blockRing = (block: GoalSpec[]): string => {
    let lockable = false
    let committed = false
    let ready = false
    for (const g of block) {
      if (isReached(g)) continue
      const proj = projections.get(g.id)
      if (isReadyToAttempt(g)) ready = true
      else if (locked[g.id]) committed = true
      else if (proj && withinHorizon(proj)) lockable = true
    }
    return goalRing(lockable, committed, false, ready)
  }

  const weightRing = useMemo(
    () => blockRing(weightGoals),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [weightGoals, locked, projections],
  )

  // One chart carrying the weigh-ins, both targets and both commitments, with the
  // two goals reading off it underneath — each a row that turns itself over to
  // "goal reached!" the moment a weigh-in gets there.
  const bodyWeightBlock = (
    <div className={`flex flex-col gap-3 ${weightRing ? `rounded-2xl p-2 ${weightRing}` : ''}`}>
      {/* The header names the group the box is drawn around, so it sits inside
          that box, at the same weight as the goal titles under it. */}
      {/* Without a scale the box holds the body fat charts alone. */}
      {scale && (
        <>
          <h4 className="px-1 font-semibold">
            body weight{latestWeight != null ? ` · ${latestWeight} lbs` : ''}
          </h4>
          <BodyWeightChart
            points={weightPoints}
            calorieWeeks={calorieWeeks}
            goals={weightGoalLines}
            empty="log my weight to project these goals"
          />
        </>
      )}
      {/* Only the targets still being chased. A weigh-in target already met has
          left for the reached band, where it sits by the date it was met. */}
      {weightGoals.filter((g) => !isReached(g)).map((g) => goalRow(g, true))}
      {/* The body fat charts read off the same weigh-ins, so they sit inside the
          same box, under the weight goals, and the outline runs around both. */}
      {underBodyWeight}
    </div>
  )

  // A block none of whose goals has a single reading: nothing to chart, nothing
  // to project. It folds to its name (see EmptyGoalGroup).
  const nothingLogged = (rungs: GoalSpec[]): boolean => rungs.length > 0 && rungs.every((g) => g.points.length === 0)

  // The flexibility ladders, each collapsed into one block the way the bodyweight
  // pair is: every rung reading off a single chart of the stretch log, in place of
  // a row per rung that re-plotted that log apiece — and in place of the side
  // split / tailor's pose section that carried a second copy of it further down
  // the tab.
  //
  // All four poses, in the order they're measured in. The head-to-toe pair used to
  // draw from a section of its own further down the tab, because a block here is
  // only ever reached through a goal row and those two had no rungs to be reached
  // through. Now that they have ladders, they belong up here with the other two.
  const ladders = useMemo(
    () =>
      (['split', 'tailors', 'toeTouch', 'legLift'] as Ladder[]).map((ladder) => {
        const rungs = goals.filter((g) => goalFamily(g) === `flex:${ladder}`)
        const block = (
          <FlexLadderBlock
            key={ladder}
            ladder={ladder}
            entries={flexEntries}
            rungs={rungs}
            locked={locked}
            ring={blockRing(rungs)}
            renderRow={(g) => goalRow(g, true)}
          />
        )
        return {
          ladder,
          rungs,
          node: nothingLogged(rungs) ? (
            <EmptyGoalGroup key={ladder} title={ladderTitle(ladder)} count={rungs.length}>
              {block}
            </EmptyGoalGroup>
          ) : (
            block
          ),
        }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [goals, flexEntries, locked, projections],
  )

  // The lift ladders — the two squat targets, and the four pull-up rungs — each
  // collapsed into one block the way the bodyweight pair and the stretch ladders
  // are: every rung reading off a single chart of the lift's own history, in place
  // of a row per rung that drew that history over again apiece.
  const liftLadders = useMemo(() => {
    const byLift = new Map<string, GoalSpec[]>()
    for (const g of goals) {
      if (!isLiftLadder(g.exerciseKey)) continue
      const rungs = byLift.get(g.exerciseKey!) ?? []
      rungs.push(g)
      byLift.set(g.exerciseKey!, rungs)
    }
    return (
      [...byLift]
        // A ladder with every rung cleared holds nothing left to chase, and unlike
        // a stretch log its history is drawn again in the lifts section below the
        // panel — so the block goes rather than standing as a chart on its own.
        // The cleared rungs are up in the reached band either way.
        .filter(([, rungs]) => rungs.some((g) => !isReached(g)))
        .map(([lift, rungs]) => {
          const block = (
            <LiftLadderBlock
              key={lift}
              lift={lift}
              rungs={rungs}
              sets={setsFor(rungs[0])}
              locked={locked}
              ring={blockRing(rungs)}
              renderRow={(g) => goalRow(g, true)}
            />
          )
          return {
            lift,
            rungs,
            node: nothingLogged(rungs) ? (
              <EmptyGoalGroup key={lift} title={LIFT_LADDERS[lift].title} count={rungs.length}>
                {block}
              </EmptyGoalGroup>
            ) : (
              block
            ),
          }
        })
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goals, locked, projections])

  // The date a goal has committed to, or null if it isn't a locked, still-open
  // commitment — reached goals and unlocked ones don't count as commitments.
  const committedEta = (g: GoalSpec): string | null => {
    const lock = locked[g.id]
    return lock && !isReached(g) ? lock.etaDate : null
  }

  // Within reach and waiting on a commitment — the lit-up ask the row offers
  // (see LockInPrompt). Same test the bright ring uses.
  const isLockable = (g: GoalSpec): boolean => {
    if (locked[g.id] || isReached(g) || isReadyToAttempt(g)) return false
    const proj = projections.get(g.id)
    return proj != null && withinHorizon(proj)
  }

  // Where an uncommitted goal is currently headed, which is how far away it
  // reads as. A goal already reached, or one with no pace to project from,
  // isn't headed anywhere.
  const projectedEta = (g: GoalSpec): string | null =>
    isReached(g) ? null : (projections.get(g.id)?.etaDate ?? null)

  const soonest = (dates: (string | null)[]): string | null => {
    const set = dates.filter((d): d is string => d != null).sort()
    return set.length ? set[0] : null
  }

  // The shared-chart blocks, by the goals that read off them. A goal in one of
  // these doesn't draw its own row where the panel would otherwise put it — the
  // block carries it, and the block moves as a unit.
  const bodyWeightLabel = scale ? 'body weight' : 'body fat'
  const blockOf = (
    g: GoalSpec,
  ): { key: string; label: string; goals: GoalSpec[]; node: React.ReactNode } | null => {
    if (isWeightGoal(g)) {
      return {
        key: 'bodyweight',
        label: bodyWeightLabel,
        goals: weightGoals,
        node: <Fragment key="bodyweight">{bodyWeightBlock}</Fragment>,
      }
    }
    const lift = liftLadders.find((l) => l.rungs.some((r) => r.id === g.id))
    if (lift) return { key: `lift:${lift.lift}`, label: LIFT_LADDERS[lift.lift].title, goals: lift.rungs, node: lift.node }
    const ladder = ladders.find((l) => l.rungs.some((r) => r.id === g.id))
    return ladder
      ? {
          key: `flex:${ladder.ladder}`,
          label: ladderTitle(ladder.ladder).replace(/ \(.*\)$/, ''),
          goals: ladder.rungs,
          node: ladder.node,
        }
      : null
  }

  // What is starred, pinned under the reached band (see lib/progressStars).
  const starred = useMemo(
    () => starredOf(settings.progressStarred, ownerFlavour(settings.profile)),
    [settings.progressStarred, settings.profile],
  )

  // Each thing the panel draws as its own block, in the default (buildGoals)
  // order.
  //
  // A reached goal leaves its block and stands on its own, so every finished
  // goal can float to the top on the day it was finished. A block used to keep
  // its cleared goals — a ladder is a progression, so the argument was that a
  // rung already hit belongs under the chart that shows it being hit — but that
  // buried them: a cleared rung sat mid-panel inside a block ranked by the rungs
  // still open, which is exactly where a finished goal shouldn't be. The block
  // keeps the chart and the rungs still being chased; the cleared ones go up top.
  const units = useMemo(() => {
    // `star` and `label`: what the block is starred by and called in the
    // editor. A reached goal is already at the top and carries neither.
    const out: (GoalUnit & { node: React.ReactNode; id?: string; star?: string; label?: string })[] = []
    const drawn = new Set<string>()
    const pin = (key: string, done = false) => ({ star: key, starred: !done && starred.includes(key) })
    for (const g of goals) {
      if (g.id === GOAL_IDS.sixPack) {
        // Answered by eye rather than projected, so it has no date to sort by —
        // it sits at the bottom of the panel until it's called done, and at the
        // back of the reached band after that.
        const done = (settings.sixPackStatus ?? 'none') === 'have'
        out.push({
          ...pin(goalStarKey(g.id), done),
          label: g.title,
          done,
          doneDate: null,
          eta: null,
          projEta: null,
          lockable: false,
          ready: false,
          family: goalFamily(g),
          last: true,
          id: g.id,
          node: (
            <SixPackRow
              key={g.id}
              title={g.title}
              status={settings.sixPackStatus ?? 'none'}
              onChange={(s) => updateSettings({ ...settings, sixPackStatus: s })}
            />
          ),
        })
        continue
      }

      // The block goes in at its first goal, whether or not that one's cleared,
      // and is ranked by the goals it still carries. It stays even once they're
      // all cleared: the chart under it is the log itself, and there's nowhere
      // else in the tab that draws it.
      const block = blockOf(g)
      if (block && !drawn.has(block.key)) {
        drawn.add(block.key)
        const open = block.goals.filter((b) => !isReached(b))
        out.push({
          ...pin(goalStarKey(block.key)),
          label: block.label,
          done: false,
          doneDate: null,
          eta: soonest(open.map(committedEta)),
          projEta: soonest(open.map(projectedEta)),
          lockable: open.some(isLockable),
          ready: open.some(isReadyToAttempt),
          family: goalFamily(g),
          node: block.node,
        })
      }

      if (isReached(g)) {
        out.push({
          done: true,
          doneDate: reachedDate(g),
          eta: null,
          projEta: null,
          lockable: false,
          ready: false,
          family: goalFamily(g),
          id: g.id,
          node: goalRow(g),
        })
      } else if (!block) {
        out.push({
          ...pin(goalStarKey(g.id)),
          label: g.title,
          done: false,
          doneDate: null,
          eta: committedEta(g),
          projEta: projectedEta(g),
          lockable: isLockable(g),
          ready: isReadyToAttempt(g),
          family: goalFamily(g),
          node: goalRow(g),
        })
      }
    }
    // Someone with no weight target still has their weigh-ins and body fat to
    // see: the block draws with no goal rows, and ranks as the open, undated
    // thing it is. Someone with neither a scale nor a body fat reading has
    // nothing in it to see.
    // The posture goal, for whoever trains the pelvic tilt routine: called by
    // eye off the weekly photo, like the six-pack, with the measured tilt beside
    // it — the latest reading, and the first one it's come from.
    if (stretchRoutinesFor(settings.profile).includes('pelvic_tilt')) {
      const tilt = pelvicTiltSeries(flexEntries)
      const latest = tilt.at(-1)
      const status = settings.pelvicTiltStatus ?? 'none'
      out.push({
        ...pin(goalStarKey(POSTURE_GOAL_ID), status === 'have'),
        label: 'neutral pelvis',
        done: status === 'have',
        doneDate: null,
        eta: null,
        projEta: null,
        lockable: false,
        ready: false,
        family: 'flex:pelvicTilt',
        last: true,
        id: POSTURE_GOAL_ID,
        node: (
          <SixPackRow
            key={POSTURE_GOAL_ID}
            title="neutral pelvis"
            status={status}
            onChange={(s) => updateSettings({ ...settings, pelvicTiltStatus: s })}
            onOpen={() => setPhotoLadder('posture')}
            reading={
              latest && (
                <span className="shrink-0 text-sm tabular-nums text-neutral-400">
                  {tilt.length > 1 && `${tilt[0].value}° → `}
                  <span className="font-semibold text-neutral-50">{latest.value}°</span>
                </span>
              )
            }
          />
        ),
      })
    }
    if (!drawn.has('bodyweight') && (scale || underBodyWeight)) {
      out.push({
        ...pin(BODY_WEIGHT_STAR),
        label: bodyWeightLabel,
        done: false,
        doneDate: null,
        eta: null,
        projEta: null,
        lockable: false,
        ready: false,
        family: 'bodyweight',
        node: <Fragment key="bodyweight">{bodyWeightBlock}</Fragment>,
      })
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goals, locked, projections, settings, ladders, liftLadders, underBodyWeight, scale, flexEntries, starred])

  // Reached goals stay in view unless they've been folded away or taken off one
  // at a time, both from a hold on one of them (see ReachedGoal).
  const collapsed = !!settings.reachedGoalsCollapsed
  const removed = settings.hiddenReachedGoals ?? []
  const reachedShown = units.filter((u) => u.done && !removed.includes(u.id ?? '')).length
  const removedCount = units.filter((u) => u.done && removed.includes(u.id ?? '')).length

  // The editor: every block that can be starred, by name, in the panel's
  // default order so a row doesn't move under the finger that starred it.
  if (editing) {
    const starrable = units.filter((u) => u.star && u.label && !u.done)
    return (
      <div className="flex flex-col">
        {starrable.map((u) => (
          <div key={u.star} className="flex min-h-[48px] items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-sm">{u.label}</span>
            <StarButton
              starred={!!u.starred}
              label={u.label!}
              onToggle={() =>
                updateSettings({ ...settings, progressStarred: withStarToggled(starred, u.star!) })
              }
            />
          </div>
        ))}
      </div>
    )
  }

  const orderedUnits = orderGoalUnits(
    units.filter((u) => !u.done || (!collapsed && !removed.includes(u.id ?? ''))),
  )
  // The starred cards go under the reached and starred goals, ahead of the rest.
  const pinAt = orderedUnits.findIndex((u) => !isPinnedBand(u))
  const ordered = orderedUnits.map((u) =>
    u.done ? (
      <ReachedGoal
        key={u.id}
        onCollapse={() => updateSettings({ ...settings, reachedGoalsCollapsed: true })}
        onRemove={() => updateSettings({ ...settings, hiddenReachedGoals: [...removed, u.id ?? ''] })}
      >
        {u.node}
      </ReachedGoal>
    ) : (
      u.node
    ),
  )
  if (pinned) ordered.splice(pinAt === -1 ? ordered.length : pinAt, 0, <Fragment key="pinned">{pinned}</Fragment>)

  const quiet = 'flex min-h-[48px] items-center gap-2 rounded-2xl bg-surface px-4 text-left text-sm active:opacity-70'

  return (
    // `deck-split`: each goal is a card of its own in a desktop window's columns.
    <div className="deck-split flex flex-col gap-3">
      <h3 className="text-sm font-semibold tracking-wider text-neutral-500">goals</h3>
      {collapsed && reachedShown > 0 && (
        <button
          onClick={() => updateSettings({ ...settings, reachedGoalsCollapsed: false })}
          aria-expanded={false}
          className={`${quiet} text-accent-2`}
        >
          <MdCelebration aria-hidden />
          {reachedShown} {reachedShown === 1 ? 'goal' : 'goals'} reached
          <MdExpandMore className="ml-auto shrink-0 text-xl text-neutral-500" aria-hidden />
        </button>
      )}
      {ordered}
      {/* The way back for a goal taken off: with it gone there may be nothing
          left to hold. */}
      {removedCount > 0 && (
        <button
          onClick={() => updateSettings({ ...settings, hiddenReachedGoals: [] })}
          className={`${quiet} text-neutral-500`}
        >
          show {removedCount} removed {removedCount === 1 ? 'goal' : 'goals'}
        </button>
      )}
      {photoLadder && (
        <PhotoStep
          gate={photoLadder === 'posture' ? postureGate() : ladderGate(photoLadder)}
          onCapture={(kind, result) => void logFlex(shotMeasurement(kind, result))}
          onDone={() => setPhotoLadder(null)}
          offerNever={false}
        />
      )}
      {weighing && (
        <WeightLogSheet scale bodyFat={readsBodyFat(settings.profile)} onClose={() => setWeighing(false)} />
      )}
    </div>
  )
}
