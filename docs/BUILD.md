# Hylo: build specification

> This document lives in the repository at `docs/BUILD.md`. It is the full specification, not
> a chat prompt. Sessions reference it by section rather than pasting it, and it can be
> re-read verbatim at any point after context compaction.
>
> The build runs in **slices, one session per step** in the build order at the end, each one
> planned before it is executed and committed before the next begins. Do not attempt the whole
> thing in one pass. Short project rules that must survive compaction live in `CLAUDE.md` at
> the repository root; content-authoring rules live in `.claude/rules/`. Where those and this
> document disagree, they win on rules and this document wins on substance.

---

## 1. The brief

Build a self-hosted, offline-capable web course that teaches an imperial-raised American to
**think natively in metric**, not to convert. The learner is a 17-year-old US high school
junior training toward a commercial aviation career. He already has intuition in imperial:
he knows 100 mph is fast without arithmetic. The course must install the same reflex for
metric.

The product is named **Hylo**, from the Greek *hyle*, matter. It was called Gradation until the v1.0 brand pass.

### The standard to hit

This must read as a course a knowledgeable person spent months building, comparable in depth
and seriousness to a well-made university-level online course. It must not read as generated
material. Section 12c defines what that means concretely and is not optional reading.

The test: a learner who has taken good online courses should not be able to tell this one was
machine-assembled. If any passage could have been produced by asking a model to "write a
lesson about the metric system," it is not finished.

### The single failure mode to design against

Almost every "learn metric" resource teaches conversion. It hands over `1 km ≈ 0.62 mi` and
the learner spends the rest of their life doing mental arithmetic, getting faster at
conversion while their actual intuition stays frozen. If this course ships and the learner
is still converting after forty lessons, it has failed, regardless of how polished it looks.

Every design decision below follows from that.

---

## 2. Evidence base

You do not need to re-derive these. They are load-bearing; do not "improve" past them.

**Bilingual lexical mediation (Kroll & Stewart, Revised Hierarchical Model).** Late second
language learners route L2 → L1 → concept. With proficiency, direct L2 → concept links
strengthen and mediation drops away. Critically, backward translation (L2 → L1) can be
performed *lexically, without semantic access at all*. Mapped onto this product: displaying
`2.4 m = 7.9 ft` lets the learner build a direct value-pair shortcut that bypasses the
concept entirely. The lexical link never disappears even at high proficiency, the goal is
not erasing imperial, it is making sure the **direct path is the one getting repetitions**.

**Error-contingent feedback (Pashler et al., vocabulary learning).** Supplying the correct
answer after an *incorrect* response increased final retention by 494%. Feedback after
*correct* responses made little difference either immediately or at a delay, regardless of
the learner's confidence. Feedback earns its keep on errors and is close to wasted on hits.

**Feedback timing.** Contested in the literature. Immediate feedback sustains motivation and
supports correction; delayed feedback creates reflective space and supports retention.
Resolution used here: immediate feedback *in metric*, deferred diagnostic *in imperial*.

**Benchmark strategy in measurement estimation (Joram et al.; Ruwisch et al.).** Estimation
skill requires two separate things: **benchmark knowledge** (measures of known objects) and
**estimation strategies** (ways to compare against benchmarks). Learners rarely deploy the
reference-point strategy spontaneously, it must be taught explicitly. Cross-country
comparison found learners taught to use reference-object knowledge *mentally* outperformed
those taught to estimate with body parts as non-standard units, on objects that could not be
touched.

**Consequence: anchors alone are insufficient.** The course must drill chunking,
subdivision, mental unit iteration, and personal referents as named, practiced skills.

---

## 3. Non-negotiable rules

1. **No conversion table exists anywhere in the application.** Not in a glossary, not in
   settings, not in a help page, not in a tooltip.
2. **Imperial equivalents are error-contingent.** They surface only when the learner's
   estimate is off by more than 25%, only once per anchor, and only while that unit is
   still marked learning. Correct and near-correct answers never see imperial.
3. **Imperial reveals are deferred to the end of a drill block**, never fired on submit.
   On submit the learner sees metric-only error feedback. This prevents value-pair formation
   while preserving the correction.
4. **Imperial reveals switch off permanently per unit** once that unit is marked done
   status. This is one-way; there is no toggle to bring them back.
5. **The aviation tier is exempt.** Feet, knots, and inches of mercury are the real operating
   environment in aviation. There they are taught as first-class content, not tolerated as
   crutches. The course must teach fluent movement between mixed units in that tier only.
6. **No loss-aversion mechanics.** Streaks may be displayed. Streaks may never be "lost,"
   guilt-tripped, or used to pressure a session. A missed day is not a failure state.
7. **Progress must survive a browser close, a device reboot, and a move to another machine.**

---

## 4. Architecture

