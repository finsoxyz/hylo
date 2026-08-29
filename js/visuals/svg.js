/* The pieces every teaching visual is drawn from.
 *
 * BUILD.md section 6 asks for one inline SVG per `explain` segment, built
 * against the design tokens and never as an image. Nothing here carries a
 * colour or a type family: every stroke, fill and face comes from a class in
 * css/components.css, which reads the tokens, so both themes work without this
 * module knowing that themes exist.
 *
 * A note on the deliberate duplication. js/explore/parts.js has its own `svg`
 * helper, six lines long, for the five interactive explorations. The reading
 * view does not import from the explorations module and should not start to,
 * so the helper is written twice rather than making one screen depend on the
 * machinery of another.
 *
 * Geometry is in user units on a viewBox, so a drawing scales with its column.
 * The two layouts exist because a single viewBox cannot serve both widths:
 * text that reads at 1280 falls under the 9px floor from docs/DESIGN.md
 * section 2 when the same drawing is squeezed to 380px. Which of the two a
 * drawing gets is decided by `layoutForBox`, from the width of the box it is
 * being drawn into rather than the width of the window.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/** An SVG element with its attributes. Attribute names are written as in SVG. */
export function svg(tag, attributes = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === null || value === undefined) continue;
    node.setAttribute(name, String(value));
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

/* The two layouts.
 *
 * `width` is the viewBox width. The sizes are user units, which land near
 * 11px at the narrow end and near 13px at the wide end once the browser has
 * scaled the drawing into its column. Both clear the type floor.
 */
const LAYOUTS = {
  narrow: {
    name: 'narrow',
    width: 420,
    pad: 14,
    size: { label: 15, value: 16, small: 12.5 },
    row: 46,
    gap: 12,
    stack: true,
  },
  wide: {
    name: 'wide',
    width: 900,
    pad: 24,
    size: { label: 17, value: 19, small: 14 },
    row: 52,
    gap: 16,
    stack: false,
  },
};

/** The layout for a viewport width. The breakpoint is the one in tokens.css. */
export function layoutFor(viewportWidth) {
  return viewportWidth >= 900 ? LAYOUTS.wide : LAYOUTS.narrow;
}

/* The width of drawing, in css pixels, from which the wide layout reads better
 * than the narrow one.
 *
 * A viewBox is scaled into whatever box it is given, so the size the type comes
 * out at is decided by the box and not by the window. Those two part company
 * between 860 and 900 css pixels of viewport, where the reading column is
 * already at its 680px cap while the media query still says narrow: a drawing
 * built for a 420 unit box was stretched into 680 of them and set its labels at
 * 24px, half again the size of the prose beside it, and then halved the moment
 * the window crossed 900.
 *
 * 480 is where the two layouts land nearest their intended sizes: the wide one
 * scaled into 480px sets its labels at 9.1px, and the narrow one at 15.3px.
 */
const WIDE_FROM = 480;

/**
 * The layout for a drawing that has been given `boxWidth` css pixels.
 *
 * This is the question `layoutFor` was standing in for. Ask it of the box the
 * drawing is actually in, and a rail put away or a window resized to any width
 * at all gets the layout built for the room it now has.
 */
export function layoutForBox(boxWidth) {
  return boxWidth >= WIDE_FROM ? LAYOUTS.wide : LAYOUTS.narrow;
}

/** The inner width of a drawing, inside its padding. */
export function innerWidth(layout) {
  return layout.width - layout.pad * 2;
}

/**
 * The root of a drawing.
 *
 * `title` is the short name a screen reader hears first. `description` is the
 * longer reading, built by the caller from the element details, and is what
 * carries the content of the picture to somebody who cannot see it.
 */
export function root({ layout, height, title, description }) {
  const node = svg('svg', {
    class: 'visual__figure',
    viewBox: `0 0 ${layout.width} ${round(height)}`,
    role: 'img',
  });
  node.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  node.append(svg('title', {}, title));
  if (description) node.append(svg('desc', {}, description));
  return node;
}

/** A number with the noise trimmed off, for an attribute. */
export function round(value) {
  return Math.round(Number(value) * 100) / 100;
}

/**
 * A run of text.
 *
 * `variant` picks the class, which picks the face: `value` is the monospace
 * one. BUILD.md section 10 makes that rule absolute, so a measured figure in a
 * drawing goes through here with `variant: 'value'` and never through `label`.
 */
export function text(x, y, content, { variant = 'label', anchor = 'start', layout, size, className = '' } = {}) {
  const fontSize = size ?? (layout ? layout.size[variant === 'value' ? 'value' : variant === 'small' ? 'small' : 'label'] : 15);
  const node = svg('text', {
    x: round(x),
    y: round(y),
    'text-anchor': anchor,
    'font-size': round(fontSize),
    class: `visual__text visual__text--${variant}${className ? ` ${className}` : ''}`,
  }, String(content));
  return node;
}

