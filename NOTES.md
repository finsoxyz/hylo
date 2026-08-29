# Working notes

Decisions taken while building, and the reasoning behind them, so a later pass does not
relitigate them. BUILD.md section 15.

## Step 1: tokens, base styles, task surface

**The two type families are self hosted.** Newsreader and Martian Mono sit in `fonts/` as
latin subset variable woff2 files, wired up with `@font-face` in `css/base.css`. A Google
Fonts stylesheet link was rejected: the site has to render from a `file://` URL and offline,
and a remote stylesheet fails in both cases. `fonts/` is not in the directory tree in BUILD.md
section 4, which lists no home for static assets. It ships; it is not tooling.

**The type scale is read mobile first.** DESIGN.md section 2 gives each role as a `1280 / 402`
pair. The 402 value sits on `:root` and the 1280 value overrides inside the single 900px
breakpoint, so a narrow viewport never has to undo a wide default. Two roles get larger rather
than smaller at 402, the live dial value and nothing else, and the table is followed literally
there rather than smoothed.

**Dark mode is declared twice on purpose.** Once under `prefers-color-scheme: dark` guarded by
`:root:not([data-theme='light'])`, once under `:root[data-theme='dark']`. The default device
setting stamps no attribute, so the media query is the only signal; an explicit choice has to
beat the device in both directions. The duplication is the cost of that.

**The primary button hover is a filter, not a second hex.** DESIGN.md section 4 asks for 6%
darker in light and 8% lighter in dark. Held as `--accent-solid-hover-shift`, so the hover
state cannot drift away from the fill it is derived from. This is a derivation, not a value
from the hand-off.

**Two values were derived rather than given.** Card padding at 1280 is written in the hand-off
as `34 / 40 / 38`, read here as top, sides, bottom. Button horizontal padding is not specified
at all and takes `--space-24` from the scale, being the nearest neighbour to the vertical
rhythm of the action row.

**The estimate control is a reserved region.** `.control-slot` holds the height the range chips
and value dial need so that step 2 does not re-proportion the surface when it lands. It carries
a dashed hairline to read as unbuilt rather than as a component.

**The reference pair stays inside the task surface.** DESIGN.md section 7 moves it to a right
column above 900px; BUILD.md section 10 says references never sit in a right hand rail. Both
hold, because the column is inside the surface and inside the primary column of the screen,
not a page level rail beside it.

**The smoke readiness gate moved.** It skipped while `index.html` loaded no script or
stylesheet, which step 1 makes false while the flow the tests walk, the begin button, the
estimate control, `store.js` and the diagnostic panel, does not arrive until step 6. Both
`tests/smoke.spec.js` and `tools/check.mjs` now gate on `js/render/session.js` existing. The
selector contract in `SEL` was not touched. Agreed with the repository owner before the edit.

**`index.html` was UTF-16LE and is now UTF-8.** It was a one line deploy placeholder. The
UTF-16 tolerance in `tools/patterns.mjs` stays, since it costs nothing and guards the next
stray file.

**The unit suffix has a floor.** DESIGN.md section 2 asks for a suffix one third of its
value's size, and in the same breath says nothing renders below 9px. On the reference value at
17px, a third is 5.7px, so the suffix takes `max(9px, 1em / 3)`. The floor is the rule that
wins, since a suffix nobody can read carries no information.

**The surface is bottom anchored below 900px.** Section 7 asks for it, and it puts the control
and the action inside thumb reach on a phone. The empty space ends up above the surface rather
than below it, which also gives the question room to grow when a longer one arrives.

## Step 2: the two stage estimate control

**The dial is a real `input[type=range]`.** It is styled past recognition, but staying native
buys pointer drag, touch, arrow keys, screen reader support and the `min` and `fill()` handles
the smoke tests already expect, none of which is worth re-implementing on a div. The native
thumb is made transparent and 4px wide rather than hidden, so the focus ring still draws
around the track and the pointer position stays within a couple of pixels of the marker. A
44px thumb would have offset the two by half its width at the ends of the track.

**The position to value mapping is logarithmic.** The ranges are ratios, so half way along
"1 to 10 m" is 3.2 m rather than 5.5 m. 240 positions puts one arrow press at roughly 1 to 2%
of the value, which is finer than the readout shows and never feels notched.

**Four ranges, contiguous, no gap.** cm covers 1 to 100 cm, then 1 to 10 m, then 10 to 100 m,
and km covers 100 m to 12 km. BUILD.md section 7 names the four chips but not their edges.
Putting 100 m to 1 km inside the km chip means the low end of that chip reads 0.10 km, which
is honest and keeps every value between a centimetre and twelve kilometres reachable. The
alternative, starting km at 1 km, would have left the 100 m to 1 km decade with no chip.

**The live value keeps fixed decimals, the gradation labels drop them.** The value reads
1.0 m, 3.2 m, 10.0 m so the figure does not change width while the dial moves; the scale under
the track reads 1, 2, 3, 5, 7, 10, because a landmark is not a reading.

**The marker and the live value are moved by transform, not by an offset.** The module already
knows the position in pixels along the track, and a transform is the cheaper of the two to
animate. The value is centred on the marker and pulled back inside the track at the two ends,
so it never hangs off the surface.

**Chips are two by two below 900px, four across above it.** DESIGN.md section 7 asks for equal
width chips at 402. Four across gives each about 67px, and "10 to 100 m" breaks onto a second
line inside the chip. Two columns keep every label on one line and the targets wide, and still
stretch to equal width.

**Selecting a range resets the dial to the middle of it.** A position does not carry over from
the previous range, because the question of where inside the range the answer sits is reopened
by the change. Lock in estimate stays disabled until the dial has been moved, per DESIGN.md
section 4, so the midpoint cannot be submitted by default.

**Two step 1 files changed, both required by this step.** `index.html` swapped the placeholder
for the mount and gained the module script tag; `css/components.css` traded `.control-slot`
for the chip and dial rules. Agreed with the repository owner before the edit. Nothing else
from step 1 was touched.

**ES modules do not load from `file://`, and this is now a live conflict.** BUILD.md section 4
mandates ES modules; the acceptance criteria require `index.html` to open from disk. Browsers
refuse `type="module"` over `file://` on CORS grounds, so from this step the two cannot both
hold. Modules were kept, on the repository owner's decision, and the conflict is left for the
packaging and service worker step to resolve. Until then the site runs from `npm run serve` or
from any static host.

**A caution for later screenshot work.** Transitions and requestAnimationFrame do not advance
while the preview pane is not compositing, so a marker measured immediately after a change can
read as though it never moved. `document.getAnimations().forEach((a) => a.finish())` before
measuring gives the settled position.

## Step 3: store.js and the state schema

**Two fields beyond the section 5 sketch.** `lastExportedAt` and `exportPromptDismissedAt`.
BUILD.md section 5 asks for an export offer every 14 days of active use, dismissible, and the
sketch carries nowhere to record either fact. They sit at the top level rather than in
`settings`, because `settings` holds what the learner chose and these two are bookkeeping.
`shouldOfferExport` is written and tested; the banner that surfaces it belongs to the Today
screen at step 7.

**Nothing is written unless something changed.** The store keeps a dirty flag and `flush`
returns early when it is clear. Found by the round trip test rather than by reading: the
`pagehide` flush was writing on every page the learner merely opened, which creates the key on
a first visit before any answer has been given, and is exactly the "never write on a read" rule
in section 5. It also meant a reload wrote the previous page's state over anything seeded
underneath it.