**Stack:** vanilla HTML, CSS, and ES modules. No build step, no bundler, no framework.
Deployed to GitHub Pages as a static site. It must run correctly by opening `index.html`
from the filesystem *and* from a Pages URL.

Rationale: the course must outlive tooling churn, run offline, and be editable lesson by
lesson without a rebuild. A framework buys nothing here and costs portability.

```
/
├── index.html
├── manifest.webmanifest
├── sw.js                       service worker, cache-first, offline capable
├── css/
│   ├── tokens.css              design tokens only, no rules
│   ├── base.css                reset, typography, layout primitives
│   └── components.css          component styles
├── js/
│   ├── main.js                 bootstrap, routing
│   ├── store.js                persistence layer
│   ├── scheduler.js            spaced repetition
│   ├── estimator.js            estimation scoring engine
│   ├── render/                 one module per screen
│   └── components/             course-rail, scale-input, anchor-card, etc.
├── content/
│   ├── manifest.json           tier and unit index
│   ├── core/                   one JSON file per unit
│   ├── aviation/
│   └── extended/
├── tools/                      verification scripts, dev only, never shipped
├── tests/                      Playwright smoke tests, dev only
├── package.json                devDependencies only
└── README.md
```

Content is **data, not code**. A lesson must be editable by hand in JSON without touching a
single JS file. Validate content against a schema on load and fail loudly in the console
with the offending file and key.

### Development tooling versus the shipped site

These are two separate things and conflating them is a live risk.

**The shipped site has no build step.** No bundler, no transpiler, no framework, no `dist/`
directory. The files in the repository are the files served. Opening `index.html` from disk
must work.

**The repository does carry Node tooling for verification only.** A `package.json` with
`devDependencies`, a `tools/` directory of validation scripts, and Playwright smoke tests.
None of this is imported by the site, referenced from any HTML file, or deployed. It exists
so that the product rules in this document are machine-checkable rather than remembered.

The presence of `package.json` is **not** license to introduce Vite, webpack, esbuild, a
TypeScript compiler, or a CSS preprocessor. If a task seems to need one, it does not; say so
rather than adding it.

`npm run check` runs the content validator, the rules linter, and the smoke tests in
sequence, and exits non-zero if any fail. Run it after every change. Do not report a task
complete until it passes. If it fails, fix the code rather than the check.

### Path constraints

The site is deployed to a GitHub Pages **project** site, served from a subpath such as
`https://username.github.io/gradation/`, and must also work when opened directly from disk.

- **Every path must be relative.** `./css/tokens.css`, never `/css/tokens.css`. An absolute
  path resolves to the domain root and 404s on a project site.
- Register the service worker as `navigator.serviceWorker.register('./sw.js')` so its scope
  matches the subpath. An absolute registration silently fails and offline mode never works.
- No hardcoded origin anywhere. Derive any needed base path from `location`.
- Test both cases before calling the build done: `file://` from disk, and a subpath URL.

---

## 5. Persistence

Single versioned key in `localStorage`: `hylo.state.v1`, adopted from `gradation.state.v1` on first load after the rename. Write on every state-changing
interaction, debounced to 400ms. Never write on read.

```jsonc
{
  "version": 1,
  "createdAt": "2026-08-23T14:02:11Z",
  "lastSeenAt": "2026-08-23T14:31:02Z",
  "settings": { "mode": "auto", "dailyTargetMinutes": 10, "reducedMotion": false },
  "tiers": { "core": "active", "aviation": "active", "extended": "locked" },
  "units": {
    "length": {
      "status": "done",              // untouched | learning | done
      "doneAt": "2026-09-14T...",
      "imperialRevealsUsed": 7,
      "rollingAccuracy": [0.94, 0.88, 0.97, 0.91]   // last 12 drills, ratio scores
    }
  },
  "anchors": {
    "length.ceiling": {
      "introducedAt": "...",
      "ease": 2.4,                   // SM-2 style ease factor
      "intervalDays": 6,
      "dueAt": "...",
      "reps": 5,
      "lapses": 1,
      "imperialShown": true          // once true, never shown again for this anchor
    }
  },
  "strategies": { "chunking": { "taught": true, "reps": 9 } },
  "sessions": [ { "date": "2026-08-23", "minutes": 11, "drills": 14, "meanError": 0.12 } ],
  "fieldTasks": { "length.pace-calibration": { "completedAt": "...", "note": "..." } }
}
```

### Backup and transfer

Because `localStorage` is per-device and dies with a cache clear, ship a **Transfer panel**:

- **Export** writes the state object to a downloaded `.json` file named with the date.
- **Import** accepts that file, validates the version, and offers merge or replace.
- **Restore code** encodes state as base64 in a copyable text block for quick device moves
  without file handling. Warn if the code exceeds ~8000 characters and steer to file export.
