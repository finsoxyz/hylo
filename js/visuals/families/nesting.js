/* Shapes inside shapes, at true relative size.
 *
 * Ten kinds: the nested squares that take area from a paving slab to a
 * hectare, the litre cube with a cubic centimetre picked out inside it, the
 * tiling drawings, and the sequences that set three or four shapes side by
 * side to show a square law or a cube law.
 *
 * The rule that makes these worth drawing is that the shape carries the
 * figure. An area of 10 000 m squared is a hundred times the side of one of
 * 1 m squared, not ten thousand times, and a learner who has seen that once
 * stops being surprised by a hectare. So a side is the square root of an area
 * and the cube root of a volume, and where the figures do not parse the shapes
 * fall back to a plain sequence that claims nothing.
 *
 * A shape too small to see is not drawn as a speck. It is marked at the corner
 * with a leader, because a one pixel square teaches nothing and a learner is
 * owed the honesty of "smaller than this drawing can show".
 */

import {
  axisLabel,
  box,
  frame,
  group,
  innerWidth,
  polyline,
  rule,
  text,
  textBlock,
} from './common.js';

/** The side of a shape carrying this figure, before it is scaled to the page. */
function sideOf(quantity, shape) {
  const value = Math.abs(quantity.base ?? quantity.value ?? 0);
  if (value === 0) return 0;
  if (shape === 'volume') return Math.cbrt(value);
  if (shape === 'cube') return Math.cbrt(value);
  return Math.sqrt(value);
}

/* An area is already two dimensional, so its side is a square root. A length
 * used as the side of a square is not: it is the side. */
function sidesFor(context, shape) {
  const quantities = context.items.map((item) => item.quantity);
  if (!context.dimension || quantities.some((q) => !q)) return null;
  if (context.dimension === 'length') return quantities.map((q) => Math.abs(q.base ?? q.value));
  if (context.dimension === 'area' || context.dimension === 'volume') {
    return quantities.map((q) => sideOf(q, context.dimension === 'volume' ? 'volume' : 'square'));
  }
  if (shape === 'cube' || shape === 'volume') return quantities.map((q) => sideOf(q, 'volume'));
  return quantities.map((q) => sideOf(q, 'square'));
}

/* How much bigger this shape is than the reference, read from the way the
 * element is named.
 *
 * The scaling drawings carry no figures at all: their elements are "the
 * reference room", "double each dimension", "50% larger each way". The
 * relation is the content of the drawing, so it is read from the name rather
 * than invented. An element that names no relation is drawn at the reference
 * size, which claims nothing.
 */
function namedFactor(item) {
  const text = `${item.label} ${item.gloss ?? ''}`.toLowerCase();
  const percent = /(\d{1,3})\s*%\s*(?:larger|bigger|more)/.exec(text);
  if (percent) return 1 + Number(percent[1]) / 100;
  const times = /(\d+(?:\.\d+)?)\s*times/.exec(text);
  if (times) return Number(times[1]);
  if (/\bdouble|\btwice\b/.test(text)) return 2;
  if (/\btriple\b/.test(text)) return 3;
  if (/\bhalf\b/.test(text)) return 0.5;
  return 1;
}

/** A cube drawn as a face with a top and a side, at one angle throughout. */
function cube(x, y, side, className) {
  const node = group('visual__cube');
  const skew = side * 0.32;
  node.append(box(x, y, side, side, className));
  node.append(polyline([
    [x, y],
    [x + skew, y - skew],
    [x + side + skew, y - skew],
    [x + side, y],
  ], 'visual__facet'));
  node.append(polyline([
    [x + side, y],
    [x + side + skew, y - skew],
    [x + side + skew, y + side - skew],
    [x + side, y + side],
  ], 'visual__facet'));
  return node;
}

