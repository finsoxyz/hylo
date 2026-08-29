/* Events along a dated line.
 *
 * Two kinds: the plain timeline and the one with an inset, where a short
 * window is pulled out of a longer bar because the thing worth seeing happens
 * inside a fraction of it.
 *
 * An element is dated by the year written in its name, and only by its detail
 * when its name carries no year. That order matters. `quantityOf` reads the
 * detail first, which is right everywhere else and wrong here: "1799 bar" is
 * an event in 1799 whose detail mentions a 0.2 mm shortfall, and reading the
 * millimetres as its figure took it off the axis altogether and left it in a
 * list down the left margin. The year decides where it sits; the millimetres
 * are what it has to say once it is there.
 *
 * Where the elements are periods rather than dates, the drawing falls back to
 * a bar with a row for each, which is what a validity period and a window
 * inside it are.
 */

import { parseYear } from '../quantity.js';
import {
  anchorAt,
  axisLabel,
  box,
  frame,
  group,
  innerWidth,
  readingOf,
  rule,
  spreadAlong,
  text,
  textBlock,
  textWidth,
} from './common.js';

/* The room a dated mark needs along the axis: the widest of the three things
 * written against it, since they are all centred on the same tick. */
function markWidth(mark, layout) {
  return Math.max(
    textWidth(mark.item.label, layout.size.label),
    textWidth(mark.date.reading, layout.size.value, 'value'),
    mark.figure ? textWidth(mark.figure, layout.size.value, 'value') : 0,
  );
}

/** Whether a row of marks at these centres holds its labels apart. */
function fits(centres, widths, gap) {
  const order = centres.map((_, index) => index).sort((a, b) => centres[a] - centres[b]);
  for (let i = 1; i < order.length; i += 1) {
    const previous = order[i - 1];
    const current = order[i];
    const needed = (widths[previous] + widths[current]) / 2 + gap;
    if (centres[current] - centres[previous] < needed) return false;
  }
  return true;
}