- Auto-prompt an export every 14 days of active use, dismissible, never modal on launch.

Design the schema so it drops onto a server-backed store later with no rewrite. Keep all
reads and writes behind `store.js`; no module touches `localStorage` directly.

---

## 6. Content model

### Tiers

**Core, required.** Everything a metric-raised person uses without thinking.

| Unit | Covers |
|---|---|
| `length` | mm, cm, m, km |
| `mass` | g, kg, tonne |
| `volume` | mL, L |
| `temperature` | °C, including comfort and weather bands |
| `speed` | km/h, m/s |
| `area` | m², hectare, km² |
| `human-scale` | body height in cm, body mass in kg, personal referents |

**Aviation and weather, unlocks alongside core, not after it.**

| Unit | Covers |
|---|---|
| `altitude` | m, ft, flight levels, and why aviation is mixed |
| `airspeed` | knots against km/h and m/s |
| `pressure-atmos` | hPa, QNH, QFE, inHg, standard 1013.25 |
| `visibility` | m, km, RVR, cloud bases |
| `wind` | knots, m/s, km/h, crosswind components |
| `mass-balance` | kg, fuel by mass and volume, Jet A at ~0.8 kg/L |
| `metar` | reading a METAR and TAF fluently in native units |

**Extended, opt-in.** `energy` (J, kJ, kcal), `power` (W, kW), `pressure-general`
(kPa, bar), `force` (N), `density`, `scale-extremes` (µm, nm, Mm, AU).

### Lesson types

Each unit is a sequence of typed lessons. Every type has a distinct screen treatment.

**This course is not a drilling app.** Roughly half of all content must be teaching: prose
that explains, visuals that show, and interactives that let the learner play with a quantity
before being asked to estimate it. A unit that goes straight from a list of anchors into a
drill has failed, because the benchmark research is explicit that estimation strategies must
be taught and demonstrated rather than discovered.

- **`explain`**, the teaching segment. Several hundred words of real prose, broken into
  readable passages, each paired with a visual or an interactive. This is where the learner
  actually learns something: where a unit came from, how it relates to the ones around it,
  what varies and what does not, why the number is what it is. Minimum two per unit.
- **`anchor`**, introduces 3 to 5 reference objects with their metric values. Never more than
  five. Each anchor gets a sentence on why it is reliable and where it varies.
- **`strategy`**, teaches one named estimation technique: chunking, subdivision, unit
  iteration, personal referent, or bracketing. Must include a fully worked example showing
  the mental steps, not a description of the technique. "This hallway. A doorway is 2 m tall.
  Laid end to end, the hallway is about four doorways. So 8 m."
- **`explore`**, an unscored interactive with no right answer and no effect on scheduling.
  The learner manipulates something and watches the quantity change. Play, not assessment.
- **`drill`**, estimation practice. See section 7.
- **`band`**, categorical judgment rather than numeric. "Is 14 °C jacket weather?" Builds the
  qualitative layer that numeric drills miss and that native speakers actually run on.
- **`field`**, an offline task performed in the real world, self-reported on return.
  "Pace out your bedroom, then measure it." These are what convert knowledge into reflex.
- **`review`**, mixed retrieval across anchors already marked done, scheduler-driven.

### Unit zero: the foundation

Before any unit, a short foundation sequence the learner works through once. `explain` and
`explore` only, with no drills and no scheduling.

It covers what the base units are and what they were originally pegged to; how the prefixes
work as a single decimal ladder from milli to kilo; why a metric quantity needs no conversion
*within* the system, which is the property that makes intuition possible at all; and how to
use this course, including why it will not show imperial equivalents.

This is the answer to "there needs to be a foundation." Do not skip it and do not compress it
into a paragraph.

### Teaching visuals

Every `explain` segment carries a visual. Build these as inline SVG using the design tokens,
never as images. They are illustrative, not decorative, and each must convey something the
prose cannot:

- **length**, a comparison strip at true relative scale: hand span, doorway, sedan, track lap
- **prefixes**, the decimal ladder, the same quantity written at each step
- **mass**, nested reference masses from a coin to a person to a car
- **volume**, containers at true relative volume, from mL to a bathtub
- **temperature**, the band spectrum from freezing to boiling with what each range feels like
- **speed**, one scale with walking, running, cycling, town and highway marked
- **area**, nested squares from a paving slab to a room to a hectare
- **altitude**, a vertical section from ground through cloud bases to cruise and tropopause
- **pressure**, a scale from a deep low to a strong high with typical weather at each
- **wind**, the same speed in knots, m/s and km/h against observable effects

### Interactive explorations

Five, each unscored and reachable at any time from the unit page:

