# Workout Tracker — working notes

A mobile-first PWA used in a gym, one-handed, with a barbell or a stretch mat in
the way. See [README.md](./README.md) for stack and deploy, [BACKEND.md](./BACKEND.md)
for the Apps Script backend.

## Advancing a session is a tap on the blank space

Both guided flows — the lift workout (`src/features/today/ActiveSession.tsx`) and
the stretch routine (`src/features/flex/StretchSession.tsx`) — obey one rule:

- **Advancing is a tap on the blank space under the set, not a button.** Your
  hands are busy and a button is a small target. Chase's ruling (2026-11-25):
  the header (the name, the set and reps line) and the cards, with the gaps
  around and between them, never advance — a tap up there is a reach for a
  field or a control, not a set finished. Both sessions put the handler
  (`useScreenTap`) on a tap zone, the element that fills whatever the cards
  leave of the screen, never on the root. A stretch hold or paced set has
  nothing to edit, so its guide is the zone, from under the header down.
- **Cards that fill the screen get a `done` button.** When the zone is left
  with less than a target's worth of height (`useTapZone`, `tapZoneCramped`), a
  card above the keyboard, the session shows `done` under the cards, doing
  what the tap does. It goes when the space comes back. A round of a circuit
  has it always (see "A round of a circuit"). `npm run shots -- session lift`
  taps the header and the card and fails the run's notes if the set moves, and
  draws the button.
- **A set that runs on a clock ends itself.** A prescribed hold or a paced set
  rolls into its own rest on target (`HoldTimer.onTargetEnd`,
  `RhythmGuide.onTargetHit`), in the lift workout as in a stretch routine (see
  "A hold is one screen in both sessions"). Cutting a hold short takes a double
  tap (`lib/holdTap`) so a stray one can't — the first only marks the screen.
- **Only a terminal, data-committing action gets a button.** `finish workout`,
  `finish & log session`, the recap's dismissal, a photo's
  `save photo`/`don't save`/`skip`. Ending and logging a session is not something a stray tap
  should do.
- **An overlay that owns the screen swallows the tap.** Rest, the
  get-into-position count, the pause curtain, sheets. Each session gates its tap
  handler on a single "nothing between you and the set" flag (`setScreenLive` /
  `setLive`), and anything that floats over a tappable screen — the kebab's
  dismiss backdrop, the header's own controls — stops its own clicks.
- **A menu closes with the screen it was opened on.** The kebab's menu answers
  Android back by closing, like a sheet, and closes when its screen is covered
  or set aside (`components/KebabMenu`). Each session draws its header on the
  set, the rest and the count, and stays mounted while minimized, so anything
  else in that header that holds open state needs the same two things.

A button pressed straight out of a weight/reps field must use
`lib/usePressAction`: the press blurs the input, the keyboard closes, the page
reflows, and the browser's `click` never hit-tests back onto the button.

## A round of a circuit

A circuit run a round at a time puts every station's card on one screen
(`roundScreen`). Chase, 2026-12-03, after the push day's arm circuit flashed,
lost its button and asked for the wrong numbers:

- **Typing never rearranges the cards.** Whether the two sides of a pair take
  one card or two is settled as the round comes up (`sidePair.pairsApart`) and
  held while it is on screen; after that only `sides differ` and
  `same both sides` change it. Nothing on a round screen is derived from
  whether two fields currently read alike.
- **The button under a round is always there**, `done` or `finish workout`,
  riding the bottom of the screen over the cards. It does not come and go with
  the keyboard the way a single set's does.
- **A card's name is never cut short.** What sits beside it drops to a line of
  its own.
- **Only the two sides of one movement share a weight** (`sharedLoad`). Two
  movements on the same machine are pinned differently: the pushdown and the
  overhead extension each keep their own number.
- **A movement that changes equipment gets a date in `LOAD_SCALE_SINCE`**
  (`config/plan.ts`), and the progression reads nothing older. The best ever
  held is read across a movement's whole history, so a number logged in pounds
  becomes the challenge on a stack numbered 1 to 15.

`npm run shots -- session lift-round` walks to the circuit on the owner's
history, types every number into every other field, takes the screen away and
gives it back, and notes a card that moved, a name cut short, or a button that
left or sat below the screen.

## A hold is one screen in both sessions

Chase, 2026-12-04, after the Copenhagen plank: a hold in the lift workout was
a small shape in a card over a `seconds held` field and a `done` button, it
waited on a tap to end, and the turn onto its other side was a rest that
waited on another. A stretch's hold had none of that. Now both are the same:

- **The shape is the screen.** Nothing to type and no button: the countdown
  shape fills everything under the header and is the tap zone (`.hold-stage`
  in the lift, the `stretch-session` stage in a routine).
- **The clock closes the hold and logs it.** A lift's hold writes the seconds
  the clock ran, all of them on target or as many as it had when two taps cut
  it short. Only the last set of the workout waits, on `finish workout`.
- **The turn onto the other side is a count, never a rest.** It runs the
  switch's own seconds (`circuitRestSec`) and starts the other side by itself
  (`sidePair.holdSideSwitch`). The first thing that waits on a tap is the rest
  after both sides. Two sides that are typed in (the sideways leg raise) keep
  their rest: there is no clock to start.
- **One side of a movement is titled by its side**, `right side`, with the
  movement on the line under it (`sidePair.sideTitle`), in the lift as in a
  stretch. A name ending in `(right)` put the one word that changes last, on
  a third line.

`npm run shots -- session lift-hold` walks one round of the plank with
nothing tapped after the count and notes a field, a button, a shape smaller
than the screen, a single tap that ended the hold, a switch that was not a
count, or a second side that waited.