export function draw(context) {
  const { layout, options } = context;
  const inner = innerWidth(layout);
  const left = layout.pad;
  const right = left + inner;

  /* Dated events go on the axis, everything else into rows beneath it. */
  const marks = [];
  const periods = [];
  for (const item of context.items) {
    const date = parseYear(item.label) ?? parseYear(item.detail);
    if (!date) {
      periods.push(item);
      continue;
    }
    /* What the event carries besides its date. A reading that is just the year
     * again would be written twice, so it is dropped. */
    const reading = readingOf(item);
    marks.push({ item, date, figure: reading && reading !== date.reading ? reading : null });
  }
  marks.sort((a, b) => a.date.value - b.date.value);

  const years = marks.map((mark) => mark.date.value);
  const first = years.length > 0 ? Math.min(...years) : 0;
  const last = years.length > 0 ? Math.max(...years) : 0;
  const span = last - first;

  /* True positions first. Dates are an interval scale, so the distance between
   * two of them means something and the drawing shows it where it can. */
  const widths = marks.map((mark) => markWidth(mark, layout));
  const gap = layout.gap * 0.8;
  const trueCentres = marks.map((mark) => (
    span > 0 ? left + ((mark.date.value - first) / span) * inner : left + inner / 2
  ));

  /* Where the dates are too close together to be labelled at their true
   * positions, the row is spaced evenly instead. Two labels drawn on top of
   * one another convey less than an axis that admits it is not to scale, and
   * the caption beneath says which of the two is on the page. */
  const trueScale = span > 0 && fits(trueCentres, widths, gap);
  const centres = trueScale
    ? trueCentres
    : spreadAlong(marks.map((mark, index) => ({
      x: marks.length === 1 ? left + inner / 2 : left + (index / (marks.length - 1)) * inner,
      width: widths[index],
    })), { left, right, gap });

  const barHeight = layout.size.label * 1.8;
  const top = layout.pad + layout.size.label * 1.4;
  const axisY = top + barHeight;

  /* Under the axis: the date, then the figure the event carries, if any. */
  const dateY = axisY + layout.size.value * 1.4;
  const anyFigure = marks.some((mark) => mark.figure);
  const figureY = dateY + layout.size.value * 1.2;
  const readingsBottom = (anyFigure ? figureY : dateY) + layout.size.value * 0.35;

  const rowHeight = layout.size.label * 1.35 + layout.size.small * 1.25 + layout.gap * 0.6;
  const listTop = (marks.length > 0 ? readingsBottom : axisY + layout.size.value * 1.6) + layout.gap;
  const listBottom = listTop + periods.length * rowHeight;

  const showInset = options.inset === true && marks.length >= 2;
  const insetTop = listBottom + layout.gap * 1.6;
  const insetBottom = showInset
    ? insetTop + barHeight + layout.size.value * 1.25 + layout.size.value * 0.35
    : listBottom;

  const captionRoom = layout.size.small * 1.6;
  const height = insetBottom + captionRoom + layout.pad;

  const svgRoot = frame(context, height);
  const node = group('visual__timeline');

  /* The bar is the whole period the drawing covers. */
  node.append(box(left, top, inner, barHeight, 'visual__box visual__box--band'));
  node.append(rule(left, axisY, right, axisY, 'visual__axis'));

  marks.forEach((mark, index) => {
    const x = centres[index];
    node.append(rule(x, top, x, axisY + 6, 'visual__tick'));

    /* Each of the three runs is anchored on the tick itself, and only changes
     * which end of itself it hangs from when centring would take it out of
     * the drawing. Nothing is pushed to a margin. */
    const label = mark.item.label;
    node.append(text(x, top - layout.size.label * 0.5, label, {
      variant: 'label',
      anchor: anchorAt(x, textWidth(label, layout.size.label) / 2, left, right),
      layout,
    }));

    node.append(text(x, dateY, mark.date.reading, {
      variant: 'value',
      anchor: anchorAt(x, textWidth(mark.date.reading, layout.size.value, 'value') / 2, left, right),
      layout,
    }));

    if (mark.figure) {
      node.append(text(x, figureY, mark.figure, {
        variant: 'value',
        anchor: anchorAt(x, textWidth(mark.figure, layout.size.value, 'value') / 2, left, right),
        layout,
      }));
    }
  });

  periods.forEach((item, index) => {
    const y = listTop + index * rowHeight + layout.size.label;
    const reading = readingOf(item);
    /* The figure is set against the right hand edge, so the words beside it
     * are measured against what is left rather than against the full width. */
    const readingWidth = reading ? textWidth(reading, layout.size.value, 'value') + layout.gap : 0;
    const textRoom = inner - readingWidth;

    const heading = textBlock(left, y, item.label, {
      maxWidth: Math.min(textRoom, inner * 0.6),
      layout,
      variant: 'label',
      maxLines: 1,
    });
    node.append(heading.node);

    if (item.gloss) {
      const gloss = textBlock(left, y + layout.size.small * 1.25, item.gloss, {
        maxWidth: textRoom,
        layout,
        variant: 'small',
        maxLines: 1,
      });
      node.append(gloss.node);
    }

    if (reading) {
      node.append(text(right, y, reading, { variant: 'value', anchor: 'end', layout }));
    }
  });

  if (showInset) {
    /* The earliest pair of dates, opened out to the full width. On a true
     * scale axis that pair is the part of the line too narrow to read; on an
     * evenly spaced one it is the interval the even spacing hid. Either way it
     * is drawn under the stretch of bar it came from and joined to it, so its
     * smallness against the whole is the point. */
    const [from, to] = marks;
    node.append(box(left, insetTop, inner, barHeight, 'visual__box visual__box--over'));
    node.append(rule(centres[0], axisY, left, insetTop, 'visual__leader'));
    node.append(rule(centres[1], axisY, right, insetTop, 'visual__leader'));

    const endY = insetTop + barHeight + layout.size.value * 1.25;
    node.append(text(left, endY, from.date.reading, { variant: 'value', anchor: 'start', layout }));
    node.append(text(right, endY, to.date.reading, { variant: 'value', anchor: 'end', layout }));
  }

  const caption = marks.length < 2
    ? null
    : trueScale
      ? 'dates at true spacing'
      : 'evenly spaced, not to scale';
  if (caption) {
    svgRoot.append(axisLabel(left, height - layout.pad * 0.4, caption, { layout }));
  }

  svgRoot.append(node);
  return svgRoot;
}