1. **Scale traveller.** Continuous zoom from 1 mm to 100 km, objects appearing at true size
   as the learner passes them. This is the exploratory version of the axis idea that was cut
   from the interface chrome. It works as a thing you go to and play with, and failed as a
   thing that sat on every screen.
2. **Temperature scrubber.** Drag from minus 10 to 45 °C. Each value shows what it feels
   like, what you would wear, and where it occurs.
3. **Prefix ladder.** Pick a base unit and a prefix, see the resulting quantity with a real
   example of something that size.
4. **Chunking demonstrator.** Watch a length be subdivided repeatedly against a chosen
   anchor, showing the mental operation the `strategy` lesson describes.
5. **Sandbox.** Free estimation practice with feedback but no scoring and no effect on the
   scheduler. For reps without consequence.

### Anchor content standards

Anchors must be things the learner encounters, not textbook abstractions. Use his world:
Florida, aviation, a school campus, a car, a bedroom. Verified anchor set for `length`:

```
doorway height 2 m        US interior door is 80 in = 2.03 m
kitchen counter 90 cm     the reliable sub-metre anchor
ceiling 2.4 m             8 ft = 2.44 m, near-universal in US homes
sedan length 4.7 m        Civic 4.68, Corolla 4.63, Camry 4.89
storey 3 m                floor to floor with 8 ft ceilings
football field 91 m       goal line to goal line; 109.7 m including end zones
running track lap 400 m
cruise altitude 10.5 km   FL350 = 10 668 m
marathon 42.2 km
```

Do **not** use "doorway width = 1 m." A US interior door is 30 in, which is 76 cm, and even
metric-standard doors run 700–900 mm. It is a widely repeated anchor and it is wrong; it
would install a 25% error at the exact place the learner most needs precision.

Do **not** use "city block." Block length varies from about 80 m to 270 m depending on the
city and the axis. An anchor that varies by a factor of three is not an anchor.

Where an anchor depends on the learner's own body, stride length above all, it must be
introduced as a `field` task that he *measures*, not as a value the course asserts. A
comfortable adult walking step is around 75 cm; a deliberate long stride is around a metre.
The difference is large enough that the course must have him calibrate his own rather than
inherit an average.

For `temperature`, teach the band structure, not the scale: 0 freezing, 4 refrigerator,
10 jacket, 20 room, 25 pleasant, 30 hot, 33–35 a Florida August afternoon, 37 body,
40 dangerous, 100 boiling. Present 37 as the conventional reference, not a precise figure.
Modern estimates of mean human body temperature sit nearer 36.6 °C.

For `area`, a US parking space is about 15 m² (9 × 18 ft), not 12.5. A hectare is exactly
100 × 100 m.

Write every anchor so it can be *checked against the learner's own body or environment*.
An anchor he cannot verify is a fact, not an anchor.

### Every anchor carries a source

Each anchor object in the content schema has a required `source` field naming where the
figure came from, specifically enough that it can be re-checked. "US residential construction
standard, 80 in door height" is a source. "Commonly cited" is not.

If a figure cannot be sourced to something better than common repetition, mark it
`source: "UNVERIFIED"` and surface it in a list at the end of the work rather than quietly
guessing a number. Unverified anchors do not ship. The content validator enforces the field's
presence; only a human can enforce that it is true.

This exists because the doorway error above survived several rounds of review before anyone
checked it, and that class of mistake is the one this course can least afford.

---

## 7. The estimation engine

The heart of the product. `estimator.js`.

### Scoring

Score on **log ratio**, not percentage error, magnitude intuition is multiplicative, and a
percentage penalises overestimates and underestimates asymmetrically.

```js
const err = Math.abs(Math.log(guess / actual));
// err < 0.10  → on target   (within ~10%)
// err < 0.22  → close        (within ~25%)
// err >= 0.22 → off
```

### The control

Two stages, not one. **Range first, then value.** The learner picks an order of magnitude
from a small set of chips (cm, 1 to 10 m, 10 to 100 m, km), then dials a value within it on
a gradated scale. The live value renders in the monospace face directly above its marker.

This is not a stylistic choice. Anchors in this course span roughly six orders of magnitude,
from a centimetre to twelve kilometres, and no single linear control can represent that
honestly. It also produces a better diagnosis: getting the range right and the value wrong
is a different failure from being out by a factor of ten, and the engine must score and
report them differently.

### References, not lists

Each question displays exactly **two** reference anchors that straddle the expected answer:
one smaller, one larger. "Wider than a ceiling at 2.4 m, narrower than a sedan at 4.7 m."

Never show a scannable list of five. The benchmark research is specific that the skill being
trained is comparison against relevant reference points, and a list invites scanning instead
of bracketing. Two references also fit at 402px without truncation or horizontal scroll.

### The loop