**Merging never removes progress and never turns an imperial reveal back on.** Sticky flags
merge with a logical or, counts with a maximum, `doneAt` takes the earlier date and `dueAt` the
later. The second half of that rule is a product rule, not a nicety: if importing an old backup
could reset `imperialShown` to false, section 3 rule 2 would be defeated by a file, and the
learner could bring a reveal back for an anchor that has already had its one.

**Two things are taken whole from one side rather than combined.** A unit's `rollingAccuracy`,
because two devices hold two genuine runs of drills and splicing them invents a history that
never happened. An anchor's `ease` and `intervalDays`, because they are two halves of one SM-2
position and mixing them produces a schedule neither device ever computed. The side further
along wins in both cases.

**A state with nothing in it contributes no settings.** The first rule written was "the device
used more recently keeps its settings", and it got the main case backwards: importing onto a new
phone means the empty state on that phone is the more recent one, so the daily target and the
reduced motion choice were dropped at the moment the learner was carrying them across. Recency
now decides only when both sides record real work.

**A newer state is refused, not downgraded.** A file written by a later version may carry fields
this build would drop on its next write, and the learner has no second copy. The unreadable
value is kept at `gradation.state.v1.recovered` rather than overwritten, for the same reason.

**The restore code goes through TextEncoder.** `btoa` throws above U+00FF, and a field task note
is free text the learner typed, so it can hold an accent or an emoji. The test seeds both.

**The storage adapter is the server seam.** `localStorage` when the probe write succeeds, an
in memory Map when it throws, which is private browsing and some `file://` cases. Section 5 asks
for a schema that drops onto a server backed store with no rewrite; that store is a third
adapter, and nothing above `store.js` changes.

**Transfer is its own page for now.** `transfer.html` rather than a section inside `index.html`,
so the step 2 drill surface is untouched and the panel becomes a route at step 7 without
changing. It deliberately does not create `js/render/session.js`, which is the file the smoke
tests gate on.

**`[hidden]` needed a rule of its own.** `.compare` sets `display: flex`, which beats the
`hidden` attribute, so the merge and replace buttons stayed on screen after a refused import.
Caught by the test, not by looking. `[hidden] { display: none !important }` now sits above the
component rules.

**Three files outside step 3 changed, all agreed with the repository owner first.**
`css/components.css` gained the transfer panel rules, since BUILD.md section 4 names three CSS
files and a fourth would deviate from the tree. `index.html` gained one link to the panel.
`tools/check.mjs` no longer gates the whole Playwright run on `js/render/session.js`: every spec
file gates itself and prints its own reason, so a spec covering a built part of the site is no
longer held back by one covering a part that does not exist yet. The step is renamed from
`smoke` to `tests` in the summary. `tests/smoke.spec.js` and its `SEL` contract were not
touched.

## Step 4: estimator.js and the scoring logic

**Temperature does not have a ratio scale, so it does not get log ratio.** A guess of 0 or a
true value below freezing makes `Math.log(guess / actual)` meaningless or undefined, and the
temperature unit already ships with drills whose answers sit near zero. Kelvin was tried on
paper and rejected: 28 degrees is about 301 K, so a 10% log error there is 30 K, which would
pass any answer the learner could physically produce. What ships instead is a small table of
interval scale units in `estimator.js`. Temperature scores on the plain difference, with 2
degrees on target and 4 degrees close, and the resulting error is rescaled onto the same axis
as the log ratio error: the 2 degree edge lands on 0.10, the 4 degree edge on 0.22, and the
line continues at that slope beyond it. One consequence worth keeping in view: the step 5
scheduler formula `q = clamp(5 - err * 12, 0, 5)` therefore works on temperature with no
special case, and the lapse boundary falls at about 3.4 degrees.

The two tolerances are a derivation, not a figure from BUILD.md. They come from the bands the
`temperature` unit teaches, which are 5 to 8 degrees wide: a miss of 2 degrees keeps you inside
the band you were aiming at, and 4 puts you in the next one.

**The percentage is computed from the fraction, not from the error.** BUILD.md's own worked
line is "You said 3 m. It's 4.8, so you were 38% under", and 38 is `(3 - 4.8) / 4.8`, not
anything the log produces. Deriving the printed figure from the log would put a number on
screen that does not follow from the two values printed beside it.

**Zero is normalised in two places.** An exact answer must score `0` rather than `1.1e-16`, so
the ratio is compared against an epsilon before the log is kept, and `magnitudeOut` is coerced
away from `-0`, which `Math.round` produces for any small negative and which fails an
`Object.is` comparison against 0.

**A diagnostic cannot be read before `close`.** `record` returns only whether one was queued
and, when it was not, why. That makes the deferral in BUILD.md section 7 step 5 a property of
the engine rather than a rule the session screen has to remember, and it is what the queue
tests assert. The four conditions are checked in one place, `mayReveal`.

**The correction panel holds no imperial data at all, so it cannot leak any.** The module has
no imperial figures in it, in code or in comments, which is also what the rules linter requires
of every path outside `js/render/diagnostic.js` and the aviation content.

**A reference has to be enough smaller than the answer to be worth counting.** The first
version picked the largest reference below the answer, which for a 4.8 m wall and a sedan at
4.7 m produced "this is about one of them". Useless. It now takes the largest reference that is
at least 1.5 times smaller, and falls back to the largest below the answer when none of them
are, so the wall is diagnosed against the ceiling and reads "about 2 of them".

**`rollingSessions` is new, and additive.** BUILD.md section 7 asks for three separate sessions
represented in the last twelve drills, and section 5's `rollingAccuracy` is a bare list of
numbers that cannot answer that. Rather than change the shape of an existing field, which would
owe a migration under CLAUDE.md rule 6, a parallel array of session dates sits beside it.
`store.js` was not touched: it does not police the inside of a unit record, and both arrays are
written together by `recordDrillScore`.

**The SM-2 grade mapping is not here.** BUILD.md puts `q = clamp(5 - err * 12, 0, 5)` in
section 8, which is step 5. The estimator produces the error and stops.

**The unit tests are a Playwright spec.** They run in Node and touch no page, but living under
`tests/` means `npm run check` picks them up with no fourth step in `tools/check.mjs`, no new
script in `package.json`, and no second test runner in a repository whose whole point is that
the shipped site has no build step.

**One boundary cannot be tested through a guess.** No estimate round trips through `exp` and
`log` to land on exactly 0.22, so the strictness of the two bounds is asserted against
`tierForError` directly and the scored path is tested either side of each bound. `tierForError`
is exported for that reason and because the feedback screen needs the same verdict from a
stored score without rescoring the answer.

## Step 5: scheduler.js

**Step 5 was missing.** The repository jumped from `estimator.js` to this session, with no
`js/scheduler.js` anywhere in it, so SM-2 was written first and committed on its own before
step 6 began. Agreed with the repository owner before starting.

**The lapse also resets the repetition count, not only the interval.** BUILD.md section 8 says
a lapse sends the interval back to one day and drops the ease by 0.2, and stops there. Sending
`reps` back with it means the next success climbs 1 then 3 again rather than jumping straight
to `interval * ease` from a single correct answer after a miss. That is the behaviour canonical
SM-2 has, and reading the rule the other way would let one lucky answer undo a lapse.

**The candidate pools are interleaved before the block is filled, not only afterwards.** The
first version filtered the drills, took the first seven new ones and then mixed the result. On
a first run that empties one unit before touching the next, and mixing at the end can only
shuffle what it was handed: the block came out eight length items and four temperature ones,
with the aviation tier absent. Interleaving the pools first gives a real spread.

**The 60% cap on new material is not a reason to run a short session.** On a first run there is
nothing due and nothing already seen, so a strict reading of the cap produces a block of seven
in a session meant to hold twelve. The cap is a shape rule for a course in progress; when
nothing else can fill the block, the remainder comes from new material rather than from
nowhere.

