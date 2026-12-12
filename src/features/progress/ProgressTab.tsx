import { useMemo, useState } from 'react'
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useData } from '../../store/DataContext'
import {
  exerciseSeries,
  exercisesByFrequency,
  offSlotSeries,
  sessionCount,
  type Metric,
  type Point,
} from '../../lib/progress'
import { weeklyCalorieIntakeSeries } from '../../lib/calories'
import { bodyWeightPoints, GOAL_IDS } from '../../lib/goals'
import { goalsFor } from '../../lib/profileGoals'
import { hasPillar, ownerFlavour, readsBodyFat } from '../../lib/profile'
import {
  CHART_SURFACE,
  CHART_SURFACE_2,
  LINE_PRIMARY,
  LINE_SECONDARY,
  fmtDateLabel,
  niceScale,
  timeXAxis,
  withTime,
} from '../../lib/chart'
import { useChartReadout } from '../../lib/useChartReadout'
import { AxisBreak } from '../../components/AxisBreak'
import { ExercisePicker } from './ExercisePicker'
import { GoalsPanel } from './GoalsPanel'
import { MetricChart } from './MetricChart'
import { MassSplitChart } from './MassSplitChart'
import { WholeBodyChart } from './WholeBodyChart'
import { BulkGradePanel } from './BulkGradePanel'
import { MuscleAvatar } from './MuscleAvatar'
import { CardioChart } from './CardioChart'
import { CardioPlanCard } from './CardioPlanCard'
import { TimeSpent } from './TimeSpent'
import {
  BODY_FAT_AVG_DAYS,
  bodyFatSeries,
  bodyFatSeriesEndingInAverage,
  recentBodyFatAverage,
} from '../../lib/bodyComp'
import { massTrend } from '../../lib/massSplit'
import { unbroken } from '../../lib/unbroken'
import { phasePace } from '../../lib/phasePace'
import { wholeBody } from '../../lib/wholeBody'
import { ReviewOverlay } from '../../components/ReviewOverlay'
import { EditableStack, type StackCard } from '../../components/EditableStack'
import { arrangeCards } from '../../lib/cardLayout'
import { pinStarred, starredOf, withStarToggled } from '../../lib/progressStars'
import { WeightCard } from '../today/WeightCard'
import { DailyHabits } from '../today/DailyHabits'
import { weighsIn } from '../../lib/profile'
import { stretchSessionDates } from '../../lib/stretchRotation'
import {
  buildReview,
  monthKeyOf,
  prevMonthKey,
  prevYearKey,
  reviewHasData,
  yearKeyOf,
  type Review,
  type ReviewKind,
} from '../../lib/review'

const BENCH_COMBO = '__bench__'

/** The card the starred cards are pinned inside, under its reached goals. */
const GOALS_CARD = 'goals'

const METRICS: { label: string; value: Metric }[] = [
  { label: 'est. 1rm', value: '1rm' },
  { label: 'top set', value: 'weight' },
  { label: 'volume', value: 'volume' },
  { label: 'reps', value: 'reps' },
]