1. Present a prompt with no unit hint beyond the axis label.
2. Learner picks a range, dials a value, and commits.
3. **Immediately**, in metric only: the true value, the learner's value, and the direction
   and size of the miss in plain language. "You said 3 m. It's 4.8, so you were 38% under."
   Show the miss visually as a short segment with the two values marked and the gap between
   them. Local to those two values only, never a course-wide axis.
4. No imperial. No conversion. Next item.
5. At the **end of the drill block**, if any item scored `off` *and* that anchor has not yet
   had `imperialShown` set *and* the unit is not yet done: show a single correction panel.
   It names the process error and points at the strategy, and **never states an imperial
   figure**: *"You reached for a familiar figure and translated it. The room is 4.8 m. Start
   from the ceiling next time. It's 2.4, and the room is about two ceilings wide."*

   An earlier draft of this spec had the panel name the imperial value the learner had
   evidently been thinking in. That was wrong: "you landed on 10 ft and called it 3 m" hands
   over exactly the value pair the whole rule exists to prevent, because 10 ft *is* roughly
   3 m. Naming the reasoning without the number does the same diagnostic work and is more
   useful, because it says what to do instead.

   Set `imperialShown` for that anchor. The panel never appears again for it and cannot be
   revisited.
6. Empty or invalid input blocks submission with inline error text; it never auto-advances.

### Calibration

A unit is marked `done` when the rolling mean of its last 12 drill scores is under 0.12
log-ratio error **and** at least three separate sessions are represented. Single-session
mastery is not mastery. On calibration, disable imperial reveals for that unit permanently
and mark it on the rail.

---

## 8. Scheduler

`scheduler.js`. SM-2 with modifications for continuous rather than binary grading.

- Map log-ratio error onto a 0–5 quality grade: `q = clamp(5 - err * 12, 0, 5)`.
  The coefficient is load-bearing. At 12, the lapse boundary (`q < 3`) falls at about 17%
  error, just outside the `close` band. Do not raise it: at 18 the boundary lands at 11%,
  *inside* `close`, and a learner who is reliably within 15% gets reset to a one-day interval
  forever and never advances. This was a real bug in an earlier draft of this spec.
- Standard SM-2 ease update, floor the ease factor at 1.3.
- Intervals in days: 1, 3, then `interval * ease`. This is a deliberate deviation from
  canonical SM-2, which uses 1, 6. Estimation calibration is a motor-like skill rather than
  recall of a fact, and benefits from an extra early repetition; 6 days is too long a first
  gap for an anchor the learner has physically measured once.
- A `lapse` (grade under 3) resets interval to 1 and drops ease by 0.2.
- **Interleave across units.** Do not block by unit, mixed retrieval is the point.
- Cap any single session at 60% new material; the rest is due review. If the due queue is
  empty, fill with the least-recently-tested anchors already marked done rather than rushing new
  content.

---

## 9. Session architecture

The learner intends to practice daily and will sometimes miss. Build for that.

**Daily session, target 10 minutes, hard cap 14.**

```
1. Calibration warm-up      3 due anchors, no new material          ~2 min
2. New ground               one anchor, strategy, or band lesson    ~4 min
3. Drill block              8–12 items, interleaved                 ~4 min
4. Close                    deferred diagnostics, then a field task if one is due
```

**Weekly field session, 30–45 minutes, offered but never required.** Assembled *from the
week the learner actually had*, not from separate content he must find time for. It pulls
his weakest units, the field tasks he skipped, and a mixed-unit challenge. If he did nothing
that week, it degrades gracefully into a normal long session.

The session must be **interruptible**. State is written continuously; closing the tab
mid-drill and returning resumes at the same item.

---

## 10. Design direction

### Where the design comes from

The visual language is settled and arrives from Claude Design as an exported spec. Do not
invent an alternative. What follows is the reasoning behind it, so that decisions this
document doesn't cover get made in the right spirit.

The direction is quiet and editorial: a light warm-neutral ground with a deep near-black
counterpart, a high-contrast display serif for headlines and questions, a humanist serif for
body prose, and monospace for every measured value and every piece of interface chrome. One
teal accent, used sparingly. No cards on the reading surface; a single raised surface carries
the task, and that surface is the focal object of the screen.

**Measured values always render in the monospace face.** This is the rule that makes
quantities read as instrument output rather than prose, and it applies without exception:
reference anchors, the live estimate, true values, error figures.

### There is no course-wide axis

Earlier drafts of this product had a full-scale line running from 1 cm to 12 km on every
screen, showing every anchor as a tick. **It was cut.** Do not reintroduce it, do not build a
smaller version of it, and do not add a "scale overview" anywhere. It was unreadable, it
crowded every layout it appeared in, and it required a legend to be understood.

What replaced it: two bracketing references per question, and a short local segment on the
feedback screen showing only the learner's value and the true value.

### Progress display