**`lastTestedAt` is new, and additive.** The empty due queue has to fall back to the least
recently tested anchors, and once an interval has been recomputed nothing else in the anchor
record can answer when it was last seen. It sits beside the section 5 sketch rather than
changing a field in it, so no migration is owed under CLAUDE.md rule 6.

## Step 6: the session flow and the session screen

**Four files from earlier steps changed, all agreed with the repository owner first.**
`index.html` lost the hand written drill mockup and became an app shell with one mount;
`js/main.js` became the bootstrap; `css/components.css` gained the session chrome, the
feedback block and the correction panel, since BUILD.md section 4 names three CSS files and a
fourth would deviate from the tree; `js/components/estimate-control.js` gained an optional
linear scale on a range. Nothing else from steps 1 to 5 was touched. `js/store.js` and
`js/estimator.js` are used exactly as they stand.

**The dial needed a linear mode before temperature could be answered at all.** The position to
value mapping is logarithmic, which is undefined at and below zero, and the temperature unit
teaches bands that start below freezing. A range may now declare `scale: 'linear'`; log stays
the default and the four named length ranges behave exactly as they did.

**Chip sets are chosen per unit and per the symbol its answers are written on, never per
question.** A set built around one answer hands over the bracket, which is what the two
references exist to make the learner work out. Length keeps the four chips BUILD.md section 7
names. An interval scale unit gets linear bands. Anything the named chips cannot reach, which
is altitude at both ends, gets decade chips generated from the unit's own span.

**Nothing in the shipped tree converts between systems, and `js/ranges.js` is where that could
have crept in.** The only scaling it does is the decimal prefix ladder, cm to m to km, which is
a move inside one unit rather than a conversion and is the property section 6 says makes
intuition possible. A symbol carrying no prefix is its own family and is never scaled into
another one, so a unit written in one system can never be turned into a unit written in
another. The consequence is that a drill is scored in the unit its answer is written in, and
the aviation tier's mixed units need no special case.

**One drill block per unit, not one per session.** A block is interleaved across units, and the
reveal rule turns on the unit's own status, so a single `createDrillBlock` could not answer
"is this unit done" for a mixed block. The session holds one block per unit it touches and
merges the diagnostics at the close. The dedupe stays correct, because an anchor belongs to one
unit.

**An answer is written straight through rather than left in the debounce window.** The 400ms in
BUILD.md section 5 exists to collapse a burst of dial movements into one write, and the dial is
not written at all. What has to survive a closed tab is the answer, which happens once. It was
also the difference between the reload smoke test passing and failing on timing.

**The cursor moves on the answer, not on the button after the feedback.** An answered item is
behind the learner, so a tab closed while the feedback is on screen comes back to the next
question rather than asking the same one again. Answers given before a reload are replayed into
their blocks on resume, so the corrections queued in the first half of a session survive into
the second half. The replay writes nothing: the scheduler and the rolling window were updated
when each answer was first given.

**`activeSession` is a new top level key, and additive.** It holds the item list, the cursor and
the answers, which is the least that can put the learner back on the item they left.
`normalise` carries unknown top level keys through untouched, so this is a field beside the
section 5 sketch rather than a change to one, and no migration is owed.

**End this block is reachable from the first item, not only the last.** BUILD.md section 9 asks
for the session to be escapable, and an escape that only appears once you have finished is not
one. Leaving early still runs the close, so the corrections earned so far are shown rather than
thrown away.

**Anchor labels are lower cased into the correction sentence.** A label heads a row, so it is
written with a capital, and the estimator drops it mid sentence: "Start from the Ceiling in an
American house" reads as a proper noun. Only the first letter is touched, and only when the
second is lower case, so an initialism such as RVSM keeps its capitals.

**Thousands separators were tried in the chip labels and taken out.** Grouping reads better on
a wide chip, and the spec writes large figures that way itself, but the dial readout and the
feedback line are formatted in `estimate-control.js` and `estimator.js` and would not have
followed. One figure written two ways on one screen is worse than one written plainly
everywhere. The fix is a single value formatter shared by all three, which means editing a step
4 file and belongs to a step that owns one.

**The close screen puts the way out after the corrections.** It sat above them in the first
version, which is an invitation to skip the part of the screen the whole deferral rule exists
to produce.

## Step 7: the router, the nav, and the remaining screens

BUILD.md's build order calls this step 7, "all remaining screens". It was commissioned as
step 8, counting the verification tooling at step 0 as the first one. Same work, and the
numbering in this file follows BUILD.md.

**Routes live in the hash, and that is a constraint rather than a preference.** BUILD.md
section 4 requires the site to run from a GitHub Pages project subpath and from a file opened
off disk, with no server rewrite rules available in either case. A path route such as
`/gradation/rail` answers a refresh with a 404 on Pages and cannot exist at all on a local
file. A hash route works in both, gives back and forward for nothing, and survives being
pasted into another tab. `parseRoute` and `toHash` read and write the same table, so a route
cannot be spelled one way in a link and another way in the parser, and `toHash` throws on a
name or a parameter it does not recognise rather than handing back a dead link.

**A bare address is normalised with `location.replace`, not by setting the hash.** Setting it
leaves a step behind the back button, so the first press from the home screen would land on
the home screen again. The replace fires a `hashchange` of its own, which arrives on a later
task; the guard that stops it building the first screen twice is `sameRoute`, and
`tests/router.spec.js` fires its fake events on a later task for exactly that reason.

**The outgoing screen is always torn down before the incoming one is built.** That ordering
is what makes "state is safe across a route change" a property of the router rather than a
rule each screen has to remember. The session screen's teardown flushes the store; the
transfer screen's drops its store subscription. A teardown that throws is reported and
stepped over, because a screen that fails on the way out must not strand the learner on it.

**An address with no screen behind it says so rather than bouncing to Today.** A silent
redirect hides a broken link, and the two cases that produce one, an unknown route and a unit
id that is not in the manifest, are both worth seeing.

**The entry view moved out of the session screen.** It was Today all along, and it is Today
now. The session screen is entered already running, which also means the session route is a
real address: closing the tab on it and reopening comes back to the same question.

**A session plan is written when it is drawn, not on the first answer.** Without that, leaving
the session screen before answering anything and coming back drew a different set of
questions, which is not resuming. It is flushed straight through for the same reason an answer
is: it happens once, and what it protects against is the tab closing a moment later.

**Leaving and ending are two different things, so there are two ways out.** Leaving keeps the
block open and the corrections queued; ending runs the close and spends them. The browser's
own back button is the third, and it behaves as leaving, which is why the teardown rather than
the link handler is what writes.

**The tier control had to be made real or left out.** BUILD.md section 11 asks settings for a
tier opt in, and a switch that changes a field nothing reads is worse than no switch. So
`planSteps` and `teachingStep` in `js/session.js` now filter on tier status. A tier with no
entry in the state counts as active, which is what a state written before this existed looks
like.

**Reset is not on the settings screen.** Section 11 lists it there. It destroys everything on
the device, it already sits on the transfer screen next to the export that makes it
survivable, and a second copy of it one tap from the daily target is how it gets pressed by
accident. Settings links across instead.

**The course map is a list, not an axis.** Section 10 cut the course wide measurement axis and
said not to rebuild a smaller version of it, so the map carries no shared scale line, no ticks
and no legend: tier, then unit with a plain bar and three counts, then that unit's anchors
with their due state.

**The head of each screen takes focus on a route change and does not draw the ring.** Focus
has to move or a keyboard run restarts at the top of the document on every screen. The head is
not interactive and nobody put focus there on purpose, and a ring around a whole heading block
reads as an error state. Every element that can actually be operated keeps its ring.

