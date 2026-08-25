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

## Proposed, not built

Nothing yet.