Ordinary and unclever. A plain bar or a simple count, on the unit list and as a position
within the session. Nothing that needs a legend. If a progress element requires explanation,
it is wrong.

### Attention

The focal point of a drill screen is the **task**, not the lesson statement. The lesson
statement is read once; the question and the control are what the learner returns to for
months. Size, placement and surface elevation must all reflect that. Reference anchors sit in
the primary column, never in a right-hand rail, where eye-tracking research consistently
finds content is skipped.

Every screen needs more room than feels necessary, particularly at 402px. Crowding was the
single most persistent problem across design iterations. When in doubt, remove an element
rather than tighten the spacing.

### Rules

- Sentence case everywhere. No title case, no all caps in the words themselves; wide
  monospace tracking carries that role instead.
- No gradients, no drop shadows beyond the single task surface, no glow, no blur.
- Motion is restrained. Respect `prefers-reduced-motion` by making transitions instant state
  changes, not shortened animations.
- Responsive down to 380px, and verified at 402px with the phone safe areas reserved.
- Visible keyboard focus on every interactive element. The range chips are arrow-navigable
  and the value dial takes a coarse and a fine step (arrow, shift-arrow).

### Palette and type

These arrive from the Claude Design hand-off as exact values: every colour as a named hex for
both modes, the type scale with sizes, weights, line heights and letter spacing per role, plus
spacing scale, radii and border widths. Put them in `tokens.css` verbatim and never hardcode
a colour outside that file.

If the hand-off is missing a value you need, derive it from the nearest neighbour in the
scale rather than inventing a new one, and record the derivation in `NOTES.md`.

### Language rules

These apply to every string in the product and to every line of lesson content.

**No em dashes. Anywhere.** Not in headlines, labels, eyebrows, feedback copy, or lesson
prose. Use full stops, commas, colons, or restructure the sentence. This is the single most
common tell of machine-written text and the product should not carry it.

**Plain words over thematic ones.** The vocabulary must mean exactly what it says. A unit is
`done`, not `calibrated`. The magnitude selector picks a `range`, not an `order`. The learner
answers a `question`, not a `prompt`. There is no `datum`. If a term sounds like it implies
machinery behind it, replace it with the ordinary word.

**Feedback is factual.** "You said 3 m. It's 4.8, so you were 38% under." Not "about 38%
low," not "nice try," not "so close." No exclamation marks anywhere in system copy. No
"simply," "just," or "easy." The interface never congratulates and never apologises.

### Copy voice

Plain, direct, never congratulatory. "You were 40% low", not "Nice try!" Errors state what
happened and what to do. Empty states invite action. No exclamation marks in system copy. No
"simply," "just," or "easy." The interface never apologises and never celebrates.

---

## 11. Screens

- **Today**, the landing screen. What is due, the day's session, and the rail showing
  overall calibration. One primary action: begin.
- **Session**, the running lesson and drill flow. Minimal chrome, no navigation, escapable.
- **Rail**, full course map. Every tier, unit, and anchor on a single continuous scale.
  This is the screen that should make someone want to use the product.
- **Unit detail**, anchors, calibration history, accuracy sparkline, field tasks.
- **Transfer**, export, import, restore code, and a plain explanation of where data lives.
- **Settings**, mode, daily target, reduced motion, tier opt-in, reset.

Above 1024px every screen but the session sits in the three column shell described in
docs/DESIGN.md section 7a: a module index on the left, the screen in the middle, and a
deck of references on the right. Both rails are collapsible and neither holds anything
that is not already on one of the screens above, so the screens themselves are unchanged
by it. `js/render/layout.js` owns the state of that grid and `js/render/rails.js` paints it.

---

## 12. Content authoring

Write the full content set. Do not stub it, do not leave `TODO`, do not generate three
lessons and describe the rest. The course is not the engine; the course is the content.

Minimums, per unit: at least **two `explain` segments** with their visuals, **one `strategy`
lesson** with a worked example, **one `band` lesson**, **two `field` tasks**, and enough
`anchor` and `drill` content to cover the unit's references.

Across the course: **core tier 20 units of work across 7 units, minimum 45 lessons**;
**aviation 7 units, minimum 30 lessons**; **extended 6 units, minimum 20 lessons**; plus the
foundation sequence and all five interactive explorations. Twenty units in total, not ten.

**Teaching content must be at least half the total.** If you finish and the course is mostly
drills with short preambles, it is wrong, regardless of how many lessons exist. Count the
`explain`, `strategy` and `explore` content against the `drill` and `review` content before
declaring the tier complete.

Every prose passage must pass this test: *would a person raised metric recognise this as how
they actually think?* If the sentence contains an imperial number, a conversion factor, or
the phrase "which is about," rewrite it.