**The radio inside a settings chip is transparent and stretched over the chip, not
`visually-hidden`.** A visually hidden input has no size and no position, which leaves the chip
unreachable by anything driving the page by coordinates, a real pointer included.

**The learner's reduced motion choice needed a hook of its own.** `css/base.css` honours the
device setting through a media query, which cannot answer a preference held in the state. The
attribute rule sits in `css/components.css` rather than beside it, so that step 1 file stays
untouched. The device setting still wins whether the choice is on or not.

**Two things NOTES.md had parked here are now built.** The 14 day export offer, which
`shouldOfferExport` has answered since step 3 with nothing calling it, is a dismissible panel
in the flow of Today rather than a dialog over it. Field task reporting, which is why the
session close could offer the same task forever, is on the unit page; a task with a report
against it stops being offered.

**Eight files from earlier steps changed, all agreed with the repository owner first.**
`index.html` became the shell; `js/main.js` became the bootstrap and the screen table;
`js/render/session.js` lost its entry view and gained the enter and teardown shape;
`js/session.js` gained the plan write and the tier filter; `js/render/transfer.js` went from a
page script to a mount that builds its own markup; `transfer.html` was deleted;
`js/render/dom.js` gained one `link` helper; `css/components.css` gained the shell, map, unit,
settings and progress rules, since BUILD.md section 4 names three CSS files and a fourth would
deviate from the tree. `tests/transfer.spec.js` was repointed from the page to the route with
every assertion unchanged. `tests/smoke.spec.js` and its `SEL` contract were not touched and
pass as they stand.

## Step 8: the five interactive explorations

**They are panels on the unit page, not a route.** BUILD.md section 6 asks for them to be
reachable at any time from the unit page and does not ask for a screen each. A sub route would
have meant a seventh entry in `js/router.js` and a back button that lands somewhere other than
where the learner started.

**Each one is collapsed and built on its first open.** `length` claims four of the five, and
four live widgets on one page at 402px is a page nobody reaches the bottom of. Building on
open also means an exploration nobody asks for costs nothing, which matters most on the unit
whose page is already the longest.

**They are declared in the content, not mapped in code.** A unit claims an exploration with an
`explore` lesson naming one of five ids, and carries the objects, bands, examples or targets it
draws from. `tools/validate-content.mjs` checks the name against the registry and also fails if
one of the five is claimed by no unit at all, which turns the acceptance criterion in section 14
into something the check decides.

**No explorer receives the store.** The rule in section 6 is that these are unscored with no
effect on scheduling, and the way to keep that true is to hand them no way to write. The
sandbox reuses `createEstimateControl` and `scoreEstimate`, builds its drill block with
`unitStatus: 'done'`, and never calls `record` or `close`, so no diagnostic exists to defer,
let alone to show.

**There is no text inside any of the drawings.** SVG type scales with its box, so a label set
to read at 402px stands two centimetres tall at 1280. The scale traveller's list and the
chunking demonstrator's sentence carry the labels instead, and both were already on screen.

**`js/motion.js` now answers the reduced motion question for everything.** The private copy in
`js/components/estimate-control.js` read only the media query, so the setting in the interface
switched off CSS transitions and left the script driven count running. Both sources are read in
one place now and the estimate control uses it.

**`midSentence` moved to `js/text.js`.** The chunking demonstrator writes an anchor label into
the middle of a sentence, which is the same rule `js/session.js` had privately for the
correction panel. One copy, imported by both.

**One test was repaired rather than the code it covers.** `tests/navigation.spec.js`, the paused
tier case, read `activeSession` out of storage the instant the begin click resolved, which is a
race with the route change that writes it. It now polls for the plan. Nothing about the session
was wrong.

**`explore` stays out of `TEACHING_TYPES` in `js/content.js`.** That list decides what a session
may put on screen, and an exploration must never be pulled into one: it is unscored, and a
session step that cannot be answered would sit in the middle of a drill block. The consequence
for later: BUILD.md section 12 asks for teaching content to be at least half the total counted
against drills, and `explore` counts as teaching there. Whatever does that counting at step 10
has to add it separately rather than reading `teaching`.

## Step 9 in this build, step 11 in BUILD.md: service worker, offline, manifest

**Built out of BUILD.md's order.** Its build order puts the service worker at step 11, after
the teaching visuals and the full content set. Building it now costs nothing, because the
precache list is checked against the files on disk by `tools/validate-offline.mjs`: content
added at the later steps cannot fall out of the cache without `npm run check` saying so.

**Silent takeover on update.** `install` precaches and calls `skipWaiting`, `activate` deletes
every cache carrying the `gradation-assets-` prefix that is not the current one and claims the
open pages. The alternative, a notice in settings offering to load a newer version, was
rejected: it is user-facing copy and a control for a decision the learner has no way to make an
informed choice about. The course is one set of files that move together, so there is nothing
worth keeping from a previous version and nothing to ask about.

**The cache name carries its own version, separate from the storage key.** `gradation-assets-v1`
against `gradation.state.v1`. They version different things at different rates: the assets
change on every deploy, the state shape changes almost never and needs a migration when it does.
Tying them together would mean either pointless migrations or stale assets.

**`cache.addAll` rather than a loop of puts.** It is atomic. A precache that fails half way
rejects, the new worker never activates, and the previous one keeps serving. A course cached in
part is worse than one not cached at all, because the gap only shows up offline.

**Registration lives in `js/register-sw.js`, not in `js/main.js`.** Nothing about offline
support should sit in front of `loadContent()`. It also keeps the file:// guard, which is the
one line standing between a supported way to run this course and a console full of errors, in a
file whose whole subject is that question.

**A failed registration warns rather than errors.** Three specs read a console error as a
failure, and rightly. Offline support being unavailable is not a broken course.

**Navigation requests are answered from the cached entry point.** There is one document and the
screens are hash routes, which never reach the worker at all. `tests/offline.spec.js` walks the
map and a unit page with the network off, and reloads while deep in the course, because a
navigation fallback that swallowed the hash would look fine until exactly that moment.

**Runtime caching is on for same origin GETs that miss.** A unit JSON added by hand after a
deploy is then offline on the next load without a version bump, which is the point of content
being data rather than code. Only basic 200s are kept; opaque and cross-origin responses are
never stored.

**The stale cache test registers a second script URL.** `update()` finds `sw.js` byte identical
and correctly installs nothing, and unregistering then registering the same URL while the page
is still controlled revives the registration already active. Neither runs `activate`, so neither
tests it. `./sw.js?lifecycle-test` is a registration the browser has not seen and runs the whole
lifecycle against the same code.

**Icons are hand-written SVG.** Two files, one plain and one padded to the maskable safe zone,
drawn from the token colours. A PNG set would have meant a binary asset nobody in this
repository can edit and a tool to generate it, which BUILD.md section 4 is explicit about not
wanting.

## Step 10, stage 1: the audit, the foundation sequence, the syllabus and the glossary

BUILD.md step 10 is the full content set for three tiers. It is being built in four commits,
one per stage, because seventeen units written to the standard `content/core/length.json` sets
is not one pass. This stage builds the machinery that decides whether the other three are
finished, so that the writing is done against a check rather than against a memory.

**The audit is a separate script from the validator, deliberately.**
`tools/validate-content.mjs` answers "is this file well formed" and works one file at a time.
`tools/audit-content.mjs` answers "is the course finished", which is a property of the whole
content set: the balance of teaching against practice, the lesson count per tier, whether all
twenty units exist. Merging them would mean the per-file schema check could not run until the
course was complete, which is backwards.