/* Roughly how wide a string renders, in user units.
 *
 * SVG has no text wrapping and no way to measure a string before it is in the
 * document, so a drawing that has to fit a label in a box needs an estimate.
 * The two faces have different measures: Martian Mono is wide and even, and
 * Newsreader averages narrower. Both figures were taken from the shipped
 * subsets and are approximations, which is all a layout decision needs.
 *
 * `caption` is the axis note. It carries the `small` size but the monospace
 * face and the tracking that css/components.css puts on `.visual__axis-label`,
 * so measuring it as ordinary small text reads it at close to half its width.
 */
const CHAR_WIDTH = { label: 0.5, value: 0.72, small: 0.52, caption: 0.79 };

export function textWidth(content, fontSize, variant = 'label') {
  return String(content).length * fontSize * (CHAR_WIDTH[variant] ?? 0.5);
}

/**
 * A string broken into lines that each fit `maxWidth`.
 *
 * Breaks on spaces only. A single word longer than the measure is left long
 * rather than hyphenated: every such word in this course is a unit symbol or a
 * figure, and breaking one of those would be worse than letting it run.
 */
export function wrap(content, maxWidth, fontSize, variant = 'label') {
  const words = String(content).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && textWidth(candidate, fontSize, variant) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines.length > 0 ? lines : [''];
}

/**
 * A wrapped block of text as one `text` element with a tspan per line.
 *
 * Returns the element and the height it occupies, so a family renderer can
 * lay out what comes below it without measuring the document.
 */
export function textBlock(x, y, content, {
  maxWidth,
  variant = 'label',
  anchor = 'start',
  layout,
  size,
  lineHeight = 1.35,
  maxLines = 3,
} = {}) {
  const fontSize = size ?? layout.size[variant === 'value' ? 'value' : variant === 'small' ? 'small' : 'label'];
  let lines = wrap(content, maxWidth, fontSize, variant);
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    lines[maxLines - 1] = `${lines[maxLines - 1].replace(/[,;:.]$/, '')}...`;
  }

  const node = text(x, y, '', { variant, anchor, size: fontSize });
  node.textContent = '';
  lines.forEach((line, index) => {
    node.append(svg('tspan', {
      x: round(x),
      dy: index === 0 ? 0 : round(fontSize * lineHeight),
    }, line));
  });

  return { node, height: fontSize * lineHeight * lines.length, lines: lines.length };
}

/** A hairline rule. */
export function rule(x1, y1, x2, y2, className = 'visual__rule') {
  return svg('line', { x1: round(x1), y1: round(y1), x2: round(x2), y2: round(y2), class: className });
}

/** A rectangle. `className` decides whether it reads as a fill or an outline. */
export function box(x, y, width, height, className = 'visual__box') {
  return svg('rect', {
    x: round(x),
    y: round(y),
    width: round(Math.max(0, width)),
    height: round(Math.max(0, height)),
    class: className,
  });
}

/** A dot, for a mark on an axis or a point on a plot. */
export function dot(x, y, radius = 3.5, className = 'visual__mark') {
  return svg('circle', { cx: round(x), cy: round(y), r: round(radius), class: className });
}

/** A path from a list of points. */
export function polyline(points, className = 'visual__line') {
  const d = points.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${round(x)} ${round(y)}`).join(' ');
  return svg('path', { d, class: className });
}

/**
 * A line with an arrowhead at its far end.
 *
 * The head is a filled triangle rather than a marker, because a marker needs a
 * defs block with an id, and an id has to be unique across a page that may
 * hold several drawings at once. A triangle has no such problem.
 */
export function arrow(x1, y1, x2, y2, { className = 'visual__line', head = 7 } = {}) {
  const group = svg('g', {});
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const backX = x2 - Math.cos(angle) * head;
  const backY = y2 - Math.sin(angle) * head;
  group.append(polyline([[x1, y1], [backX, backY]], className));
  const spread = head * 0.42;
  const points = [
    [x2, y2],
    [backX - Math.sin(angle) * spread, backY + Math.cos(angle) * spread],
    [backX + Math.sin(angle) * spread, backY - Math.cos(angle) * spread],
  ];
  group.append(svg('path', {
    d: `${points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${round(x)} ${round(y)}`).join(' ')} Z`,
    class: 'visual__head',
  }));
  return group;
}

/** A group, optionally classed. */
export function group(className) {
  return svg('g', className ? { class: className } : {});
}
