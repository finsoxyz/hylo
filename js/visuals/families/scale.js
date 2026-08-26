/* One line, with everything on it.
 *
 * Eleven kinds come through here: the logarithmic strips that run from a grain
 * to a mountain, the banded scales, the dual and triple scales that label one
 * line in two or three units, and the deviation scales that read outward from
 * a middle. They are one drawing because they make one point, that a set of
 * quantities share a single axis, and a learner who has read the length strip
 * should recognise the energy strip on sight.
 *
 * Where every element carries a figure the marks sit at their true position,
 * logarithmically when the span crosses more than two decades. Where they do
 * not, the marks are evenly spaced and the drawing claims nothing about the
 * distances between them.
 */

import {
  axisLabel,
  axisPositions,
  box,
  frame,
  group,
  innerWidth,
  labelBlock,
  readingOf,
  rule,
  text,
  textWidth,
} from './common.js';

/** How many staggered rows of labels the width can carry. */
function labelRows(layout, count) {
  if (count <= 2) return 1;
  const perRow = layout.stack ? 2 : 3;
  return Math.min(3, Math.max(1, Math.ceil(count / perRow)));
}

export function draw(context) {
  const { layout, options } = context;
  const inner = innerWidth(layout);
  const left = layout.pad;

  const points = context.items.filter((item) => !item.range);
  const bands = context.items.filter((item) => item.range);

  const { fractions, trueScale } = axisPositions(context, options.scale ?? 'auto');
  const at = new Map();
  context.items.forEach((item, index) => at.set(item, left + fractions[index] * inner));

  const rows = labelRows(layout, points.length);
  const labelWidth = Math.max(72, inner / Math.max(2, Math.ceil(points.length / rows)));
  const rowHeight = layout.size.label * 1.35 * 2 + layout.size.value * 1.3;

  /* The stack, from the top: staggered labels, the axis, one row of readings
   * per extra lane, then a row per band. */
  const labelTop = layout.pad + layout.size.label;
  const axisY = labelTop + rows * rowHeight + layout.gap;

  const lanes = Math.max(1, options.lanes ?? 1);
  const laneTop = axisY + layout.gap + layout.size.value;
  const laneHeight = layout.size.value * 1.5;

  const bandTop = laneTop + (lanes - 1) * laneHeight + layout.gap;
  const bandHeight = layout.size.label * 2.5;
  /* A drawing that claims a true scale says so on a line of its own, so the
   * room for that line is part of the height rather than an afterthought. */
  const captionRoom = layout.size.small * 2;
  const height = bandTop + bands.length * (bandHeight + layout.gap * 0.6) + captionRoom + layout.pad;

  const svgRoot = frame(context, height);
  const marks = group('visual__marks');

  /* The axis itself, and the ends of it when the positions mean something. */
  marks.append(rule(left, axisY, left + inner, axisY, 'visual__axis'));

  points.forEach((item, index) => {
    const x = at.get(item);
    const row = index % rows;
    const blockY = labelTop + row * rowHeight;
    const anchor = x < left + labelWidth * 0.5 ? 'start' : x > left + inner - labelWidth * 0.5 ? 'end' : 'middle';
    const anchorX = anchor === 'start' ? left : anchor === 'end' ? left + inner : x;

    const block = labelBlock(anchorX, blockY, item, {
      layout,
      maxWidth: labelWidth,
      anchor,
      withGloss: false,
    });
    marks.append(block.node);

    /* A leader from the base of the label down to the tick, so a staggered
     * label is never read against the wrong mark. */
    marks.append(rule(x, blockY + block.height - layout.size.label * 0.6, x, axisY - 6, 'visual__leader'));
    marks.append(rule(x, axisY - 6, x, axisY + 6, 'visual__tick'));
  });

  /* Extra lanes. The same physical positions, labelled in another unit, which
   * is the entire content of a dual or triple scale: two labellings of one
   * line rather than two lines. */
  for (let lane = 1; lane < lanes; lane += 1) {
    const y = laneTop + (lane - 1) * laneHeight;
    points.forEach((item) => {
      const reading = item.quantities[lane];
      if (!reading) return;
      const x = at.get(item);
      const anchor = x < left + 30 ? 'start' : x > left + inner - 30 ? 'end' : 'middle';
      marks.append(text(x, y, reading.reading, { variant: 'value', anchor, layout }));
    });
  }

  /* Bands. Each gets its own row so two overlapping ranges stay readable, and
   * the row is drawn at the true span when the axis is a true scale. */
  bands.forEach((item, index) => {
    const y = bandTop + index * (bandHeight + layout.gap * 0.6);
    let x1 = left;
    let x2 = left + inner;

    if (trueScale && item.range) {
      const all = context.items.map((entry) => entry.quantity);
      const lowBase = item.range.low.base ?? item.range.low.value;
      const highBase = item.range.high.base ?? item.range.high.value;
      const values = all.map((q) => (q ? q.base ?? q.value : null)).filter((v) => v !== null);
      const min = Math.min(...values, lowBase);
      const max = Math.max(...values, highBase);
      const span = max - min;
      if (span > 0) {
        x1 = left + ((lowBase - min) / span) * inner;
        x2 = left + ((highBase - min) / span) * inner;
      }
    } else {
      const centre = at.get(item);
      const width = inner / Math.max(3, context.items.length);
      x1 = Math.max(left, centre - width / 2);
      x2 = Math.min(left + inner, centre + width / 2);
    }

    const bandWidth = Math.max(8, x2 - x1);
    marks.append(box(x1, y, bandWidth, bandHeight, 'visual__box visual__box--band'));

    /* A narrow band cannot hold its own label. Where the box is too small for
     * the words, they are set beside it rather than across it, which is the
     * difference between a readable drawing and two strings on top of one
     * another. */
    const reading = readingOf(item);
    const needed = Math.max(
      textWidth(item.label, layout.size.label),
      reading ? textWidth(reading, layout.size.value, 'value') : 0,
    );
    const inside = bandWidth > needed + 12;
    const textX = inside ? x1 + 6 : Math.min(x2 + 8, left + inner - needed);

    marks.append(text(textX, y + layout.size.label * 1.1, item.label, { variant: 'label', layout }));
    if (reading) {
      marks.append(text(textX, y + bandHeight - layout.size.value * 0.4, reading, { variant: 'value', layout }));
    }
  });

  if (trueScale) {
    const note = options.scale === 'log' ? 'true scale, each step a factor of ten' : 'true scale';
    svgRoot.append(axisLabel(left, height - layout.pad * 0.4, note, { layout }));
  }

  svgRoot.append(marks);
  return svgRoot;
}