**The ratio is enforced per tier and course wide, never per unit.** BUILD.md section 12 says to
count `explain`, `strategy` and `explore` against `drill` and `review`, and section 14 asks for
teaching to be at least half. Held per unit that fails `length`, which carries six teaching
lessons against eight drills and is right as written: its references are taught across two
anchor lessons and then drilled. The balance is a property of a tier and that is where the
script decides it. Per-unit figures are printed and never fail.

**`anchor`, `band` and `field` are counted in neither half.** Section 12 names three types on
one side and two on the other and does not place the rest. Assigning them would be the script
inventing a rule the specification declined to write, so they are reported separately as
supporting content.

**The audit fails at the end of this stage, and that is the correct result.** Three of twenty
units exist, so it reports a course at 40% teaching against a required 50%, two tiers short of
their unit count, and an empty extended tier. It is a completion gauge. It turns green at stage
4 and not before, and `npm run check` is red on that one step until then.

**The foundation sequence is a sibling of the tiers, not a tier.** `manifest.foundation` is an
array beside `manifest.tiers`, and `tools/validate-content.mjs` already rejected `foundation`
as a key inside `tiers` before this stage existed. Four units: the base units, the prefix
ladder, why nothing needs converting inside the system, and how to use the course.

**Foundation units go into `units` but not into `unitOrder` or `drills`.** This is the load
bearing decision in `js/content.js`. `unitOrder` is what `courseProgress` walks and `drills` is
what the scheduler draws from. A foundation unit has no drills by design, so it can never be
marked done; counted among the rest it would sit in "units done" as a remainder that never
clears, for the life of the course. Keeping it in `units` is what lets `#/unit/<id>` resolve it.

**The course map gives the foundation a plainer row.** `unitRow` prints a progress bar, an
anchor count and a due count. On a unit with no anchors that reads as something broken rather
than as something finished, so `foundationRow` prints a title and whether it has been read.
It also carries its own link testid, `map-foundation-link`, rather than reusing
`map-unit-link`: the two rows look alike and mean different things, and a test reaching for the
first unit on the map wants a tier unit. One navigation spec was already doing exactly that.

**The prefix ladder moved to its permanent home.** It sat on `length` because the foundation
unit did not exist. It is now `prefixes.explore-ladder`, which is where it belongs, since the
decimal ladder is what that whole unit is about. All five explorations stay claimed and the
check at `tools/validate-content.mjs` that decides the section 14 criterion still passes.

**The syllabus and the glossary are painted from the content, never listed by hand.** The
syllabus reads tiers, units, objectives and time estimates out of the loaded content, so a unit
added to the manifest appears on it without anybody remembering. The glossary gathers an
optional `glossary` array from each unit file, deduplicates by term, and names every unit that
introduces one. A term defined twice keeps the first definition and lists both units, which is
better than showing whichever file happened to load last.

**Neither goes in the nav.** The nav carries four items and BUILD.md section 10 is explicit that
crowding was the persistent problem across design iterations, especially at 402px. Both are
reached from the course map, where they belong in any case: one lists what the course covers and
the other defines the terms it uses.

**The glossary is the screen a conversion table would try to appear on.** It is the one place in
the product where writing an equivalent would feel like a service to the reader. The module says
so in its own header and `tests/foundation.spec.js` scans the rendered list for imperial tokens,
so the rule is enforced rather than remembered.

**Two false positives from the imperial rule, both the same trap.** `in\.` fires on any
sentence ending in the word "in", and on "Opt-in." at the start of a sentence. Both were prose
about the metric system with no imperial content whatsoever. The rule is right to be blunt here
and the fix is to rewrite the sentence, which is what happened. Worth knowing before writing
seventeen more units: never end a sentence with the word "in".

**Banned vocabulary shapes the prose more than expected.** "order" is banned in user-facing
copy, which rules out "order of magnitude" and "in order to" throughout the teaching content.
"Factor of ten" and "step of the ladder" carry the first, and the second is always removable.

## Step 10, stage 2: the rest of the core tier

Five units written: `mass`, `volume`, `speed`, `area`, `human-scale`. The tier is now the
seven units BUILD.md section 6 specifies and the audit passes on it.

**The per-unit shape settled at four explain, two strategy, one exploration, two anchor
lessons, one band, two field tasks and five drills.** Seventeen lessons, seven teaching against
five practice. The shape came out of the audit rather than out of taste: the three units that
existed ran 43% and 33% teaching, so every new unit has to run a surplus to pull the course
above half. Five drills against eight anchors is enough to cover a unit's references without
the tier tipping back into a drilling app.

**Only the sandbox is claimable by an arbitrary unit.** Of the five explorations, the scale
traveller and the chunking demonstrator draw lengths, the temperature scrubber is one unit's
own, and the prefix ladder belongs to the foundation. So a new unit claims the sandbox, and
`human-scale` also claims the scale traveller because a person is a length. This is a real
constraint on the teaching count and it is why the explain segments carry the surplus.

**Drill references must live in the unit that uses them.** `tools/validate-content.mjs`
resolves a reference against every anchor in the course, but `buildDrill` in `js/content.js`
resolves it against the unit's own anchor map only. A cross-unit reference therefore passes the
check and throws at runtime. Nothing exercised this before because all three existing units
happened to stay local. Worth fixing properly one day; for now every drill brackets against its
own unit and the aviation and extended units follow the same rule.

**A drill's answer and both its references must share one decimal family.** `toBaseUnit` splits
a prefix off a bare symbol, so `kg` and `g` are one family and `t` is its own. A reference
written in tonnes against an answer in kilograms resolves to a base value a thousand times
wrong, silently, because nothing in the pipeline compares families. So mass drills stay on the
`g` ladder and tonnes appear in prose and anchors only. Area is worse and is covered below.

**Two defects in `js/ranges.js`, both found by writing content rather than by reading code.**

The first: `decadeChips` labelled every chip on the family's base symbol, so a mass unit offered
"10000 to 100000 g" where it meant 10 to 100 kg. Chips now pick the rung of the ladder that
keeps their own numbers between 1 and 1000, and `toBase` carries the factor, so the value the
control reports is unchanged. Only the prefixes that step by a thousand are used: a chip reading
"10 to 100 dag" would be correct and nobody would say it.

The second, and the worse of the two: the loop collecting decades stopped at the chip budget
before the slice that was supposed to do the trimming, so a span wider than four decades lost
its **top** rather than its bottom. An area unit running from a mattress to a supermarket floor
offered a highest range of 1000 and a 4000 m² answer could not be dialled at all. The comment
above the slice already described the intended behaviour; the loop simply did not implement it.

`tests/ranges.spec.js` is new and pins both, plus the cases that must not change: a symbol off
the decimal ladder keeps its own name, and the named length chips are untouched.

**Squared symbols are not on the prefix ladder and must never be put on it.** A km² is a million
m², not a thousand, because the prefix applies to both dimensions. So `m²` stays out of
`BARE_UNITS`, area chips keep the base symbol, and every area drill is written in `m²`
throughout. The hectare and the square kilometre exist as anchors, for the map and for the
prose, and are never used as drill references.

**`t` must not be added to `BARE_UNITS` either, for an unrelated reason.** `kt` is knots and the
aviation tier uses it. Adding the tonne would make `kt` parse as kilo-tonnes.

**Two content rules shaped the prose more than any style guide would.** The imperial scan fires
on `in.`, which catches every sentence ending in the word "in", and it fires on "foot" in "on
foot". The banned vocabulary rule catches "calibrated" and "order", which rules out both "order
of magnitude" and "in order to". Eleven findings across the five units, all of them prose about
the metric system with no imperial content whatsoever. The rules are right to be blunt and the
fix each time was to rewrite the sentence.

