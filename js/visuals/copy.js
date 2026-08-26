/* What text a drawing is allowed to show, and what it says to a screen reader.
 *
 * The `detail` field on a specification element was written to the person
 * drawing the picture, not to the learner. Some of it is the figure itself,
 * "0.25 m squared, 500 mm square", and some of it is staging, "drawn once,
 * dimensioned" or "indicated at the frame edge, not drawn". Setting all of it
 * on the drawing would put build instructions in front of the learner.
 *
 * So the rule is: a drawing shows the element's label and its figure, and a
 * detail becomes visible copy only when it survives `gloss`, which throws out
 * anything written in the language of staging and anything too long to sit
 * under a label. The whole detail is still read to a screen reader through the
 * desc element, where it does no harm and carries real content.
 *
 * The `note` field is never rendered anywhere. It is a message from one author
 * to another about what the drawing has to achieve.
 */

/* The vocabulary of staging. A detail carrying any of these is describing how
 * the picture is built rather than what it means. */
const STAGING_RE = new RegExp([
  'drawn', 'drawing', 'draw',
  'shown', 'shows', 'showing',
  'marked', 'marking',
  'dimensioned',
  'labelled', 'annotated', 'indicated', 'outlined',
  'hatched', 'shaded', 'stippled',
  'laid over', 'picked out', 'set once',
  'at true', 'to scale', 'for scale', 'proportions only',
  'across the top', 'along the bottom', 'at the frame', 'at the edge',
  'inside it', 'beside it', 'above it', 'below it',
  'leader line', 'leader lines',
  'this row', 'the row', 'a row of', 'rows of',
  'this drawing', 'the drawing', 'on the drawing',
].join('|'), 'i');

/* A clause that opens by naming a graphic primitive is describing the picture
 * even when it uses none of the staging verbs above: "a horizontal line at
 * exactly zero", "a spread of lines diverging upward", "a wedge widening
 * toward the right". The learner is looking at the line; they do not need to be
 * told that it is one. */
const GRAPHIC_RE = /^(?:a|an|the|one|two|three|four)\s+(?:\w+\s+){0,2}(?:lines?|spread of lines|curve|curves|bar|bars|wedge|point|arrow|arrows|frame|panel|panels|callout|tile|column|block|blocks|stipple|row|rows|inset)\b/i;

/* Two lines of small text under a label is the practical limit at the narrow
 * layout, and this is roughly what fits in them. */
const GLOSS_LIMIT = 96;

/**
 * A detail as visible copy, or null when it must not be shown.
 *
 * Most details are a piece of content followed by a piece of staging, joined
 * by a comma: "109.7 m by 48.8 m, 5351 m squared, laid over it, covering about
 * half". So the reading is taken clause by clause and stops at the first one
 * written in the language of staging, which keeps the half that names the
 * thing and drops the half that describes the picture.
 *
 * A detail that turns out to be only a figure is dropped as well: the figure is
 * already set in the monospace face beside the label, and repeating it as prose
 * would be the same number twice.
 */
export function gloss(detail) {
  if (typeof detail !== 'string') return null;

  const clauses = detail.trim().split(/,\s*/);
  const kept = [];
  for (const clause of clauses) {
    if (STAGING_RE.test(clause) || GRAPHIC_RE.test(clause)) break;
    kept.push(clause);
  }

  const text = kept.join(', ').replace(/[\s,;:]+$/, '');
  if (text === '' || text.length > GLOSS_LIMIT) return null;

  /* Nothing but a quantity, possibly two. */
  if (/^[-\d\s.,]*[a-zA-Z°µ²³/%]{0,6}[\s,]*$/.test(text)) return null;

  return text;
}

/**
 * What a screen reader hears.
 *
 * Built from the elements rather than from the note, because the note is
 * written as an instruction and "the drawing must make the gap visible" tells
 * a listener nothing about the gap. Every detail goes in, staging and all: at
 * this point it is the only description of the picture there is.
 */
export function describe(spec) {
  const parts = [];
  for (const element of spec.elements ?? []) {
    const label = String(element.label ?? '').trim();
    const detail = typeof element.detail === 'string' ? element.detail.trim() : '';
    if (label && detail) parts.push(`${label}: ${detail}`);
    else if (label) parts.push(label);
  }
  return parts.join('. ');
}

/**
 * The short name of a drawing, from its `visual` field.
 *
 * The names are written as "area.nested-squares", a unit and a slug. The unit
 * half is already the heading of the screen the drawing sits on, so only the
 * slug is used, with its hyphens opened out.
 */
export function titleFor(name) {
  const slug = String(name ?? '').split('.').pop() ?? '';
  const words = slug.replace(/-/g, ' ').trim();
  if (words === '') return 'Diagram';
  return words.charAt(0).toUpperCase() + words.slice(1);
}