export function draw(context) {
  const { layout, options } = context;
  const shape = options.shape ?? 'square';
  const inner = innerWidth(layout);
  const left = layout.pad;

  const sequence = options.sequence === true || options.tile === true;
  const sides = sidesFor(context, shape);
  const trueScale = sides !== null && Math.max(...sides) > 0;

  /* The drawing lives on the left and the reading list on the right, because
   * a label written across a nest of squares cannot be read against any of
   * them. At the narrow layout the list goes underneath instead. */
  const stacked = layout.stack;
  const plotWidth = stacked ? inner : inner * 0.56;
  const listWidth = stacked ? inner : inner - plotWidth - layout.gap;
  const maxSide = Math.min(plotWidth, stacked ? 210 : 260);

  /* With figures, true relative size. Without them, the relation the labels
   * name, which for the scaling drawings is the whole lesson. A ramp from
   * small to large would be a claim the specification never made. */
  const factors = context.items.map(namedFactor);
  const largestFactor = Math.max(...factors);
  /* Some drawings are of one shape repeated. There the figures belong to the
   * readings and not to the geometry, and a set of shapes that grew with them
   * would say the opposite of what the drawing is for. */
  const equal = options.equal === true;
  const wanted = equal
    ? context.items.map(() => maxSide)
    : trueScale
      ? sides.map((side) => (side / Math.max(...sides)) * maxSide)
      : factors.map((factor) => (factor / largestFactor) * maxSide);

  /* A row of shapes gets a slot each, and the whole set is brought down
   * together until the largest fits its slot. Clamping each shape on its own
   * would flatten a set of different sizes into a row of identical boxes,
   * which is the opposite of the point. */
  const slot = plotWidth / context.items.length;
  const cap = sequence ? slot - layout.gap * 0.6 : maxSide;
  const biggest = Math.max(...wanted);
  const fit = biggest > cap ? cap / biggest : 1;
  const scaled = wanted.map((side) => side * fit);

  /* The drawing is as tall as what it actually draws. Reserving the full
   * width for a row of small cubes would leave the shapes sitting at the
   * bottom of an empty rectangle. */
  const drawnSide = Math.max(...scaled);
  const rowHeight = layout.size.label * 1.35 + layout.size.value * 1.3 + layout.gap * 0.5;
  const listHeight = context.items.length * rowHeight;
  const top = layout.pad;
  const plotHeight = drawnSide + (shape === 'cube' || shape === 'volume' ? drawnSide * 0.32 : 0) + layout.gap;
  const height = stacked
    ? top + plotHeight + layout.gap + listHeight + layout.pad
    : top + Math.max(plotHeight, listHeight) + layout.pad;

  const svgRoot = frame(context, height);
  const shapes = group('visual__shapes');

  const baseY = top + plotHeight - layout.gap;
  const originX = left;

  if (sequence) {
    /* Side by side on a shared baseline. The gaps are equal; the shapes are
     * not, which is the comparison the drawing exists to make. */
    context.items.forEach((item, index) => {
      const side = scaled[index];
      const x = originX + index * slot + (slot - side) / 2;
      const y = baseY - side;
      if (side < 3) {
        shapes.append(rule(x, baseY, x + Math.max(4, side), baseY, 'visual__tick'));
      } else if (shape === 'cube' || shape === 'volume') {
        shapes.append(cube(x, y, side, 'visual__box visual__box--shape'));
      } else {
        shapes.append(box(x, y, side, side, 'visual__box visual__box--shape'));
      }
    });
  } else {
    /* Nested from one corner, largest first, so every smaller shape is read
     * against the same two edges. */
    const drawnOrder = context.items
      .map((item, index) => ({ item, index, side: scaled[index] }))
      .sort((a, b) => b.side - a.side);

    for (const entry of drawnOrder) {
      const side = entry.side;
      const y = baseY - side;
      if (side < 3) {
        shapes.append(rule(originX, baseY - 2, originX + 6, baseY - 2, 'visual__tick'));
        continue;
      }
      if (shape === 'cube' || shape === 'volume') {
        shapes.append(cube(originX, y, side, 'visual__box visual__box--shape'));
      } else {
        shapes.append(box(originX, y, side, side, 'visual__box visual__box--shape'));
      }
    }
  }

  /* The reading list. One row per element, in the sequence the author wrote
   * them, with the figure in the monospace face. */
  const listX = stacked ? left : left + plotWidth + layout.gap;
  const listTop = stacked ? top + plotHeight + layout.gap + layout.size.label : top + layout.size.label;

  context.items.forEach((item, index) => {
    const y = listTop + index * rowHeight;
    const heading = textBlock(listX, y, item.label, {
      maxWidth: listWidth,
      layout,
      variant: 'label',
      maxLines: 1,
    });
    shapes.append(heading.node);
    if (item.reading) {
      /* The row already budgets a full value line for the figure; setting it
       * 1.15 down from the name put the monospace ascenders into the name's
       * descenders, which the row height had left room to avoid. */
      shapes.append(text(listX, y + layout.size.value * 1.3, item.reading, { variant: 'value', layout }));
    }
  });

  if (equal) {
    svgRoot.append(axisLabel(left, height - layout.pad * 0.4, 'one volume, repeated', { layout }));
  } else if (trueScale) {
    svgRoot.append(axisLabel(left, height - layout.pad * 0.4, 'shapes at true relative size', { layout }));
  }

  svgRoot.append(shapes);
  return svgRoot;
}
