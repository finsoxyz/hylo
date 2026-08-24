# Gradation — build specification
23 August 2026

Exact values for the eight screens in Gradation Final. Two type families only: Newsreader for reading and display, Martian Mono for interface chrome and every measured value. No imperial value ever sits beside a metric one, on any screen, in any state. No em dashes in any string.

Screens: Gradation Final, options 4a to 4h. Earlier explorations, including the removed axis, are in Gradation Directions and Gradation Datum.

## 1. Colour tokens

| token | light | dark | used for |
| --- | --- | --- | --- |
| ground | #eaece9 | #14171a | page behind everything |
| surface | #fdfdfc | #1e2225 | task card, floating nav |
| hairline | #d3d7d2 | #2c3134 | borders, row rules |
| rule | #c9cfca | #3a4144 | section dividers |
| ink | #131816 | #f4f6f4 | headlines, values |
| ink-2 | #3c443f | #c0c7c3 | body copy |
| muted | #5a625e | #9aa39e | secondary text, unit suffix |
| label | #616965 | #a09889 | tracked uppercase labels |
| accent | #0b5650 | #5fbdaf | accent text, progress fill, active tick |
| accent-solid | #12433e | #16302d | primary button fill |
| accent-tint | #dfe7e5 | #1b2a29 | selected band, chosen chip |
| bar-track | #cfd5d0 | #333a3d | unfilled progress |
| on-accent | #f2f4f1 | #8fdccd | label on primary button |

Shadows. Light: card `0 18px 44px rgba(24,36,33,0.14)`, nav `0 10px 26px rgba(30,40,38,0.14)`, primary button `0 6px 16px rgba(18,67,62,0.28)`. Dark: card `0 20px 46px rgba(0,0,0,0.5)`, nav `0 12px 30px rgba(0,0,0,0.55)`, no button shadow. Dark mode is its own scheme, not an inversion: its surface sits above the ground by lightness, never by a border alone.

## 2. Type scale

| role | face | 1280 / 402 | weight, line, tracking |
| --- | --- | --- | --- |
| lesson headline | Newsreader | 58 / 38 | 300, 1.0, -0.025em |
| question, drill | Newsreader | 38 / 24 | 400, 1.15 / 1.2, 0 |
| question, review | Newsreader | 54 / 34 | 300, 1.06 / 1.1, -0.025em |
| correction statement | Newsreader | 62 / 36 | 300, 1.08, -0.025em |
| body | Newsreader | 19 / 16 | 400, 1.62 / 1.6, 0. max 54ch |
| readout value | Martian Mono | 58 / 34 | 500, 0.9, -0.04em, tabular |
| live dial value | Martian Mono | 34 / 40 | 500, 1.0, -0.03em, tabular |
| count, entry | Martian Mono | 92 / 68 | 500, 0.86, -0.05em, tabular |
| reference value | Martian Mono | 17 / 15 | 400, 1.3, 0 |
| row text | Martian Mono | 13 / 12 | 400, 1.5, 0 |
| chip, band label | Martian Mono | 11 / 10 | 400, 1.2, 0 |
| section label | Martian Mono | 10 / 9 | 400, 1.2, 0.22em, uppercase |
| nav, eyebrow | Martian Mono | 10 / 9 | 400, 1.2, 0.24em, uppercase |

Nothing below 9px renders anywhere. Every measured quantity is Martian Mono with `font-variant-numeric: tabular-nums`, including inside prose where a value appears alone. Unit suffixes are one third of their value's size, muted, tracked 0.1em.

## 3. Spacing, radii, borders

Scale, in px: 4, 6, 8, 10, 12, 16, 20, 22, 24, 26, 30, 34, 40, 46, 56, 80, 88, 96.

Page gutter 96 at 1280, 22 at 402. Section gap 40 at 1280, 24 at 402. Card padding 34 / 40 / 38 at 1280, 22 at 402. Row vertical padding 11 at 1280, 9 at 402.

Radii: 0 everywhere. The only rounded shapes in the product are the Dynamic Island and home indicator in mockups, which are device chrome, not UI.

Borders: 1px hairline for all containers and chips, 2px for a reference's left rule, 3px for the dial marker and the true-value mark, 4px height for a progress bar.

## 4. Component states

Focus ring, named once and used everywhere: 2px solid accent, 2px offset, no border-radius, drawn with outline so it never shifts layout. It is never removed, never replaced by a colour change alone, and appears on keyboard focus and on programmatic focus after a state change. Hit targets are 44px minimum at 402.

| state | range chip | dial | primary button | secondary button |
| --- | --- | --- | --- | --- |
| default | 1px hairline, muted label | ticks ink and hairline, marker 3px accent | accent-solid fill, on-accent label | 1px accent border, accent label |
| hover | border to accent, label to ink | nearest tick to accent, cursor col-resize | fill 6% darker light, 8% lighter dark | accent-tint background |
| focus | focus ring | focus ring on the track; arrows step, shift-arrows step by ten | focus ring | focus ring |
| active | accent-tint fill, accent border, ink label | marker follows pointer, value updates live | shadow removed, no translate | border 2px accent |
| disabled | hairline border, muted label at 60%, no pointer | ticks to hairline, marker to muted, no interaction | bar-track fill, muted label, no shadow | hairline border, muted label |

Lock in estimate is disabled until the learner has moved the dial at least once. Category bands use the chip states, one selection only. The correction panel has no interactive element except continue, and no way back to it.

## 5. Reduced motion

Under `prefers-reduced-motion: reduce`, each of these removes its animation rather than shortening it.

- Dial marker: normally eases to the released position over 160ms, becomes an instant jump.
- Live value: normally counts through intermediate figures, becomes a single instant substitution.
- Feedback readout and the how-far-off segment: normally fade and grow from the learner's mark to the true mark over 240ms, become fully drawn on first paint.
- Screen transitions: normally a 120ms cross-fade, become instant.
- Correction panel: normally fades in over 200ms, appears instantly.

Nothing in the product loops, pulses or moves without input, in either setting.

## 6. Contrast

Every text and interactive pairing in both modes meets AA for normal text, 4.5:1, at the sizes given above. The pairings sitting closest to the line, to re-check on any colour change:

Light. label #616965 on ground #eaece9, 4.9:1. muted #5a625e on surface #fdfdfc, 6.2:1. accent #0b5650 on accent-tint #dfe7e5, 5.9:1. on-accent #f2f4f1 on accent-solid #12433e, 8.7:1.

Dark. label #a09889 on surface #1e2225, 5.6:1. muted #9aa39e on ground #14171a, 6.7:1. accent #5fbdaf on accent-tint #1b2a29, 6.4:1. on-accent #8fdccd on #16302d, 7.9:1.

Non-text marks, hairline ticks and bar tracks, are decorative and carry no information alone: calibration state is carried by tick weight and by the count beside it, never by colour or lightness alone.

## 7. Breakpoints, 402 to 1280

One breakpoint, at 900px. Below it, everything is a single column.

What reflows. The two-column entry and first run collapse, unit progress moving below the due list. The drill's reference pair moves from a right column to full width under the body. The task card becomes a bottom-anchored surface with the question at its head and the action at its foot, and the range chips stretch to equal width. Feedback's readout keeps its three cells but drops to 34px values; the how-far-off segment moves below the sentence. The course map's three tiers stack, keeping their headers.

What drops. Session detail in the eyebrow, session 14 and the unit name, keeping only the shorter form. The due list shows three items and a count of the rest. Unit progress shows four rows and the rest is on the course map.

Nothing else is removed: no reference, no value and no state is hidden behind a gesture, a scroll edge or a disclosure at any width.
