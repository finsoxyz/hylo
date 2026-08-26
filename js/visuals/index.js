/* The teaching visuals.
 *
 * BUILD.md section 6: every `explain` segment carries a visual, built as
 * inline SVG against the design tokens, never as an image. Section 14 makes it
 * an acceptance criterion that every unit has two of them.
 *
 * `renderVisual` is the whole public surface. Hand it a lesson, get back a
 * figure or null. It never throws: a drawing that cannot be built returns null
 * and the reading screen carries on without it, because a broken picture must
 * not be able to take a lesson down.
 *
 * The specification says what the drawing must convey, not how to draw it.
 * `registry.js` maps its `kind` to one of nine families, `quantity.js` reads
 * the figures out of it, and the family lays them out, at true relative scale
 * when the figures allow and evenly when they do not.
 */

import { el } from '../render/dom.js';
import { lookup } from './registry.js';
import { describe, gloss, titleFor } from './copy.js';
import { displayReading, parseAll, parseQuantity, quantityOf, rangeOf, sharedDimension } from './quantity.js';
import { layoutFor } from './svg.js';

import { draw as drawScale } from './families/scale.js';
import { draw as drawLadder } from './families/ladder.js';
import { draw as drawNesting } from './families/nesting.js';
import { draw as drawPanels } from './families/panels.js';
import { draw as drawFlow } from './families/flow.js';
import { draw as drawBars } from './families/bars.js';
import { draw as drawPlot } from './families/plot.js';
import { draw as drawTimeline } from './families/timeline.js';
import { draw as drawInstrument } from './families/instrument.js';

const DRAW = {
  scale: drawScale,
  ladder: drawLadder,
  nesting: drawNesting,
  panels: drawPanels,
  flow: drawFlow,
  bars: drawBars,
  plot: drawPlot,
  timeline: drawTimeline,
  instrument: drawInstrument,
};

/* The same breakpoint as tokens.css. A drawing built for the narrow column
 * cannot simply be scaled up to the wide one: the type would grow with it. */
const WIDE = '(min-width: 900px)';

/** One element of a specification, read into what a family needs. */
function readItem(element) {
  const quantity = quantityOf(element);
  const range = rangeOf(element);
  /* Two fields name an element. `label` almost everywhere, and `quantity` on
   * the drawing that pairs each measured quantity with the unit it is said
   * in, where the name of the quantity is the label there is. */
  const name = element.label ?? element.quantity ?? '';
  /* An element carrying a bare unit and no value is naming that unit, and the
   * unit is the figure the drawing has to set. */
  const bareUnit = element.value === undefined && typeof element.unit === 'string' ? element.unit : null;

  return {
    label: String(name).trim(),
    gloss: gloss(element.detail) ?? (typeof element.exception === 'string' ? element.exception : null),
    detail: typeof element.detail === 'string' ? element.detail : '',
    quantity,
    range,
    quantities: parseAll(element.detail ?? ''),
    reading: quantity ? quantity.reading : displayReading(element) ?? bareUnit,
    treatment: typeof element.treatment === 'string' ? element.treatment : '',
    exception: typeof element.exception === 'string' ? element.exception : '',
  };
}

/* A bare number written under a row that already carries a unit.
 *
 * The density strip is written "917 kg per cubic metre" for the first three
 * materials and then "2400", "2700", "7850" for the rest, because a person
 * reading the specification carries the unit down the column. A row of
 * elements is one drawing in one unit, so the same is done here, and only for
 * a detail that is a bare figure and nothing else.
 */
const BARE_NUMBER_RE = /^(?:about|roughly|nearly|around|some)?\s*(-?\d[\d ]*(?:\.\d+)?)\s*$/;

function inferBareNumbers(items) {
  const measured = items.filter((item) => item.quantity);
  if (measured.length === 0 || measured.length === items.length) return items;

  const unit = measured[0].quantity.unit;
  if (!unit || measured.some((item) => item.quantity.unit !== unit)) return items;

  return items.map((item) => {
    if (item.quantity) return item;
    const match = BARE_NUMBER_RE.exec(item.detail.trim());
    if (!match) return item;
    const quantity = parseQuantity(`${match[1]} ${unit}`);
    return quantity ? { ...item, quantity, reading: quantity.reading } : item;
  });
}

/**
 * Everything a family is given.
 *
 * `dimension` is set only when every element measures the same kind of thing,
 * which is the family's licence to lay them out proportionally.
 */
function buildContext(spec, entry, layout) {
  const items = inferBareNumbers((spec.elements ?? []).map(readItem));
  const quantities = items.map((item) => item.quantity);
  return {
    spec,
    items,
    options: entry.options,
    kind: entry.kind,
    layout,
    dimension: sharedDimension(quantities),
    mono: Array.isArray(spec.monospaceValues) ? spec.monospaceValues : [],
  };
}

/** The SVG for one specification at one layout. */
function build(spec, name, layout) {
  const entry = lookup(spec.kind);
  if (!entry) {
    console.warn(`visuals: no drawing is registered for kind "${spec.kind}" (${name})`);
    return null;
  }

  const drawFamily = DRAW[entry.family];
  if (!drawFamily) {
    console.warn(`visuals: kind "${spec.kind}" names family "${entry.family}", which does not exist`);
    return null;
  }

  const context = buildContext(spec, entry, layout);
  return drawFamily({ ...context, title: titleFor(name), description: describe(spec) });
}

/**
 * The figure for a lesson, or null when it has no specification.
 *
 * The figure redraws itself when the viewport crosses the breakpoint, so a
 * phone turned on its side gets the layout built for the width it now has.
 * The listener removes itself once the figure has left the document, which is
 * what keeps a session of forty screens from accumulating forty of them.
 */
export function renderVisual(lesson) {
  const spec = lesson?.visualSpec;
  if (!spec || typeof spec !== 'object' || !spec.kind) return null;

  const name = lesson.visual ?? spec.kind;
  const figure = el('figure', 'visual');
  figure.dataset.testid = 'visual';
  figure.dataset.visual = name;
  figure.dataset.kind = spec.kind;

  const paint = () => {
    const query = typeof window.matchMedia === 'function' ? window.matchMedia(WIDE) : null;
    const wide = query ? query.matches : window.innerWidth >= 900;
    let drawing = null;
    try {
      drawing = build(spec, name, layoutFor(wide ? 900 : 402));
    } catch (error) {
      console.warn(`visuals: ${name} could not be drawn`, error);
      drawing = null;
    }
    figure.replaceChildren();
    if (drawing) figure.append(drawing);
    return drawing !== null;
  };

  if (!paint()) return null;

  if (typeof window.matchMedia === 'function') {
    const query = window.matchMedia(WIDE);
    const onChange = () => {
      if (!figure.isConnected) {
        query.removeEventListener('change', onChange);
        return;
      }
      paint();
    };
    query.addEventListener('change', onChange);
  }

  return figure;
}