**The glossary carries feet, and that is correct.** The aviation tier is exempt under section 3
rule 5, its glossary entries define flight levels and altitude in the units the tier teaches,
and suppressing them would leave the glossary incomplete for the tier that most needs it. The
spec in `tests/foundation.spec.js` scans only the entries that non-aviation units introduce, and
reads the aviation unit list out of the manifest rather than naming it.

**`.claude/launch.json` is new.** It points the preview browser at `npm run serve`, which serves
the site under `/gradation/` deliberately so the Pages subpath is what gets exercised rather
than a domain root. Dev only, like everything else under `tools/` and `tests/`.

## Step 10, stage 3: the rest of the aviation tier

Six units written: `airspeed`, `pressure-atmos`, `visibility`, `wind`, `mass-balance`, `metar`.
The tier is now the seven units section 6 specifies and the audit passes on it: 46 teaching
lessons against 40 practice.

**The tier's exemption is stated inside the content, not just enforced by the linter.**
`tools/lint-rules.mjs` allows imperial tokens under `content/aviation/`, which is a permission.
Several of these units also say out loud why the permission exists and that it stops at the tier
boundary. `visibility` is the clearest case: it tells the learner to hold 4800 m and three
statute miles as two separate figures rather than as translations of each other, and then says
that this is a deliberate exception to how the rest of the course works. Leaving that unsaid
would read as the course quietly abandoning its own rule.

**One unit argues that its mixed unit is correct.** The knot is not a historical accident: a
nautical mile is a minute of latitude, so chart work in knots carries no factor at all, and the
unit has been exactly 1852 m since 1929. Saying so is more useful than treating every non-metric
unit in aviation as something to be tolerated, and BUILD.md section 12c asks for positions.

**Atmospheric pressure does not fit a log dial and the content works around it.** Surface
pressure spans about 950 to 1050 hPa, which is a fifth of a decade, so a decade chip set cannot
subdivide it usefully and every surface value lands at the bottom edge of one chip. The unit's
drills are therefore pressures aloft, which span 300 to 950 hPa and dial cleanly, and the
surface band is taught through the anchors and the band lesson, where categorical judgement
belongs anyway. The alternative was a third chip mode in `js/ranges.js` for a quantity with a
true zero and a narrow working range, which is a real gap and is recorded below rather than
built.

**`rangesFor` now takes the symbol the content is written in.** Pressure surfaced this: the
family base for hPa is Pa, so the chips came out as kPa, and a dial reading "100 to 1000 kPa"
against a question about a QNH of 1013 is correct arithmetic and the wrong instrument. When
every drill answer on a family agrees on one symbol, `js/content.js` passes it through and the
chips take it. When they disagree, as in `mass` with its mixture of g and kg, there is no single
right answer and each chip picks its own rung as before.

**The density dimension was added to the validator.** `mass-balance` carries anchors in kg/L,
which `tools/validate-content.mjs` had no dimension for and rejected as an unknown unit. The
table now knows kg/m3, kg/L and g/cm3.

**Every drill answer in the tier is written in one symbol per unit.** Airspeed in kt, pressure in
hPa, mass in kg, visibility in m and km, cloud in ft. This is not tidiness: a reference in a
different decimal family resolves to a base value that is wrong by a factor and nothing in the
pipeline notices, as recorded in stage 2.

**"order" is banned and the METAR unit is about the order of the groups.** Eleven findings in one
pass, most of them in that unit, plus two in `wind` and `mass-balance` where a worked example
described the steps to take in order. "Sequence" carries all of them. The lesson id changed from
`metar.the-order` to `metar.the-sequence` as part of the same fix, which is worth noting because
a lesson id appears in stored progress: nobody has progress against it yet, and if this had been
a shipped unit the rename would have needed a migration.

## Step 10, stage 4: the extended tier, and the audit turning green

Six units written: `energy`, `power`, `pressure-general`, `force`, `density`, `scale-extremes`.
That completes the twenty units BUILD.md section 6 specifies, plus the four foundation units, and
`tools/audit-content.mjs` passes for the first time: 340 lessons, 131 teaching against 109
practice, 55% course wide.

**The tier needed four new dimensions in the validator and two new prefixes in the module.**
`tools/validate-content.mjs` gained energy, power and force tables, plus nm and AU on length and
MPa on pressure. `js/ranges.js` gained nano and giga to `PREFIXES`, `Wh` and `cal` to
`BARE_UNITS` so that kWh and kcal parse as prefixed forms, and nano and giga to `CHIP_PREFIXES`
so a chip can be labelled in nm.

**Adding nano was safe and adding the tonne still is not.** `nm` was the only symbol affected,
and `NM` for the nautical mile is a different case. The tonne remains absent for the reason
recorded in stage 2: `kt` is knots.

**The extended tier is not imperial exempt and that shaped three units.** `power` could not
describe Watt's original definition in its own units, `pressure-general` could not give a cabin
altitude in feet, and `density` could not give air density against an altitude in feet. All three
were rewritten in metric, which is the correct outcome: the aviation tier's exemption exists
because feet and knots are that tier's operating environment, and nothing about a domestic tyre
pressure or a hot air balloon needs them.

**Two drill spans had to be narrowed to stay dialable.** The chip budget is four decades, so a
unit whose answers span more than that loses its bottom chip and an answer becomes unreachable.
`density` originally drilled the air inside a hot air balloon at 0.95 kg/m³ against lead at
11 340, which is five decades; `energy` spanned a boiled kettle against an hour of aircraft fuel
burn. Both were pulled back into four decades and the extreme values kept as anchors and prose,
which is where they belong anyway: a value nobody would ever be asked to estimate does not need
to be a drill.

**`scale-extremes` is the unit the chip budget constrains most, and it is honest about it.** Its
drills sit between 100 nm and 760 µm, four decades, and the astronomical end is taught through
anchors, prose and the scale traveller. The unit says outright that intuition ends around a
millimetre going down and a few hundred kilometres going up, and that past those points only the
arithmetic works. That is a better lesson than pretending a dial could cover twenty decades.

**Three units correct a widely repeated wrong figure, which is now a pattern rather than a
coincidence.** The doorway that is not a metre. The hectare that is not a football field. The
food Calorie that is not a calorie. The 3 nm process node that is nearer 20. `scale-extremes`
names the pattern explicitly and gives the defence: ask where the number came from, and prefer a
figure with a document behind it to one that everybody repeats.

## Step 10 complete

`npm run check` is green on all five steps. `npm run check:content -- --strict` passes, so no
anchor reads UNVERIFIED. The course map renders 20 course units and 4 foundation units with 162
anchors, the syllabus lists all 24, the glossary carries 136 terms, and nothing overflows at
402px.

## Step 11: the teaching visuals

BUILD.md step 9, built after step 10 rather than before it, which turned out to be the right
way round: the renderer was written against 82 finished specifications instead of against a
guess at what they would say.

**Nine families, not sixty one drawings.** The course carries 82 `visualSpec` objects across 61
distinct `kind` values, and most of those kinds appear once or twice. Sixty one bespoke drawings
would have been sixty one things to keep in step with the tokens, and they would not have looked
like one product. `js/visuals/registry.js` maps every kind to one of nine families with options:
`log-strip`, `band-scale` and `dual-scale` are one drawing with different settings, and saying so
in one file is what keeps the energy strip recognisable to somebody who has read the length one.
The registry holds data and touches no DOM, so `tools/validate-content.mjs` imports it and fails
a content file whose kind has no entry. That is the part worth keeping: a new kind cannot be
added to the content and quietly render as nothing.