Accuracy is not optional. Verify every stated value. Aviation figures especially, ISA
standard pressure is 1013.25 hPa, ISA sea level temperature is 15 °C, the standard lapse rate
is 6.5 °C per km (roughly 2 °C per 1000 ft) up to the 11 km tropopause, and one knot is
exactly 1.852 km/h by definition.

Jet A is about 0.804 kg/L at 15 °C, but it ranges roughly 0.775–0.840 kg/L with temperature.
Teach the variability rather than the point value, mass and balance is precisely a context
where treating a nominal density as fixed is the error being trained against.

A wrong anchor installs a wrong intuition and is worse than no lesson. Where a commonly
repeated anchor is wrong (see the doorway note in section 6), say so in the lesson. The
learner is training a reflex; a corrected misconception sticks better than an uncontested
fact.

---

## 12b. The design hand-off

The visual language for this product was worked out in Claude Design across several rounds
and arrives with this prompt as an exported specification plus rendered screens: entry, drill
first-encounter, drill review, feedback, the correction panel, a category question, first run,
and the course map, each in both modes at 1280 and 402.

Treat that specification as authoritative for anything visual. Where it and this document
disagree on a colour, a size or a spacing value, the specification wins. Where they disagree
on behaviour, product rules or content, this document wins.

Two constraints on the hand-off. Reduce the exported system to the token file rather than
scattering values through components. And nothing from the design tool is permitted to
introduce imperial equivalents into any screen, however natural it looked in a mockup.

Several earlier design directions were explored and rejected: an engraved altitude rail, a
banded levelling staff, a ruled field-book grid, and a course-wide measurement axis. If you
find yourself reaching for any of those, they were tried and cut for good reasons.

---

## 12c. Depth and voice

This section is the difference between a course and a generated artifact. Read it before
writing a single word of content.

### The bar

Every unit must contain something the learner could not have found by asking a chatbot a
question. Provenance, history, the reason a standard is what it is, where a figure is
contested, what practitioners actually do rather than what the textbook says. If a passage
only restates a definition, it is filler and it does not ship.

Some of what belongs in this course, as calibration for the depth expected: the metre was
originally defined as one ten-millionth of the distance from the equator to the North Pole
along the meridian through Paris, and the survey that established it was slightly wrong, so
the original metre bar was short by about 0.2 mm; the kilogram was the last SI unit defined by
a physical artifact, and that artifact drifted measurably against its own copies before the
2019 redefinition against Planck's constant; the United States has legally defined the inch as
exactly 25.4 mm since 1959, meaning American measurements are already metric underneath;
aviation runs on a genuinely mixed system for historical and safety-of-standardisation
reasons, and Russia and China use metres for altitude while most of the world uses feet.

That is the register. Specific, sourced, occasionally surprising, and honest about mess.

### Structural elements a serious course has

Every unit carries these, and they are content, not chrome:

- **Learning objectives**, stated at the top, two to four, specific and checkable. Not "you
  will understand length" but "you will be able to judge a room's dimensions to within 15%
  without measuring."
- **Estimated time**, honest, per lesson.
- **A closing summary** restating what was established, written to be re-read months later
  rather than to congratulate.
- **Further reading**, real sources, named and specific. Not padding.

The course as a whole carries a **syllabus page** listing every tier and unit with its
objectives, and a **glossary** of every term and unit symbol introduced.

### Voice

Write as one knowledgeable person addressing one learner. That means:

- **Vary sentence length deliberately.** Machine prose settles into a metronome of similar
  medium-length sentences. Real writing has short ones. Then occasionally a longer sentence
  that carries a qualification, a dependent clause, and a turn the reader has to follow.
- **Have a position.** Say when a common anchor is bad, when a convention is an accident,
  when something is more confusing than it needs to be. A course with no opinions reads as
  machine-assembled because it is the thing machines produce by default.
- **Admit uncertainty precisely.** "Sources differ on this; the range is 0.775 to 0.840."
  Not uniform confidence across every claim regardless of how well established it is.
- **Use concrete second person.** The learner's own room, car, body, airport.

### Banned constructions

These are the tells. None of them appear anywhere in the product.

- Opening a lesson with "In this lesson, we'll explore" or any variant. Start with the
  substance.
- "Let's dive in", "let's take a look", "buckle up", "you might be wondering".
- "It's important to note that", "it's worth noting", "keep in mind that". If it matters,
  state it. If it does not, cut it.
- "Not just X, but Y." Also "not only X but also Y."
- "Whether you're a X or a Y" openings.
- Rhetorical questions used as transitions.
- Tricolons as a default rhythm. Three parallel items are fine when there are genuinely three
  things, and a tell when the third is padding.
- Every paragraph the same length. Every section the same shape.
- Summarising a section immediately after writing it.
- Em dashes, already banned in section 10, and worth repeating here because content is where
  they creep back in.