function Pills<T extends string | number | null>({
  options,
  value,
  onChange,
}: {
  options: { label: string; value: T }[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div className="flex gap-1 rounded-xl bg-surface p-1">
      {options.map((o) => (
        <button
          key={String(o.value)}
          onClick={() => onChange(o.value)}
          className={`min-h-[36px] flex-1 rounded-lg px-2 text-sm font-medium ${
            o.value === value ? 'bg-accent text-on-accent' : 'text-neutral-400'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

const axisTick = { fill: '#737373', fontSize: 11 }
const tooltipStyle = { background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 12 }

/**
 * The two presses on one set of rows, split by whether each was first or second.
 *
 * Incline leads variant A and flat leads variant B, so the variant tells us the
 * performed position for each press. Dashed lines make the second-position
 * history visible without implying it belongs to the first-position trend.
 */
function mergeSeries(
  flatFirst: Point[],
  inclineFirst: Point[],
  flatSecond: Point[] = [],
  inclineSecond: Point[] = [],
) {
  const m = new Map<
    string,
    { date: string; flatFirst?: number; inclineFirst?: number; flatSecond?: number; inclineSecond?: number }
  >()
  const add = (points: Point[], key: 'flatFirst' | 'inclineFirst' | 'flatSecond' | 'inclineSecond') => {
    for (const p of points) m.set(p.date, { ...(m.get(p.date) ?? { date: p.date }), [key]: p.value })
  }
  add(flatFirst, 'flatFirst')
  add(inclineFirst, 'inclineFirst')
  add(flatSecond, 'flatSecond')
  add(inclineSecond, 'inclineSecond')
  return [...m.values()].sort((a, b) => (a.date < b.date ? -1 : 1))
}

/** Keep untagged legacy history on the first-position series, never duplicated
 * on the second-position series. Tagged sessions are split by the actual
 * variant/order relationship: incline is first in A, flat is first in B. */
function benchPositionSeries(
  rows: Parameters<typeof exerciseSeries>[0],
  exerciseKey: string,
  metric: Metric,
  variant: 'A' | 'B',
  includeLegacy: boolean,
) {
  const points = exerciseSeries(rows, exerciseKey, metric, variant)
  if (includeLegacy) return points
  const datesWithVariant = new Set(
    rows
      .filter((r) => r.exercise === exerciseKey && r.variant === variant)
      .map((r) => r.date),
  )
  return points.filter((p) => datesWithVariant.has(p.date))
}

function BenchChart({ data, unit }: { data: ReturnType<typeof mergeSeries>; unit: string }) {
  const readout = useChartReadout()
  const yScale = useMemo(
    () =>
      niceScale(
        data
          .flatMap((r) => [r.flatFirst, r.inclineFirst, r.flatSecond, r.inclineSecond])
          .filter((v): v is number => v != null),
      ),
    [data],
  )
  if (data.length === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-2xl bg-surface text-sm text-neutral-500">
        no bench data logged yet
      </div>
    )
  }
  return (
    <div className="rounded-2xl bg-surface p-2" {...readout.card}>
      <ResponsiveContainer width="100%" height={224}>
        <LineChart
          data={withTime(data)}
          margin={{ top: 8, right: 12, bottom: 0, left: -12 }}
          {...readout.chart}
        >
          <CartesianGrid stroke={CHART_SURFACE_2} vertical={false} />
          <XAxis {...timeXAxis} tick={axisTick} />
          <YAxis tick={axisTick} width={40} domain={yScale.domain} ticks={yScale.ticks} />
          <AxisBreak broken={yScale.broken} bg={CHART_SURFACE} />
          <Tooltip
            {...readout.tooltip}
            contentStyle={tooltipStyle}
            labelStyle={{ color: 'var(--color-neutral-400)' }}
            labelFormatter={(ms) => fmtDateLabel(Number(ms))}
            formatter={(v, n) => [`${v} ${unit}`, n]}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Line type="monotone" dataKey="flatFirst" name="flat · 1st" stroke={LINE_PRIMARY} strokeWidth={2} dot={{ r: 2 }} connectNulls />
          <Line type="monotone" dataKey="inclineFirst" name="incline · 1st" stroke={LINE_SECONDARY} strokeWidth={2} dot={{ r: 2 }} connectNulls />
          <Line type="monotone" dataKey="flatSecond" name="flat · 2nd" stroke={LINE_PRIMARY} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 3 }} connectNulls />
          <Line type="monotone" dataKey="inclineSecond" name="incline · 2nd" stroke={LINE_SECONDARY} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 3 }} connectNulls />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

type BodyMetric = 'bf' | 'mass' | 'body'

const BODY_METRICS: { label: string; value: BodyMetric }[] = [
  { label: 'muscle vs fat', value: 'mass' },
  { label: 'body fat %', value: 'bf' },
  { label: 'whole body', value: 'body' },
]

/** What the far right of the body fat chart reads: the latest reading, or the recent average. */
type BodyFatEnd = 'latest' | 'avg'

const BODY_FAT_ENDS: { label: string; value: BodyFatEnd }[] = [
  { label: 'latest', value: 'latest' },
  { label: `${BODY_FAT_AVG_DAYS}-day avg`, value: 'avg' },
]

export function ProgressTab({
  onStartLift,
}: {
  /** Start a workout of one movement — what a tapped lift goal asks for. */
  onStartLift?: (exerciseKey: string, minSets?: number) => void
}) {
  const { workouts, bodyWeights, measurements, settings, calorieEntries, flexEntries, cardioEntries, updateSettings } =
    useData()
  const profile = settings.profile
  // What was built around the owner — the bulk charts, the bench as the lift to
  // watch — stays his; everyone else sees the pillars they asked for.
  const owner = ownerFlavour(profile)
  const strengthOn = hasPillar(profile, 'strength')
  const dietOn = hasPillar(profile, 'diet')
  const cardioOn = hasPillar(profile, 'cardio')
  const bodyFatOn = readsBodyFat(profile)
  const [picked, setPicked] = useState(BENCH_COMBO)
  const [metric, setMetric] = useState<Metric>('1rm')
  const [bodyMetric, setBodyMetric] = useState<BodyMetric>('mass')
  const [bfEnd, setBfEnd] = useState<BodyFatEnd>('latest')
  const [recap, setRecap] = useState<Review | null>(null)

  // The recap buttons are a treat, not clutter: show "Month in review" only on
  // the 1st of the month, and "Year in review" only during the first week of January.
  const today = new Date()
  const showMonthReview = today.getDate() === 1
  const showYearReview = today.getMonth() === 0 && today.getDate() <= 7

  const reviewData = useMemo(
    () => ({
      workouts,
      flexDates: stretchSessionDates(flexEntries),
      flexEntries,
      calorieEntries,
      bodyWeights,
    }),
    [workouts, flexEntries, calorieEntries, bodyWeights],
  )

  // Open the recap for the most recently completed period; fall back to the
  // current period (to-date) when the last one has no data yet.
  const openRecap = (kind: ReviewKind) => {
    const now = new Date()
    const last = kind === 'month' ? prevMonthKey(now) : prevYearKey(now)
    const key = reviewHasData(reviewData, kind, last)
      ? last
      : kind === 'month'
        ? monthKeyOf(now)
        : yearKeyOf(now)
    setRecap(buildReview(reviewData, kind, key))
  }

  const heightIn = settings.heightIn ?? 0
  const bodyFatPoints = useMemo(() => bodyFatSeries(measurements), [measurements])
  const latestBf = bodyFatPoints.at(-1)?.value ?? null
  // The body fat chart's far right, as the toggle above it asks: the latest
  // reading as logged, or the mean of the last week of readings.
  const bfChartPoints = useMemo(
    () => (bfEnd === 'avg' ? bodyFatSeriesEndingInAverage(bodyFatPoints) : bodyFatPoints),
    [bfEnd, bodyFatPoints],
  )
  const avgBf = useMemo(() => recentBodyFatAverage(bodyFatPoints), [bodyFatPoints])
  // The weight put on since body fat was first read, split into muscle and fat
  // by trends through the weigh-ins and the readings since — see massTrend.
  // Null until there are two weeks and three of each to fit a line through.
  const massSeries = useMemo(
    () => massTrend(bodyWeightPoints(bodyWeights), bodyFatPoints),
    [bodyWeights, bodyFatPoints],
  )
  // How fast the bulk or cut is going, off the scale alone and over the whole
  // of it: needs no body fat, so everyone who weighs in gets it — see phasePace.
  // Nothing to pace when the weight is meant to hold.
  const dietDirection = profile?.dietDirection ?? 'gain'
  const pace = useMemo(
    () => (dietDirection === 'maintain' ? null : phasePace(bodyWeightPoints(bodyWeights), dietDirection)),
    [bodyWeights, dietDirection],
  )
  // The same trend read as the whole body — fat, muscle, and the rest — with
  // the muscle estimated off height and weight; see wholeBody. Null without a height.
  const body = useMemo(() => wholeBody(massSeries, heightIn), [massSeries, heightIn])

  // Weekly rather than daily, complete days only, unlogged days assumed —
  // see weeklyCalorieIntakeSeries. The calories themselves, not the surplus
  // over a goal that has moved since the first weigh-in.
  const weeklyCalories = useMemo(
    () => (dietOn ? weeklyCalorieIntakeSeries(calorieEntries) : undefined),
    [calorieEntries, dietOn],
  )

  // The 6-pack target, once its projection has been locked in (ETA within six
  // months). The locked target, not the live one — the same number the goals
  // panel measures pace against, so the chart line and the panel agree.
  const bodyFatGoalLines = useMemo(() => {
    const locked = settings.lockedGoals ?? {}
    return goalsFor(profile, { workouts, bodyWeights, measurements, heightIn })
      .filter((g) => g.id === GOAL_IDS.sixPack && locked[g.id] != null)
      .map((g) => ({ value: locked[g.id]!.target, label: '6-pack' }))
  }, [workouts, bodyWeights, measurements, heightIn, settings.lockedGoals, profile])

  // Most-trained first, so the picker leads with the lifts actually in rotation.
  // The bench combo counts the sessions of both presses, which lands it wherever
  // benching really sits — first when it leads, and it wins ties against the two
  // series it's built from.
  const exerciseOptions = useMemo(() => {
    const combo = {
      key: BENCH_COMBO,
      name: 'bench press (flat + incline)',
      sessions: sessionCount(workouts, ['flat_bench', 'incline_bench']),
    }
    const all = exercisesByFrequency(workouts)
    // That list is every lift the shipped plan knows, logged or not — the owner's
    // own library. Anyone else is offered only what they have actually logged,
    // gets the combo only once they have pressed both ways, and otherwise starts
    // on whatever they train most.
    const logged = owner ? all : all.filter((e) => e.sessions > 0)
    const bothPresses = ['flat_bench', 'incline_bench'].every((k) => logged.some((e) => e.key === k))
    if (!owner) return bothPresses ? [combo, ...logged].sort((a, b) => b.sessions - a.sessions) : logged
    return [combo, ...logged].sort((a, b) => b.sessions - a.sessions)
  }, [workouts, owner])
  // The owner's picker always lists the combo he opens on. When the pick isn't on
  // offer (a new account opens on the bench combo they don't have), fall to the
  // first option; with none, there's no chart to draw.
  const exercise = exerciseOptions.some((o) => o.key === picked) ? picked : (exerciseOptions[0]?.key ?? '')

  const series = useMemo(
    () => exerciseSeries(workouts, exercise, metric),
    [workouts, exercise, metric],
  )
  // The sessions that series leaves out because they trained the lift second (see
  // progress.offSlotSeries) — drawn beside it, so a logged workout is never
  // simply missing from the chart.
  const offSeries = useMemo(
    () => offSlotSeries(workouts, exercise, metric),
    [workouts, exercise, metric],
  )
  const benchSeries = useMemo(
    () =>
      mergeSeries(
        benchPositionSeries(workouts, 'flat_bench', metric, 'B', true),
        benchPositionSeries(workouts, 'incline_bench', metric, 'A', true),
        benchPositionSeries(workouts, 'flat_bench', metric, 'A', false),
        benchPositionSeries(workouts, 'incline_bench', metric, 'B', false),
      ),
    [workouts, metric],
  )

  // Names the line in the legend and the tooltip, which the rings beside it make
  // worth saying out loud.
  const exerciseLabel = useMemo(
    () => exerciseOptions.find((o) => o.key === exercise)?.name,
    [exerciseOptions, exercise],
  )

  const unit = metric === 'volume' ? 'vol' : metric === 'reps' ? 'reps' : 'lbs'

  // The body-composition block: the split of the weight put on, and the body
  // fat readings on their own, under one header. Drawn by the goals panel inside
  // the body weight card, under its goals and within its outline, since the
  // weight chart plots the same weigh-ins these read off — see GoalsPanel's
  // underBodyWeight. Memoized because the panel
  // folds it into a memoized block list and keys off this node's identity.
  const bodySection = useMemo(() => {
    // Nothing to read body fat with, so nothing to chart (see lib/profile): the
    // pace is all the scale can say, and it says it here.
    if (!bodyFatOn) return pace ? <BulkGradePanel trend={null} pace={pace} /> : null
    // The header's number follows the toggle while the body fat chart is the
    // one on screen, and names the window when it is the average.
    const headerFor = (chartShown: boolean) => {
      if (latestBf == null) return 'body fat'
      if (chartShown && bfEnd === 'avg' && avgBf != null) return `body fat · ${avgBf}% · ${unbroken(`${BODY_FAT_AVG_DAYS}-day avg`)}`
      return `body fat · ${latestBf}%`
    }
    const bfEndPills = <Pills options={BODY_FAT_ENDS} value={bfEnd} onChange={setBfEnd} />
    // Without the owner's bulk charts the block is the pace and the body fat
    // chart, the chart only once a reading exists.
    if (!owner) {
      if (bodyFatPoints.length === 0 && !pace) return null
      return (
        <div className="flex flex-col gap-3">
          <BulkGradePanel trend={null} pace={pace} />
          {bodyFatPoints.length > 0 && (
            <>
              <h4 className="px-1 font-semibold">{headerFor(true)}</h4>
              {bfEndPills}
              <MetricChart data={bfChartPoints} unit="%" label="body fat" calories={weeklyCalories} />
            </>
          )}
        </div>
      )
    }
    return (
      <div className="flex flex-col gap-3">
        <h4 className="px-1 font-semibold">{headerFor(bodyMetric === 'bf')}</h4>
        <Pills options={BODY_METRICS} value={bodyMetric} onChange={setBodyMetric} />
        {bodyMetric === 'mass' ? (
          <>
            <MassSplitChart
              trend={massSeries}
              empty={latestBf == null ? 'log body fat % to split the weight' : 'not enough readings yet'}
            />
            <BulkGradePanel trend={massSeries} pace={pace} />
          </>
        ) : bodyMetric === 'body' ? (
          <WholeBodyChart
            body={body}
            empty={
              latestBf == null
                ? 'log body fat % to split the weight'
                : !heightIn
                  ? 'add your height to size the rest of you'
                  : 'not enough readings yet'
            }
          />
        ) : (
          <>
            {bodyFatPoints.length > 0 && bfEndPills}
            <MetricChart
              data={bfChartPoints}
              unit="%"
              label="body fat"
              calories={weeklyCalories}
              goalLines={bodyFatGoalLines}
            />
          </>
        )}
      </div>
    )
  }, [
    bodyFatOn,
    owner,
    bodyMetric,
    latestBf,
    avgBf,
    bfEnd,
    massSeries,
    pace,
    body,
    heightIn,
    bodyFatPoints,
    bfChartPoints,
    weeklyCalories,
    bodyFatGoalLines,
  ])

  // Every card this person could have on Progress, in the order it ships in
  // (see components/EditableStack). The optional ones live on Today and come
  // here only when added.
  const others: StackCard[] = [
    ...(strengthOn
      ? [
          { id: 'muscles', label: 'strength', node: <MuscleAvatar /> },
          {
            id: 'lifts',
            label: 'lifts',
            node: (
              <>
                <h3 className="mt-2 text-sm font-semibold tracking-wider text-neutral-500">lifts</h3>
                {exercise === '' ? (
                  <div className="flex h-24 items-center justify-center rounded-2xl bg-surface text-sm text-neutral-500">
                    no lifts logged yet
                  </div>
                ) : (
                  <>
                    <ExercisePicker options={exerciseOptions} value={exercise} onChange={setPicked} />
                    <Pills options={METRICS} value={metric} onChange={setMetric} />
                    {exercise === BENCH_COMBO ? (
                      <BenchChart data={benchSeries} unit={unit} />
                    ) : (
                      <MetricChart data={series} unit={unit} label={exerciseLabel} offSlot={offSeries} />
                    )}
                  </>
                )}
              </>
            ),
          },
        ]
      : []),
    ...(cardioOn
      ? [
          { id: 'cardioChart', label: 'cardio', node: <CardioChart entries={cardioEntries} /> },
          { id: 'cardioPlan', label: 'cardio goal', node: <CardioPlanCard /> },
        ]
      : []),
    { id: 'timeSpent', label: 'time spent', node: <TimeSpent /> },
    ...(weighsIn(profile) || bodyFatOn
      ? [{ id: 'weight', label: 'body measurement', node: <WeightCard />, optional: true }]
      : []),
    ...(dietOn
      ? [
          {
            id: 'calories',
            label: 'daily calories',
            node: <DailyHabits weekStart={null} onShowCurrentWeek={() => {}} />,
            editor: <DailyHabits weekStart={null} onShowCurrentWeek={() => {}} editing />,
            optional: true,
          },
        ]
      : []),
  ]

  // Starred cards are drawn inside the goals card, under its reached goals and
  // starred goal blocks (see lib/progressStars); the stack leaves them out.
  const starred = starredOf(settings.progressStarred, owner)
  const pinnedIds = pinStarred(
    arrangeCards([{ id: GOALS_CARD }, ...others], settings.progressLayout),
    starred,
    GOALS_CARD,
  ).pinned
  const pinned =
    pinnedIds.length > 0
      ? pinnedIds.map((id) => (
          <div key={id} data-card={id} className="flex flex-col gap-4">
            {others.find((c) => c.id === id)!.node}
          </div>
        ))
      : undefined
  const cards: StackCard[] = [
    {
      id: GOALS_CARD,
      label: 'goals',
      node: <GoalsPanel underBodyWeight={bodySection} onStartLift={onStartLift} pinned={pinned} />,
      editor: <GoalsPanel underBodyWeight={bodySection} editing />,
    },
    ...others,
  ]

  return (
    <div className="is-deck flex flex-col gap-4 pb-4">
      <h2 className="text-xl font-bold">progress</h2>

      {(showMonthReview || showYearReview) && (
        <div className="flex gap-2">
          {showMonthReview && (
            <button
              onClick={() => openRecap('month')}
              className="min-h-[44px] flex-1 rounded-xl bg-surface text-sm font-semibold active:bg-surface-2"
            >
              month in review
            </button>
          )}
          {showYearReview && (
            <button
              onClick={() => openRecap('year')}
              className="min-h-[44px] flex-1 rounded-xl bg-surface text-sm font-semibold active:bg-surface-2"
            >
              year in review
            </button>
          )}
        </div>
      )}

      <EditableStack
        cards={cards}
        layout={settings.progressLayout}
        onLayout={(next) => updateSettings({ ...settings, progressLayout: next })}
        gap="gap-4"
        stars={{
          starred,
          host: GOALS_CARD,
          onToggle: (id) => updateSettings({ ...settings, progressStarred: withStarToggled(starred, id) }),
        }}
      />

      {recap && <ReviewOverlay review={recap} onClose={() => setRecap(null)} />}
    </div>
  )
}