## The two sessions must move together

`ActiveSession.tsx` and `StretchSession.tsx` are parallel implementations of the
same flow — each has its own `topBar`, `menuItems`, `atLast`,
`completeSetAndAdvance`, and its own rest / get-ready / pause / checklist wiring.
Nothing but leaf components is shared, so **a change to session flow that lands
in one and not the other compiles clean and ships a divergence.** That is exactly
how the tap-to-advance rule spent three weeks applying to stretches only
(`b1c58a3`, 2026-08-05).

So: any change to how a session is paced, advanced, rested, or ended goes into
**both** files, or the commit body says why it belongs to only one. When touching
either file, check the other before you finish.

## A new exercise never starts without you

Chase's ruling (2026-11-25, after the hip thrust came up on its own): the way
into a new exercise either comes off a rest, the way a lift's does, or holds on
`ready?` until a tap. A count that runs out and leaves the exercise on screen
is not asking.

- In the pelvic tilt routine every new exercise holds on `ready?`
  (`lib/settleIn.settleInWaitsForTap`), the typed-in hip thrust included. A set
  whose card waits for its own tap is not an exception: the card appearing is
  the exercise starting.
- Side switches keep their count and later sets their rest: you're already set
  up.
- Head to toe waits only at the sciatic floss, and the side split and skill
  routines nowhere; they still count into each new exercise. Whether they wait
  too is Chase's call, not yet made.
- **`ready?` is never asked after a tap that got you there** (Chase,
  2026-11-25, at the RKC plank and the lunge stretch). A rest waits for a tap,
  so the tap that ends it is the answer; so is the tap through a preview and
  the tap on a checklist row. What follows any of them is the count. `ready?`
  is left for the crossings nothing was tapped at: a set that ended on its own
  clock, and a rest hands-free rolled out (`lib/settleIn.holdsOnReady`). The
  tap that ends a set is not such a tap: it says the set is over, not that
  you're in position for the next.
- **A skip is not that tap** (Chase, 2026-12-08, after skipping rolling feet
  started the floss on its own). Skipping an exercise or a set from the
  checklist says what you are not doing, not that you are in position for what
  comes next, so the exercise it lands on asks what it would have asked. That
  holds when the skip leaves it first in the routine: only the routine's real
  opening is answered by the preview. The count is one per set (`GetReady` is
  keyed by the step), so a skip or a jump under a count already running starts
  it again for the set landed on. `npm run shots -- session skip` skips
  rolling feet mid-count and notes a floss that did not wait.
- **A set on a clock never starts on a tap** (2026-11-25). The hand that tapped
  has to get back under you, so a tap that leads into a hold, an open hold or
  a paced set starts the five-second count, and the count starts the set
  (`settleInTapStartsCount`; hands-free too). In the lift workout the same
  count stands between a tap and a hold's clock: a rest tapped away, the
  opening hold's start, a checklist row (`countingIn` in `ActiveSession`). A
  typed-in set has no clock, and its tap puts the card up.
- `settleIn.test.ts` lists the exercises that wait and holds both rules, and
  `npm run shots -- session pelvic` walks the routine from the tilts to the
  lunge stretch and notes any `ready?` after a tapped rest, or a tap with no
  count after it. `-- session lift-hold` draws the lift's count.

## A side switch counts what its exercise says

The count between the two sides of a stretch is the exercise's own
`sideSwitchSec` (five when it has none), never a flat number in the session
(2026-11-25: the routines said ten and the session served five). The estimates
read the same field (`lib/stretchSplit`, `lib/remainingTiming`). Anyone can
change it per exercise in Settings, under stretching, `seconds to switch sides`
(`settings/SideSwitchSetting`); it is kept with the routine on that device, and
restoring a routine's default puts the shipped seconds back.

**Every stretch ships with five**, and a longer one is written into a routine
only when Chase asks for it by name. He asked for ten on the rectus femoris
stretch; making the session honour the field gave ten to the floss, the lunge
stretch and the front split's three as well, which he had not asked for
(same day). `flexRoutines.test.ts` lists the stretches that ship with more
than five and fails on a new one.

## A set that is logged shows its past attempts

Any set a session writes as workout rows wears the trend button
(`MdShowChart`, opening `ExerciseHistorySheet`) beside the title, in both
sessions (2026-11-25). In the lift session that is every set, one per station
on a round screen. In the stretch session it is whatever
`flexSteps.loggedExerciseOf(step)` names: the typed-in sets (the hip thrust,
the sit-ups) and an open hold, and never a paced stretch, which logs nothing.
No routine ships an open hold since the RKC plank left the pelvic tilt routine
(Chase, 2026-12-04: "remove it"); `flexRoutines.test.ts` fails if a plank comes
back. A new kind of step that logs sets joins `loggedExerciseOf`;
`flexRoutines.test.ts` walks every shipped routine and fails if one is missed.

## A typed-in set reads the same in both sessions

Chase, 2026-12-09, at the pelvic tilt routine's hip thrust: a set with a
weight and reps is shown and carried the way a lift's is, whichever session
it is in.

- **Its checklist row shows its weight and reps**, the prefill as a prompt
  until the set is done and the record after, and a number typed there logs
  the set (`lib/checklistEdit` in the lift, `editCoreLoad` in the routine).
- **What a set was done at is what the sets after it ask for**, reps and
  weight both (`lib/carryForward` in the lift, `flexSteps.carriedReps` and
  `carriedWeight` in the routine). The office abs sit-ups still keep their
  numbers per set; whether they carry too is Chase's call.

`npm run shots -- session pelvic` types 17 reps into the first thrust and
notes a second set that asks for anything else, a checklist without the
fields, and a grab bar that left the top of the scrolled sheet.