**A `detail` is written to the illustrator, not to the learner.** This is the decision that
shaped the rest. Compare "0.25 m², 500 mm square" with "drawn once, dimensioned", "not drawn",
"laid over it, covering about half". Setting all of that on the drawing would put build
instructions in front of a learner. So a drawing shows the element's label and its figure, and
`js/visuals/copy.js` decides whether any of the detail may also be shown: it reads the detail
clause by clause and stops at the first one written in the language of staging, which keeps
"floor to the top of the head, no shoes" and drops "drawn faded above kilo and struck through".
243 of the 395 elements yield a visible gloss that way. The whole detail still reaches a screen
reader through the `desc` element, where it does no harm. The `note` field is never rendered
anywhere at all: it is a message from one author to another, and "the drawing must make the
ambiguity visible" tells a listener nothing about the ambiguity.

**True scale where the figures allow it, and nothing claimed where they do not.** `quantity.js`
reads a figure out of `value` and `unit` where they exist and out of the detail sentence where
they do not, which is how most of them are written. 228 of 395 elements yield one. A family lays
its elements out proportionally only when every element in that drawing measures the same
dimension, and it says so on the drawing when it has: "true scale, each step a factor of ten".
All or nothing is deliberate. A strip where four marks sit at their true position and the fifth
sits wherever there was room is worse than one that never claimed to be to scale.

**Two layouts, not one scaled drawing.** A viewBox scales its text along with its geometry, so a
drawing built for 1280 has type under the 9px floor from docs/DESIGN.md section 2 by the time it
is squeezed into 380. `layoutFor` returns a narrow layout on a 420 unit viewBox and a wide one on
900, and the figure redraws itself when the viewport crosses the same 900px breakpoint the
stylesheet uses. The listener removes itself once the figure has left the document, which is what
keeps a session of forty screens from accumulating forty of them.

**Where a drawing sits is a product decision, and the specifications do not carry it.** None of
them says where on the screen the picture goes. It goes after the prose and before the anchors,
on every screen, so the learner reads the passage and then looks at the drawing. One placement,
not eighty two.

**A few things the specifications assume that a parser has to be told.** A `value` written as a
pair is a band. A bare number under a row that already carries a unit takes that unit, which is
how the density strip is written: "917 kg per cubic metre", then "2400", "2700", "7850". An
element naming a relation rather than a figure, "double each dimension", "50% larger each way",
is drawn at that relation, because for the scaling drawings the relation is the entire content.
Energy per kilogram and energy per litre are two dimensions rather than one, so the fuel drawing
cannot put hydrogen's two bars on one axis, which is exactly the point that drawing makes.

**`tools/gallery.html` renders all 82 on one page.** It is a verification tool: it ships nowhere,
nothing imports it, and it is not precached. It exists because a change to a family is a change
to eleven drawings at once and walking 24 unit pages to see them is not a review. `tests/visuals.spec.js` drives the same page, which is how the suite checks that every specification
draws, that no geometry resolved to `NaN`, that no run of text hangs outside its viewBox, and
that no drawing writes an imperial figure outside the aviation tier.

**One duplication, taken on purpose.** `js/explore/parts.js` has a six line `svg` helper for the
five explorations. `js/visuals/svg.js` has its own. The reading view does not import from the
explorations module and should not start to, so the helper is written twice rather than making
one screen depend on the machinery of another.

## Known gaps

**A quantity with a narrow working range has no chip mode.** `js/ranges.js` offers log decades
and, for interval scales, linear chips. Atmospheric surface pressure is neither: it has a true
zero, so it is not an interval scale, and its working range is a fifth of a decade, so decades
cannot subdivide it. `pressure-atmos` works around this in its content. A third mode, linear
chips for a ratio quantity whose span is under a decade, would remove the workaround and would
also serve any later unit with the same shape.


**A drawing cannot place a figure written in a unit the course does not convert.**
`altitude.vertical-section` asks to be drawn to true vertical scale, and its rungs are written
in feet.
There is no factor for feet in `js/visuals/quantity.js` and there must not be one: this course
does not convert, and a conversion table inside the renderer would be exactly the thing BUILD.md
section 3 rule 1 forbids, whatever it was used for. So that drawing lists its rungs at even
spacing with the author's figures set beside them, and says nothing about true scale. The
aviation drawings that work in metres, hectopascals and knots are unaffected.

**The plot family draws a shape rather than a scale.** Eight kinds describe a curve in words:
"rising with height", "skewed with a long upper tail", "a spread of lines diverging upward". They
carry no data series, so the drawing shows the shape the prose describes with the figures beside
it as readings, and labels itself "the shape, not a scale". A specification that wanted a plotted
series would have to carry one, and none of them does.


## Proposed, not built

**One shared value formatter.** `estimator.js`, `estimate-control.js` and `js/ranges.js` each
format a measured value their own way. They agree today because none of them groups digits. A
single formatter would let large figures read in groups of three everywhere at once.

**A near exact answer reads "0% under".** `scoreEstimate` reports a rounded percentage and a
direction independently, so 3.98 against 4 prints as a miss of nothing in a direction. Fixing
it means changing the feedback line in `estimator.js`, which is a step 4 file.

**A tier paused in settings still shows on the course map.** The map draws the whole course,
which is what section 11 asks of it, and marks a paused tier as paused. Whether a paused tier
should collapse on that screen is a design question rather than a bug, and it is not worth
answering before the other seventeen units exist.

**The five interactive explorations now have a home on the unit page.** Built at step 8; the
section above records how and why.


**The scale traveller draws from its own object list rather than from the course.** Every unit's
anchors could feed it, which would mean the drawing grew as the course did. It was left alone
because the span it needs runs from a pencil lead to the edge of space and the anchors of one
unit do not cover that.

## Phase 1 after v1.0: the rename to Hylo

**The product is Hylo, from the Greek *hyle*, matter. Every reference above to Gradation is
historical and left standing.** A working journal that gets rewritten to claim it always said
something else stops being a record. The entries below say what changed and where.

**The name had to dodge two domain terms, not one.** `gradations` is what the dial's tick marks
are called, in `js/components/estimate-control.js` and `.dial__gradations`. That is why the old
name had to go. Rung was the first replacement chosen and was abandoned partly because it
collided just as badly: `RUNGS` in `js/explore/prefix-ladder.js`, `ladderRows`, `.visual__rung`
and a dozen comments all use rung for a step on the prefix ladder. Hylo collides with nothing in
the codebase, which is the property to check before picking a name here, not after.

**Rung was never committed, so there was no second migration to write.** It existed only as
working-tree state between two Phase 1 sessions. `LEGACY_STATE_KEYS` and `LEGACY_PREFIXES` name
only the Gradation identifiers, because no device ever held a Rung one.

**The storage key is `hylo.state.v1`, adopted from `gradation.state.v1` rather than migrated
in place.** `LEGACY_STATE_KEYS` in `js/store.js` names the old key. On a load that finds nothing
under the new key, the old value is read, written under the new key straight away, and then
handed to the ordinary `migrate` and `normalise` path, because the shape did not change, only
the prefix. The old key is left where it is: a learner who opens an older copy of the site still
finds their progress, and the cost of leaving it is a few kilobytes nothing reads.

**The cache prefix is `hylo-assets-`, and activate sweeps the old one too.** The handler only
ever deleted names matching the current prefix, so changing the prefix on its own would have
orphaned every existing device's cache with nothing left that could ever delete it.
`LEGACY_PREFIXES` in `sw.js` is what closes that. Testing it needs a fresh script URL: registering
a byte-identical worker does not fire `activate` at all, which makes a working sweep look broken.

**The Pages subpath is still `/gradation/`.** `HYLO_BASE_PATH` in `tools/serve.mjs` and
`playwright.config.js` defaults to it because it has to match the repository name, which has not
been renamed. Both carry a comment saying to flip it when it is.