### The test

Before a unit ships, read it against this question: *would a person who takes good online
courses be able to tell this was machine-written?* If any passage would give it away, rewrite
that passage. Write fewer units to a higher standard rather than filling the count.

---

## 13. Build order

0. **Verification tooling, before anything else.** `package.json`, the content validator, the
   rules linter, and the Playwright smoke tests. The site does not exist yet, so write them
   to report "no content found" and skip rather than crash. Nothing in this step touches the
   course. This step exists because every rule in this document is otherwise something a
   model has to remember, and `npm run check` turns them into a loop that cannot be exited
   while violating them.
1. **Tokens, base styles, and the task surface.** Import the design specification into
   `tokens.css` first, then build the drill screen's raised task surface and the reference
   pair. Screenshot at 402 and 1280 in both modes and compare against the hand-off renders
   before moving on.
2. **The two-stage estimate control.** Range chips, then the value dial with the monospace
   readout above its marker. Keyboard operable with coarse and fine steps, touch-friendly,
   accessible, and correct at 402px.
3. **`store.js` and the state schema**, with export, import, and restore code working end to
   end before any content exists. Test a full round trip.
4. **`estimator.js`** with the log-ratio scoring and the deferred diagnostic queue.
5. **`scheduler.js`** with SM-2 and interleaving.
6. **Session flow** end to end using two hand-written sample units.
7. **All remaining screens.**
8. **The foundation sequence and the five interactive explorations.** Build these before the
   bulk content, not after. They are the most complex components in the product and the
   easiest to skip when the finish line is in sight.
9. **The teaching visuals**, one SVG per `explain` segment, built against the tokens.
10. **Full content authoring** for all three tiers, teaching content first, drills second.
11. **Service worker, offline, manifest.**
12. **Pass over accessibility, reduced motion, keyboard, and 380px.**
13. **`README.md`** covering local run, Pages deploy, and, most importantly, how to add or
    edit a lesson by hand.

Commit at each numbered step with a real message.

---

## 14. Acceptance criteria

The build is done when every one of these is true.

- [ ] Opening `index.html` directly from disk works with no server.
- [ ] Progress survives a browser restart, and an exported file restores cleanly on a
      different machine.
- [ ] No conversion table exists anywhere in the codebase or content.
- [ ] An imperial equivalent cannot be made to appear for a correct or near-correct estimate,
      by any sequence of interactions.
- [ ] An imperial equivalent never appears for a unit marked done.
- [ ] Imperial appears at most once per anchor, ever.
- [ ] The entire course is navigable and completable by keyboard alone.
- [ ] With `prefers-reduced-motion: reduce`, no animation plays at any point.
- [ ] Every screen is usable at 380px width.
- [ ] The full content set is written, with no placeholder text.
- [ ] Every numeric value in the content has been verified.
- [ ] A missed day produces no negative or pressuring copy anywhere in the interface.
- [ ] No em dash appears in any string, label, or line of lesson content.
- [ ] No user-facing string uses "calibrated", "datum", "prompt" as a noun for a question, or
      "order" for the range selector.
- [ ] No course-wide measurement axis exists on any screen.
- [ ] Every question shows exactly two bracketing references, never a list.
- [ ] Every measured value renders in the monospace face.
- [ ] The foundation sequence exists and covers base units, prefixes and course orientation.
- [ ] Every unit has at least two `explain` segments, each with its own visual.
- [ ] All five interactive explorations are built and reachable from their unit pages.
- [ ] Teaching content is at least half the total, counted against drill content.
- [ ] No imperial figure appears in the correction panel or anywhere else in the product.
- [ ] The course map renders correctly with all twenty units, not a subset.
- [ ] `npm run check` passes, and nothing under `tools/`, `tests/`, or `node_modules/` is
      referenced by any shipped file.
- [ ] No bundler, transpiler, preprocessor, or `dist/` directory exists in the repository.
- [ ] Every anchor has a `source` field and none reads "UNVERIFIED".
- [ ] Every unit states learning objectives, an honest time estimate, a closing summary, and
      real further reading.
- [ ] A syllabus page and a glossary exist and are complete.
- [ ] No banned construction from section 12c appears anywhere in the content.
- [ ] Every unit contains at least one piece of provenance, history, or practitioner detail
      that a definition lookup would not surface.

---

## 15. Working notes

Keep a `NOTES.md` as you build. Record design decisions you rejected and why, so a later
pass does not relitigate them. If you find yourself about to add a feature not described
here, write it in `NOTES.md` under "proposed" rather than building it.

Two habits worth holding to. First, screenshot the rail and the session screen at each
milestone and critique them honestly against the palette and type scale above, a picture
catches drift that reading code does not. Second, before you call any screen finished, remove
one element from it.
