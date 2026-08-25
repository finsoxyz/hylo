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

## Step 5: scheduler.js and SM-2

**A lapse costs a flat 0.2, not the SM-2 polynomial.** Section 8 gives both a general "standard
SM-2 ease update" and a lapse specific "drops ease by 0.2", and the two disagree about what
happens under a grade of 3. Read here as a general rule with an override: a pass takes the
polynomial, a lapse takes the flat drop. Canonical SM-2 would charge 0.32 at a grade of 2 and
0.54 at a grade of 0, the latter nearly three times the figure section 8 actually names. The
cost of this reading is a small discontinuity at the boundary, where the polynomial would have
charged 0.14 and the lapse branch charges 0.2. Agreed with the repository owner before the
module was written.

**The grade stays continuous.** Canonical SM-2 takes a whole number because a human presses one
of six buttons. Here the estimator has already measured the miss far more finely than a sixth
of the scale, and rounding would throw that away for nothing: the ease polynomial is well
defined on a real grade and nothing downstream wants the integer.

**`lastReviewedAt` is new, and additive.** Section 8's fallback queue wants the least recently
tested anchors already marked done, and the section 5 sketch carries nowhere to record when an
anchor was last seen. Rather than reshape an existing field, which would owe a migration under
CLAUDE.md rule 6, it sits beside `ease`, `intervalDays` and the rest. Same move as
`rollingSessions` at step 4, and for the same reason. `store.js` was not touched: it does not
police the inside of an anchor record.

**The interval multiplication uses the ease this answer just produced**, as canonical SM-2 does,
and rounds to whole days. A gap of 3.7 days would walk the session away from the hour the
learner practises at, a little further every repetition.

**Interleaving takes from the fullest unit each time, not by plain rotation.** A rotation empties
the small units first and leaves the largest one clumped at the tail, which is the blocked by
unit layout section 8 rules out, arriving by the back door at the end of every session. Taking
from the bucket with the most left spreads it. Two neighbours share a unit only when no other
unit has anything to give.

**The 60% cap binds even when nothing is due.** Section 8 says to fill an empty due queue from
the least recently tested done anchors "rather than rushing new content", so the shortfall is
taken from those anchors and not by lifting the new material cap. Read the other way, a learner
with an empty queue would be handed a session of nothing but new anchors, which is the case the
sentence exists to prevent.

**Two test expectations were wrong on the first run, and the module was right both times.**
`3 - Number.EPSILON` is exactly 3, since EPSILON is the gap at 1 and the gap at 3 is twice it,
so the test meant to sit a hair under the lapse boundary was sitting on it. And a five item
session allows three new, not two: floor(5 * 0.6) is 3, which is the 60% line exactly and
inside a cap that reads as "no more than". The float hazard the second one suggested was
checked and is not real: `Math.floor(n * 0.6)` agrees with `Math.floor(n * 6 / 10)` for every
integer to 100000, so no tolerance was added.

## Step 5a: the test runner, two step 0 fixes

Both agreed with the repository owner before the edit. Neither is a step 5 file and neither
changes anything the site ships.

**The browser specs could not launch at all, and nobody had noticed.** `package-lock.json`
resolves `@playwright/test` to 1.62.1, which pins chromium build 1234. An environment that
pre-installs browsers into `PLAYWRIGHT_BROWSERS_PATH` may hold a different build, 1194 in the
case at hand, and `npx playwright install` is refused there by the network policy. Every page
test then fails on "executable doesn't exist" with no way to fetch the right one.

`playwright.config.js` now looks for the newest chromium actually present and points
`executablePath` at it. The literal path was deliberately not hardcoded: it would be wrong on
every other machine. The search returns nothing whenever `PLAYWRIGHT_BROWSERS_PATH` is unset,
which is the ordinary case on a development machine, so the config is unchanged there and
Playwright uses the browser it manages itself. `GRADATION_CHROMIUM` overrides the search, and a
path that does not exist falls back rather than failing. All three cases were checked.

**The favicon 404 was a real bug waiting for step 6, not an artifact.** With the browser
launching, `transfer.spec.js` failed on the panel logging a console error: a 404 for
`favicon.ico`. The site declares no icon, so the browser asks for one by itself, and it asks at
the origin root rather than under the `/gradation/` subpath, which is why the first attempt at a
fix sat in the wrong branch of `tools/serve.mjs` and did nothing. `smoke.spec.js` carries the
identical "no console errors" assertion against `index.html`, currently skipped because the
session flow does not exist yet, so the same failure was going to land on step 6 the moment that
gate opened.

`tools/serve.mjs` now answers 204 for a favicon request at either location while no
`favicon.ico` exists, which is what a host with no icon should say. It fires only when the file
is absent, so a real icon added later is served normally. The alternative, filtering the request
out of the assertion in the spec, was rejected: it would have taught the specs to ignore a class
of console error rather than fixing the thing producing it. Whether the site should ship a
favicon at all is a product question for a later step, and this does not settle it.

With both in place `npm run check` passes: content, rules, and 139 tests, with the three smoke
specs still skipping themselves pending step 6.

## Proposed, not built


Nothing yet.