**The seven test files that restated the storage key now import it.** They each carried their
own copy of the literal, which is seven places for one constant to drift.

**The mark is a ruler fragment, not a letter.** Two graduations of unequal length crossed by a
rail that overhangs both. The H is what happens between them rather than something drawn on
purpose, which is why the rail extends past the ticks: trimming it to the stems produced a clean
H that read like a default avatar monogram. The two ticks are the value you gave and the true
value, the span between them is the miss, and the rail is the scale they sit on, which makes the
icon the same diagram as the feedback screen. Legibility is decided by the counter between the
two ticks, 3.4px at a 16px render; the original six-rung mark put six strokes two pixels apart
and dissolved.

**The desktop shell is two breakpoints above the one in docs/DESIGN.md section 7, and it adds
no screens.** The left rail arrives at 1024px and the right deck at 1160px, and both only
repeat what the course map and the unit page already carry. That was the condition for having
them at all: section 7 says nothing is hidden behind a disclosure at any width, and a
collapsible rail holding something of its own would break it.

**1160 is not a round number, it is the sum.** 560px of reading measure, a 220px rail, a 280px
deck, two 24px gaps and two 24px gutters come to 1156. The brief for this work asked for all
three columns at 1024px, and at 1024 they do not fit: the arithmetic leaves 396px for a column
whose stated minimum is 560. So the third track waits for the width that holds it, and between
1024 and 1159 there are two columns and no right toggle in the bar.

**The rail state rides `settings` rather than a key of its own.** `js/store.js` is the only
module in the shipped site that touches localStorage, and CLAUDE.md rule 6 wants keys versioned
and shape changes migrated. `settings.railLeft` and `settings.railRight` need neither: `normalise`
merges the defaults over whatever came off disk, so a state written before they existed reads
back with both rails open. `sampleState` in `tests/transfer.spec.js` had to gain them, because
that fixture is compared against a normalised export.

**The gaps live inside the rail tracks as padding, not as a grid `column-gap`.** A collapsed
track is 0px wide and a `column-gap` either side of it survives the collapse, which shifts the
reading column off centre by half a gap. Padding on the rail disappears with the rail.

**A collapsed rail is `visibility: hidden`, delayed to the end of the fade.** Opacity alone
leaves invisible links in the tab sequence and in the accessibility tree. `display: none` would
give the fade nothing to run on. The delay is zeroed under reduced motion along with every other
transition, so the rail simply goes.

**The bracket hotkeys ignore every field, not only text ones.** `js/render/layout.js` skips
`input`, `textarea`, `select` and anything contenteditable. The scale traveller's slider is a
range input, and losing a rail because the caret happened to be on a control is worse than a
hotkey that occasionally has to be clicked instead.

**The first cut of the shell shipped six faults, and four of them were one frame.** Catching the
collapse part way through showed the left rail's text re-wrapped to one and two characters a
line, bleeding straight through the heading beside it. That single frame is the choppy
animation, the missing depth, and the rapid click problem at once.

**A rail paints into an inner block of fixed width, not into the aside.** The aside is what the
track shrinks and what clips; the block never changes width, so the collapse is a clip rather
than a full text layout on every frame. Nothing else about the rail is transitioned any more:
padding went to a margin on that block, so a 0px track can close completely without a border-box
padding holding it open.

**The toggle no longer flushes the store.** `store.flush()` is a synchronous localStorage write,
and putting one in the middle of every collapse is what a rail worked quickly felt like. The
400ms debounce coalesces a burst, and the `pagehide` and `visibilitychange` handlers already in
`js/store.js` mean a tab closed straight after a toggle still keeps the choice.

**The shell cap is 1720, not the 1280 in the type scale.** 1280 is the cap on the reading column
alone. Keeping it once two rails sat either side left 320px of dead ground down each edge of a
1920 screen with the reading column squeezed to 684. The centre caps moved with it, to 900, 1040
and 1180.

**The rails are `--surface` because they are chrome.** They shared `--ground` with the screen at
first, which looks settled when nothing is moving and looks like a spill when something is. Same
face as the top bar, hairline on the inner edge.

**Each rail scrolls itself, on a thumb that is painted only on hover or focus.** One screen wants
one full scrollbar. `scrollbar-width: thin` keeps the gutter stable so nothing shifts when the
thumb appears.

**The shell has no maximum width, and that was the third attempt.** 1280 left 320px of dead
ground down each edge of a 1920 screen; 1720 left 100px and moved the problem rather than solving
it. Above 1024 the shell is the window, the rails are flush to its edges, and the reading column
is centred in what they leave. The cap that matters was always the one on the reading column.

**The top bar gave up its own max-width at the same time, for the same reason.** A bar centred on
a 1280 column with a 1920 window behind it is what made the wordmark look adrift from everything
under it. It now runs the full width on the rail's own padding, so the first character of the
wordmark and the first character of the index share a left edge.

**The rail gap moved from a margin on the inner block to padding inside it.** As a margin it sat
entirely on one side, so the index hugged the panel's other edge and the panel read as broken.
The rail widths in `css/tokens.css` are now the panel including its padding: 260 of panel is 220
of index.

**The toggles are grid items in the centre column, not children of the rail.** A control inside
the rail it works would leave with it. Placed in the centre column and pulled half its width
outward, each one rides the edge the track list is already moving, so it needs no animation of
its own and cannot desync from the collapse. The overhang is dropped once the rail is away, or
half the button hangs off the side of the window: that was a real fault, caught by measuring
rather than by looking.

**The rail hairline is an inset shadow rather than a border.** A border is part of the box, so a
collapsed 0px track still painted a 1px sliver and pushed the reading column over by it.

**Two type roles in the rails, and the split means something.** A unit takes the display face at
the reference size, the pairing `.map-unit__title` already uses. A destination takes the
monospace face at the chip size, the same as the top bar. The rails were set entirely in mono
before this, which is what made every row look like every other row.

**The rail's two type roles were 11px against 17px, which reads as a mistake rather than as a
distinction.** The face was doing the work already; the six pixel drop was just noise on top of
it. Destinations moved to the row size, so it is 13 against 17 and the two look like siblings.

**The mark set moved out of the rails into `js/render/glyphs.js`, and that was the whole point of
the exercise.** A design language that lives in one screen is that screen's habit. `tests/marks.spec.js`
greps the render modules for `createElementNS` so a second private copy of the table cannot
quietly appear.

**One CSS rule cost every finished unit its accent, and only a test caught it.** The rails carried
`.hylo-rail__link:not(.hylo-rail__link--place) .glyph { color: var(--rule) }`, which at three
classes out-specified `.glyph--done` at two. The fix was not more specificity: it was making
`unitMark` return `glyph--quiet` for untouched, so a state says what it is rather than being
inferred from the absence of a class, and deleting the rail's override entirely. No screen
restates a state colour now.

**The glossary has no marks, on purpose.** A mark carries a state and a definition has none, so a
hundred and thirty six identical tags would be decoration. It is broken up by grouping terms
under their initial and by a fixed symbol column instead. `tests/marks.spec.js` asserts every
screen carries at least one of the three patterns rather than asserting marks everywhere, which
would have been a test written to fit the code.

**The symbol column is a fixed width, not a minimum.** Half the terms carry no symbol, and a
`min-width` still let a long symbol push its own term over: 136 entries came back with three
different left edges. `kg/m3` is the longest symbol the course carries, so the slot is 6ch of the
monospace face and all 136 now share one edge.

**Today's summary needed baseline alignment once its figures gained bars.** A bar under a figure
makes that row taller than the term beside it, and a stretched grid left the two drifting apart
down the column.