## What a session's clock counts

A session is measured against time in several places: the mark on the progress
bar, the checklist's "so far" and each exercise's "took", the rest tally, and
the length that gets logged. They all read one clock, and Chase has ruled on
what it leaves out (2026-11-24):

- **Paused time is off the clock**, in both sessions.
- **Photo screens are off the clock** (the stretch routine's camera, handles
  and save prompt).
- **The wait on "ready?" is off the clock** (2026-11-25): the stretch routine's
  count that holds until you tap (`GetReady`'s `untilTap`). The count that runs
  after the tap is back on it.
- Everything else counts: sets, rests, the get-into-position count, a sheet
  left open, the minutes before the first set.

The time off the clock is one tally per session (`lib/offClock`), saved with
it, and a session that went away paused comes back paused. So:

- **Never measure a session as `Date.now() - startedAt`.** Read
  `sessionElapsedSec(start, now, offClock)`.
- **A new screen that stops the session** steps off the clock when it opens
  and back on when it closes, the way the pause and the photo screen do, and
  takes its seconds out of the set clock (`setClock.skipSpan`) and out of a
  rest running behind it.
- **Whether a new kind of time counts is Chase's call.** Ask; don't decide it
  in a commit message.

## Left and right wear the same animation

A per-side round is two steps and one set, and its two sides show **the same
animation**. Variety comes between rounds, never between sides. This holds for
every animation a set wears, in both sessions:

- **A component never picks its own shape.** `RhythmGuide` and `HoldTimer`
  take `variant` as a required prop. The session draws it from a selector
  built on `lib/roundVariant` (`createRhythmVariantSelector`,
  `createHoldVariantSelector`), keyed by the **round**, not the step:
  `flexRoundKey(step)` for a stretch, `sidedRoundKey(inPlay, key, setIndex)`
  for a lift. Never key a draw by `stepKey`, which differs by side.
- **A new animated component, or a new family of shapes, joins the same way**:
  a rotation in the component's module, a selector from
  `createRoundVariantSelector`, a required `variant` prop, and
  `onVariantChange` wired to the selector's `keep` so a shape hidden from the
  kebab on one side is the swap the other side shows too.
- Rest is not a side of anything: its shape rotates every rest, including the
  reposition between two sides.

`lib/roundVariant.test.ts` walks every shipped stretch routine and lift day and
fails if a left step and its right step would ask under different keys.

## Which side goes first follows the movement

A one-side-at-a-time movement leads with whichever side did not lead it the
last time it was trained, **whatever day or routine that was**. The turn
belongs to the movement, never to the day: the lateral raise is on push and on
full body, and a turn kept per day led it left, left, right, right
(Chase, 2026-11-25).

- Lifts: `lib/pushSide.nextStartSides` reads each pair off the last session
  that logged it and the session pins the answer per exercise key
  (`WorkoutSession.startSides`). Two pairs on one day each keep their own turn.
- Stretches keep one turn per routine (`lib/stretchSide`), which is the same
  rule only while no per-side stretch is in two routines. Putting one in a
  second routine means giving it its own turn first.
- `pushSide.test.ts` runs the real push, pull, full-body week; a new sided
  movement or a new day that carries one is covered by it.

## A shape is empty when its screen closes

A rest or hold shape is handed `shapeFraction(remainingMs, totalMs)`
(`lib/shapeLead`), never the time left divided by the total. The shapes smooth
the clock's 250ms ticks with a 260ms transition, so one fed the bare fraction
runs a tick behind and the screen closes on it unfinished: the curvy sand
timer left a heap in its top bulb (2026-11-25). A countdown that closes itself
does so on the milliseconds reaching zero, not on the rounded seconds its
label shows, which get there half a second early. Only a shape redrawn every
frame with no transition (the comets) takes the clock as it is.

## An animation along the bottom follows the phone's own bottom

Chase's ruling (2026-11-25): anything drawn along the bottom edge of the screen
takes its shape from the phone it is on. Where the page reaches the glass (an
installed iPhone app, an Android page drawn behind the gesture pill) it curves
at that screen's corner radius. Where a navigation bar sits under the page, as
on Chase's Pixel, the corners are square and the line runs along the top of the
bar.

`lib/screenBottom` decides which, and `useBottomEdge()` hands a component the
`radius` and `lift` to draw with; the rest screen's perimeter is the one user
so far. Never write a corner radius into a component. No browser reports the
screen's radius, so iPhones come from a table by screen size and an Android
phone drawn edge to edge gets a share of its width, which is a guess. A screen
report says what a phone decided (`bottom:` in `npm run save-errors`).

## Changing something is a hold, never an edit button

Outside Settings and the forms a sheet opens, nothing on a page wears an
`edit` button. Holding it (`lib/useLongPress`, 450 ms) is how it's changed:

- **Today and Progress are stacks of cards** (`components/EditableStack`,
  `lib/cardLayout`). A hold anywhere folds the page to its cards by name: drag
  by the grip, × takes one off, the ones not showing wait underneath to be
  added. A card with settings of its own passes an `editor`, opened under its
  name — the calendar's schedule, the calorie buttons' amounts, the order of
  the week's goals, the tiles. The card that was held opens already.
- **A new card goes in the tab's `cards` list**, gated by pillar there, and
  `optional: true` if it shouldn't show until added. A new thing a card lets
  you customise is that card's `editor`, not a button on the card.
- **A list inside a card or a sheet takes its own hold** (the cardio kinds, a
  cardio plan's checkpoints). The innermost hold wins.
- **A hold never starts on a field or a chart**: a finger resting on a chart is
  reading it. `useChartReadout` opts its card out with `data-no-hold`; anything
  else that needs a resting finger does the same.
- The hold is invisible, so while control labels are on (`lib/controlLabels`,
  `editTiles`) the stack shows a labelled edit button that retires with use.
  That is the only one.

## A tap on a goal asks first

Chase's ruling (2026-11-25): a tap on a goal on Progress never goes straight
to the workout, the camera or the weigh-in. It raises the goal's sheet
(`features/progress/GoalSheet`), which names that screen on its first button
and carries the one line that says a hold edits or rearranges, since a tap
there may have been a reach for that. A new kind of goal gets its words in
`GoalsPanel`'s `openLabel`.

The same sheet is where a goal is given a date. **Any open goal with a
reading can be committed to a date**, however far out its projection is, or
with none (`goalLock.commitWindow`, `canCommit`); a committed one can always
have its date changed. The row still lights up and offers the date by itself
only inside six months. The near edge is unchanged: a week, or the soonest the
goal's pace ceiling can reach. `npm run shots -- progress goal` taps a goal,
notes a session that started or a sheet that didn't come, and commits one.

## A goal that is hit stays hit

Chase's ruling (2026-12-04, after 180 lbs was met on its committed date and
taken back by the next weigh-in): once a goal is hit it stays hit, every kind
of goal, whatever is logged afterwards.

- **Reached means some reading met the target, never that the latest one
  does** (`goals.isReached`). Nothing that reads where you are now can reopen
  a goal. Its date is the day it was first met (`reachedDate`), and that is
  the day held against the committed one.
- **A target that moves is judged as it stood on the day of the reading**
  (`GoalSpec.targetHistory`): a single that was bodyweight when it was lifted
  stays hit after the scale goes up. A new moving target carries its history.
- A goal is hit once, so This Week lists it in the week it was first met and
  not again for climbing back over it.
- The six-pack goal is called by eye in its own row and stays as it was set.

`goals.test.ts` reaches a weight goal and a ladder rung, drops both far under
their targets, and fails if either reopens; it holds the moving target too.

## A desktop window

Past 700px wide the app is in a desktop window, and it uses it (2026-11-25).
The ruling is the one Chase made for my-brain the same day (its AGENTS.md,
"monitors"), and the arithmetic is that app's, ported: `src/lib/fitColumns.ts`,
with the rules held by `fitColumns.test.ts`. The phone is untouched: none of
this applies at 700px and under.

- **The nav is a rail up the left side**, the same `BottomNav` restyled
  (`.has-rail` in index.css), not a second component.
- **A page of cards stands in columns**, sized from the window in both
  directions: with height to spare the cards are fewer columns and drawn
  larger, up to 1.35 times; columns are added, and the cards shrunk back, only
  when they would run past the bottom. No card is narrower than 24rem, a
  phone's width. Today, Progress and Settings are such pages.
- **A new page of cards joins by its markup**, never with a column count or a
  width cap of its own: `is-deck` on the tab's root, `deck` on the box whose
  children are the cards (`EditableStack` wears it already), and `deck-split`
  on a card whose blocks can stand apart, as the goals do.
- **A screen that is one thing to read** (the coach) keeps a 44rem measure in
  the middle.
- **A session keeps the phone's column.** The shell drops `has-rail` while one
  is on screen, because rest, the count and the pause are drawn over that same
  box (`lib/shell`). Making a session bigger in a window is Chase's call.
- **A sheet is a dialog in the middle of the window.** Every sheet is written
  `fixed inset-0 flex items-end`, and the stylesheet goes by that; write a new
  one the same way and it follows. A screen that takes the whole window
  (`fixed inset-0 flex flex-col bg-bg`) keeps its contents to the same 44rem.
- **Look at it in a window**: `npm run shots -- today progress --size 3438x1300`
  draws the same shots at that size (Chase's monitor), with a mouse instead of
  a thumb.

## Other people use this now

The app has more than one user. Each has a **profile** (`src/lib/profile.ts`,
saved in Settings and synced): the pillars they track (strength, flexibility,
cardio, diet), their weekly goals and calorie target as dated histories, and
which way the calorie target points. Their plan is a starter template
(`src/config/planTemplates.ts`) whose days are marked `custom`, so
`withPlanDefaults` never merges the shipped plan into it.

**A device with no profile is the owner's**, and so is a profile with
`owner: true` — `ownerFlavour(profile)` is the test. Everything written around
one person stays behind it: `DEFAULT_PLAN` and its revisions, the 180/190 lb,
bench-200 and six-pack goals, the bulk charts, `MEASUREMENT_HISTORY`, the core
block, the issue tooling. So:

- **A new constant that is really the owner's target is a bug for everyone
  else.** Weekly goals come from `weeklyGoalsFor` / `currentWeeklyGoals`, the
  calorie target from `calorieGoalOn`, the long-run goals from
  `lib/profileGoals.goalsFor` — all of which read the profile. Don't read
  `DEFAULT_WEEKLY_GOALS`, `CALORIE_GOALS` or `buildGoals` directly in UI code.
- **A goal of 0 is a pillar that's off**, not a goal that's met. Anything that
  averages, paces or celebrates weekly goals skips it (`lib/weekPace`,
  `lib/celebration`).
- **Gate a feature by pillar with `hasPillar(profile, …)`** and an owner-only
  one with `ownerFlavour(profile)`; pure lib code reads the same through
  `lib/profileStore`.
- **A `PLAN_REVISION` bump reaches only the owner.** A change every template
  should get goes in `planTemplates.ts`, and existing accounts keep the plan
  they have.
- **Requests carry an account key** (`lib/account`, `services/api`). A device
  that hasn't joined or signed in sends nothing at all; never add a fetch that
  bypasses `api.isConfigured()`.

## A rule about what to train is a setting

Chase's ruling (2026-12-03): any rule that decides which workout is up, or
which movements a session holds, can be set by the person and by the coach. It
is never only a constant in the code.

- **A rule is a row of `RULE_SPECS`** (`src/lib/planRules.ts`): the size a
  workout opens at, the abs and the neck resting the day after they trained and
  what fills the abs' time, full body waiting for a day off, which variant of
  a day runs, which side leads, the core days and the pelvic tilt days a week.
  Settings draws one control per row (`settings/RulesSection`, under
  workouts), the coach's `update_rules` tool takes the same rows
  (`lib/ruleTools`) and its prompt lists how each stands. A new rule goes in
  the table and is read through `rulesOf`; it then has all three.
- **What is stored is only what was changed** (`Settings.planRules`, synced),
  so an untouched rule keeps its shipped default. The default is today's
  behaviour for the owner; a default that is only true of the shipped plan is
  written that way (full body is not held back on a starter plan, whose third
  day is not a full body day).
- **A rule that shapes one exercise is a field of the exercise**, set with
  `setExercise` from the plan editor and by the coach: its sets on a short day
  (`shortSets`) and what a day's B variant changes (`byVariant`). Once set
  they are the person's (`shapeSetByUser`) and hold through the plan merge and
  a revision bump. A new such field joins `planTools.SHAPE_FIELDS`.
- **A session pins the rules it started under** (the flags, `restFill`, the
  variant, the sides), so a rule changed mid-workout waits for the next one.
- A control is shown only where the person's plan gives the rule something to
  act on (`RuleSpec.applies`).
- Not settable yet, and Chase's call whether they should be: making or
  breaking up a circuit in the plan editor, giving a day other than push an A
  and a B, and which stretch routines wait on `ready?`.

`planRules.test.ts` fails on a rule with no row, a rest rule with no switch, a
row the coach's tool lacks, and a shape field `setExercise` won't take.
`npm run shots -- settings rules` draws the controls and an exercise's fields.

## The owner hears of every new account

Chase's ruling (2026-11-25): anyone can make an account and it works right
away, and he is told in the app so he can decline it.

- Each new account is a notice under `new accounts` at the top of Settings'
  `owner` page (`features/settings/SignupsSection`), with `keep` and
  `decline`. While one waits the settings tab and the `owner` page wear the
  dot, and Settings opens on that page. Nobody but the owner is asked or shown
  anything (`lib/signups.shownSignups`).
- `decline` deletes the account and what it logged, so it takes the second
  tap every removal here does (`tap again to …`).
- A notice left alone goes by itself after 30 days and the account stays. The
  backend makes at most 5 accounts in any 24 hours. Both numbers are constants
  in `SimpleBackend.gs`; BACKEND.md "New accounts" has the rest.
- A new way of making an account leaves a notice too (`noteSignup`).
- `scripts/signupsBackend.test.mjs` and `lib/signups.test.ts` hold these, and
  `npm run shots -- settings accounts` draws them.

## Testing

`npm test` is pure logic (`src/lib/*.test.ts`) — there are no component or flow
tests yet, which is why the divergence above had nothing to fail against. Logic
worth trusting belongs in `src/lib` with a test beside it rather than inline in a
1000-line session component.

## Look before you report

A change to a rhythm figure, a hold or rest shape, a chart, or anything on
Today is not done until it has been looked at. Run `npm run shots -- <family>`
(`rhythm`, `hold`, `rest`, `today`, `progress`, `session`, `settings`; more words narrow it,
e.g. `-- rhythm anvil`; `--accent rose` or `--accent "#ff6600"` wears another colour) and open `.scratch/shots/index.html` or the
`sheet-*.png` beside it before reporting the change. It draws every figure and
shape at the moments that matter (a push, the rest, the white arriving, the
closing rep) in headless Edge and Firefox at 390x844, and opens the real app on
a seeded history for the rest. Charts want the owner's own history:
`npm run shots -- --refresh-data` snapshots it once, out of git, and later runs
reuse it; without a snapshot the history is made up, and the sheet says which.

The report says which browser the change was seen in, and that the phone was
not observed. Desktop Firefox is the phone's engine, not the phone. For what
the phone itself shows, ask for a screen report (`report screen` in a session's
menu, `report screen in 5s` in Settings, beside check for updates) and read it with
`npm run save-errors`.

## When the phone says it couldn't save

Don't ask for the error text. Run `npm run save-errors` first. Every write the
phone's outbox fails to deliver is reported, with its error, the build, and the
queued write itself, to the backend's `save_errors` tab
(`services/saveErrors.ts` → `SimpleBackend.gs appendSaveError`), and the
script reads it back. `-- --json` gives the whole payloads, enough to replay a
stuck write. The script also says when the backend doesn't answer at all, the
one failure a phone can't report. It exits 3 if the deployed backend predates
the route; that means `SimpleBackend.gs` needs redeploying (see BACKEND.md). It goes as the owner
with `CHAT_SHARED_SECRET` from `.env`, and exits 4 if the backend refuses it.

Before any of that, check the backend's version against the app's: `npm run
backend:check`. The app shows "Backend is behind" on Today and in Settings when
the deployed `SimpleBackend.gs` answers a lower version than the build needs,
and the Pages workflow's last job goes red for the same reason. Every change
to `SimpleBackend.gs` must be followed by `npm run backend:stamp` (the tests
fail otherwise) and `npm run deploy:backend`; see BACKEND.md "Versioning".

Then rule out a stale build: "I don't see X" on the phone usually means the
Pages deploy didn't land (`gh run list`), or a later commit from another
session reverted it (`git log -- <file>`).

## When the coach couldn't file an issue

Run `npm run save-errors`. A filing that fails is reported there as
`report_issue` (`send_feedback` for anyone but the owner), with the error and
the report that was being filed, so neither has to be read off the phone
(`services/saveErrors.reportFilingFailure`). Then file one from here the way
the phone does, a POST to `report_issue`, before touching any token: on
2026-11-25 the GitHub token and the backend were both fine.

**Anything the owner can do, a device signed in as the owner can do.** The
issue routes take the owner's account key as well as the issue token
(`provesOwner` in `SimpleBackend.gs`, `lib/issueToken` in the app). The token
typed into Settings exists only on the phones that predate accounts; a device
that signed in by email or off a sign-in link never had it, and the coach
there answered every report with "add your issue token". The key goes first
and a typed token never stands in its way: nothing rechecks a token once it
is typed, and the owner's phone, signed in, was refused with "Bad chat
secret" because a stale one went ahead of its key (same day). Whichever proof
is refused, the other is tried (`withProof`). A new owner-only
feature is gated on `issueToken(settings)` or the account's `owner`, never on
`settings.chatToken` alone.

## When the phone shows a blank screen

Same first move: `npm run save-errors -- --json`. The phone reports what it
can't show, to the same `save_errors` tab, under these routes:

- `crash`: a render threw (`components/CrashScreen`); stack and component stack.
- `blank_screen`: the tree was mounted and nothing was drawn, seen twice a
  moment apart after a back press, a load, or coming back to the app
  (`services/screenWatch`). Carries what was under fifteen points of the screen,
  what `AppShell` believed it was showing, and the back trail.
- `back_reload`: a load reached by going back, or a reopen within thirty
  seconds of a back press, which is what a blank screen the probe missed looks
  like from here.
- `boot_failed`: a load that never mounted anything. `index.html`'s watchdog
  keeps the errors it saw and the next load that starts sends them.
- `js_error`, `asset_error`: an uncaught error, or a script or stylesheet that
  didn't arrive.

The back trail (`lib/backTrail`) is the last forty events around the back
button: each pop and whether it was the app's own, each guard entry pushed or
dropped, each load with its navigation type, each hide and show, every one
stamped with `history.length` and the entry's guard id. Anything new that
touches `history` should `note()` what it did.

**The back guard is never pushed before the page is touched**
(`lib/backGuardMove`, 2026-12-04). A browser's back skips history entries the
user never interacted with, and the entry a guard sits on has to be one back
will land on. Pushed at load, as it was, the guard sat on an untouched entry:
on a fresh launch the gesture found nothing to go back to and Firefox left the
installed app on a grey page. It only ever worked after a reload, when an
older, touched entry happened to be underneath, which is why every earlier fix
looked right when it was tried: every `back` in the phone's trails follows a
`reload` load, none a `navigate`. So when back is reported broken, read the
trail for which kind of load came before the press, and never push a history
entry from code that runs without a touch. Not seen on the phone: a `back`
after a `navigate` load in a later trail is the proof it holds.

## When the keyboard and the composer fall out of step

The coach's composer rides the keyboard by one of three routes
(`src/lib/viewport.ts`): Chromium draws the keyboard over the page and the app
runs its own slide (`overlayKeyboard`, `--kb-cover`); a browser that resizes the
page gets a lift borrowed ahead of the resize (`expectKeyboard`, `--kb-lift`);
iOS gets the visual viewport mirrored (`--vvh`). Which one a phone takes, and
when its browser said what, cannot be seen from a desktop. The first keyboard
raised from the composer on each load is reported to `save_errors` as
`keyboard_trace`: the user agent, whether the keyboard was overlaid, and every
layout, visual-viewport and geometry change in the next second and a half with
its milliseconds since the tap. Read that (`npm run save-errors -- --json`)
before changing the timing or the route.

## The app updates itself only when nobody would notice

A new build is reloaded onto without asking only at a quiet moment
(`isQuietMoment` in `src/lib/version.ts`): off screen, just reopened and not yet
touched, or left alone for five minutes. Never during a workout, a stretch or a
recap, over an open sheet or a draft, or while the coach is answering; those
call `holdUpdates()`, and a new screen whose state a reload would lose must too.
Until the quiet moment comes, Settings wears its dot and the button reads
`update ready · restart`. The same pattern runs in my-brain and my-mail and is
written down in `~/.claude/patterns/app-update.md`; change the rule there too.

**A reload onto an update lands on the newest build, never the one that was
found** (Chase, 2026-11-25: several updates came one restart at a time). The
page is served by whichever worker owns it, and checks stop once a build is
ready, so both the quiet reload and the button ask once more and let anything
newer take over first (`settleOnNewest`). Do not call `location.reload()` for
an update without it.

**A page a build behind already holds every chunk it can ask for.** The new
worker takes over the moment it installs and throws out the old build's
files, Pages has replaced them, and every chunk's name changes with every
build. So a page held on the old build (a draft, a workout) cannot fetch a
chunk it has not loaded yet: on 2026-12-03 a message typed to the coach while
a build went out came back "error loading dynamically imported module". Every
package loaded with `import()` is listed in `lib/lazyChunks` and reached
through `loadChunk`; all of them are loaded into the page soon after it starts
and again when a new worker begins installing. `lazyChunks.test.ts` fails on
an `import()` of a package anywhere else. Splitting one of the app's own
screens into a chunk needs the same.

## Pace needs only the scale

Chase, 2026-12-03: how fast a bulk or cut is going is told to anyone with
weigh-ins, body fat readings or not, and is measured over the whole bulk or
cut (`lib/phasePace`, drawn by `BulkGradePanel`).

- **It starts where the weight last turned**, the low a bulk climbed from or
  the high a cut came down from, read off weekly averages. Nobody is asked for
  a date. The profile's diet direction says which way; `maintain` has no pace.
- **Muscle's share of the gain still starts at the first body fat reading**,
  so the two tracks cover different stretches and each says its own
  (`bulk · 19 weeks, since jul 20`, `muscle vs fat · 9 weeks`).
- With body fat off, or no reading yet, the pace track stands alone under the
  body weight chart. The owner's sits where it always has, under muscle vs fat.
- The bands are percent of bodyweight a week: a bulk's 0.2, 0.45, 0.8; a
  cut's 0.5, 1, 1.5. The sources are in `phasePace.ts`.
- `SHOTS_SNAPSHOT=<file> npm run shots -- progress` draws Progress on another
  history, which is how the cut and the no-body-fat panel were looked at.

## Every sheet has a handle, and answers back

Chase, 2026-12-04, after back left a sheet standing: a bottom sheet's panel
opens with `<SheetHandle onClose={…} />` (`components/SheetHandle`). The bar
is dragged down to close the sheet (`lib/sheetSwipe`: a long pull or a short
flick, anything less springs back), and the same component claims Android
back, so a sheet cannot be written that back falls through. A sheet with a
step of its own to take back first passes `onBack` (past chats). In a desktop
window a sheet is a dialog and the bar is not drawn. `sheets.test.ts` fails on
a sheet without one.

The bar stays at the top of a sheet that scrolls (Chase, 2026-12-09, at the
workout checklist): it is sticky in the panel's own colour, so it has to be a
direct child of the element that scrolls.

## Check for updates

Asking for updates when there is one starts the update. Every way a tap on
`check for updates` can meet a newer build (already waiting, found by the
check, arriving while the check is out, or landing while the "latest" toast is
still up) ends in the reload onto it. `update ready · restart` is only for a
build that arrived on its own while the app was in use. "Latest" and "update
ready" are never on screen together. The whole pattern is
`~/.claude/patterns/app-update.md`.

## UI copy

No explanatory subtext, hint captions, or "how to use this" sentences under
controls. A clear label is enough. In particular: do not caption a tappable
screen with "tap anywhere to advance" — the flow teaches it in one set.

The stretch session is called `stretch` everywhere it is named on screen. It
lost its core block on 2026-09-22, when the sit-ups became a session of their
own, and "stretch + core" stayed on the time spent chart, the finish screen
and the toast until 2026-11-25. `src/stretchName.test.ts` fails on the old
name anywhere but the note stamped on core rows in the sheet. When a session
gains or loses a part, search for its name before finishing.

## A line of facts wraps between facts, and only when it must

Chase, 2026-11-25, at "set" on one line and "2 of 2" on the next: text does
not wrap while there is room on the screen for it.

- **A session's set line sits under the header, never beside its controls.**
  Both sessions draw it as the header's next sibling, the whole width of the
  screen. Inside the header it has only the column left of the buttons, and
  wraps with the rest of the row empty.
- **Each fact on a " · " line is kept whole** with `lib/unbroken` ("set 2 of
  2", "rest 1.5 min", "left leg"), so a line that does have to wrap breaks at
  a dot.

## Signing in never writes first

A device signing in to an account that already exists reads the account before
it writes to it: `signInToAccount` for someone else's device, `signInAsOwner`
for one of the owner's. Neither calls `updateSettings`, which stamps the
device's copy as newest and pushes it whole. That push is how a browser that had
only been opened replaced the account's commitments with none on 2026-11-25.
`updateSettings` at sign-in is only for making an account (`claimOwner`,
`register`), where there is nothing up there to lose.

## What my-brain reads

my-brain's body slice is this app's weekly streak and committed goals.
`store/useBrainShare.ts` posts a summary to the backend's `share` route, which
my-brain reads on any device with the account's key, and leaves the same summary
under the `wt.share.body` storage key for a my-brain on the same device (both
apps are served from `chase-grey.github.io`). my-brain's side is
`src/domain/bodyTracker.ts` in that repo. The summary carries results, never
rules: change how a week or a goal is judged here and my-brain follows. It names
every reached goal and every committed one, and my-brain links back to the
Progress tab with `?tab=progress` (`lib/resumeTab.ts`). Renaming
the key or the route, or reshaping `BrainShare` in `lib/brainShare.ts` breaks that slice, so
change both repos together.

## The coach's switches stay as they were left

Chase, 2026-11-25. Edit plan and report issues are kept on the device
(`lib/coachSwitches.ts`): each stays as it was set until it is tapped again,
through a reload onto an update, a closed app and a filed report. Both start
off on a device that has never set them. Nothing but its own tap changes a
switch, and a new switch on the coach is kept the same way.
`coachSwitches.test.ts` holds this.

## The coach keeps its own context

Chase, 2026-12-04: "get rid of keep context & manage context automatically".
There is no switch for what the coach is given of the conversation
(`lib/coachThread.ts`):

- **A message always goes with the thread it was typed under.** A follow-up
  that arrived without the answer it followed was issue #56.
- **A thread left alone for an hour is over**, and the next message starts a
  new one. The thread comes back with the tab, and after a reload or a closed
  app, as long as it has not lapsed; a proposal in a thread brought back after
  a reload is a note of what it was, not something to approve.
- **Of a long thread only the newest 24,000 characters are sent**, whole turns
  at a time; the screen keeps all of it. The app's own notes and answers that
  were errors are never sent.
- **The coach can read anything that is logged** (Chase, same day: "the
  coach should have the tools to go get any data on the app"). Its prompt
  carries the last 90 days of lifting, weigh-ins and body fat (`measurements`
  is a required field of `buildSystemPrompt`; it was logged for months and
  never passed, issue #57). Everything else, and anything older, is a row of
  `COACH_DATA` (`lib/coachData.ts`) read with the `get_data` tool over any
  dates: calories and macros, the stretch log and its angles, cardio, session
  lengths, each week against its goals, committed goals. The tool is always
  offered, only reads, and leaves a `read your …` note in the thread. A new
  log the app stores joins `COACH_DATA`; `coachData.test.ts` reads
  `services/storage.ts` and fails on one that has not.
- **The thread follows its own end until you scroll up**, and takes up again
  when you come back down (`lib/stickToEnd`). Nothing but a message you send
  moves a thread you are reading: not the answer arriving, the keyboard, or a
  letter typed.
- **Replies are Markdown, tables included** (`lib/markdown`), and a table
  wider than its bubble scrolls sideways inside it.

## An answer belongs to the app, not to the coach tab

Chase, 2026-12-04: "it didn't run if it's in the background like closing the
app or going to the workout home screen".

- **The thread and the answer on its way live outside the screen** (`view` in
  `ChatTab.tsx`), and whichever coach tab is mounted reads them. A question
  asked and then left for another tab goes on being answered, and the answer
  is in the thread on coming back. Nothing about an answer in flight is
  component state.
- **Put the phone away and the backend finishes the answer** (same day: "kick
  off a prompt then close my phone or go do other things and come back to an
  answer"). A browser cannot keep a request alive in a page the phone has
  frozen or thrown out, so each question is parked with the backend as it is
  asked, with every log `get_data` could want (`lib/coachRelay`,
  `coachDataPack`). Parking spends nothing. When the page goes hidden with the
  answer still coming, the app says go, hands over the key for that one run and
  drops its own request; the backend asks the model, answers the lookups
  itself and keeps the answer, which the app collects when it is next on
  screen (`handOff` and `collect` in `ChatTab.tsx`; BACKEND.md "The coach,
  while the phone is away"). The key is never stored there, and the routes are
  the owner's alone: opening this to other people means their keys pass
  through Chase's backend, which is his call.
- **The backend answers a lookup in the app's own words.** `coachDataAnswer`
  in `SimpleBackend.gs` and `coachDataFromLines` in `lib/coachData` are one
  answer in two places, held together by `scripts/coachRelayBackend.test.mjs`.
  Change one and the test fails until the other follows.
- **A question is marked as owed an answer until one is on screen**
  (`lib/coachAsking`). When the backend has no answer to give (it was never
  reached, the run failed, or the model wanted to propose or file something,
  which needs the app), the answer is asked for again from the phone: when
  the app is back on screen, or the next time the coach is opened if the page
  itself was lost. A thread still owed its answer does not lapse, for a day.
- **Asking again never does anything twice** (`coachThread.resumePoint`). It
  happens only when all that came of the first try was reading: lookups and
  the start of an answer. A thread that had filed or proposed something says
  the answer was cut off.
- **A page on its way out writes no error and wipes no mark.** Firefox drops a
  page's requests before it says the page is hidden, which is why the failure
  waits a moment before it is believed.
- **The owner is described to the coach too.** Height is a setting, not part
  of a profile, and the owner's prompt skipped the block that said it;
  `heightIn` is now a required field of `buildSystemPrompt`.
- `npm run shots -- coach answer` asks a coach that takes three seconds,
  leaves for Today, reloads mid-answer, and then puts the app away with a
  stand-in backend listening, once with the page kept and once with it thrown
  out. It notes an answer that is not there, a question asked the wrong number
  of times, a key parked with a question, and a prompt with no height in it.

## The coach's past chats

Chase, 2026-11-25, after a report the coach failed to file was gone with its
thread: every thread is kept on the device as one past chat, saved as it
grows (`lib/coachChats`, `setTurns` in `ChatTab`), and read back from the
history button at the end of the coach's switches (`features/chat/PastChats`).
A chat is one thread, from its first message until it lapsed (see above).

- A past chat is for reading: nothing in it can be approved or sent again.
- They stay on the device that had them, never synced.
- They leave on their own: the newest 50 are kept, the oldest go first past
  400,000 characters, and any one can be removed with the second tap every
  removal here takes. `coachChats.test.ts` holds this at 1,200 chats.
- `npm run shots -- coach` draws the button, the list and a chat read back.

## The quarterly is a list, not a screen

Chase, 2026-12-10, after "fix it and add it to the quarterly" was filed as a check to add to the app and the note was dropped. `quarterly.test.ts`, `chatPrompt.test.ts`, `scripts/quarterly.test.mjs` and `scripts/quarterlyApp.test.mjs` hold these; my-brain carries the same rules and the same files.

- The quarterly is his list of what went well and what did not in how the AI that builds his apps works with him: `~/.claude/quarterly-review.md` on the work pc, outside every app. The owner's coach is told so (`quarterlyRule` in `src/lib/quarterly.ts`); nobody else's hears of it.
- A report carries a note for it as `quarterly` on `report_issue`: a miss or something that went well, in his own words, refused unless they are found in what he said in that chat. It rides in the issue as a block of its own (`For the quarterly (miss):` and his words quoted under it), with the fix or alone.
- The fixer writes that block into the list (`scripts/quarterly.mjs`): the script, never the model, whose fence is what it was. The entry quotes him, links the issue, names a pattern only from the list's own table, and takes the pull request under it when the fix merges. An issue that is only a note is written down and closed. The fixer's model is told the block is nothing to build and nothing to ask about.
