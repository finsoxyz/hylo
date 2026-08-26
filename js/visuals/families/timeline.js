/* Events along a dated line.
 *
 * Two kinds: the plain timeline and the one with an inset, where a short
 * window is pulled out of a longer bar because the thing worth seeing happens
 * inside a fraction of it.
 *
 * A year is an interval scale, so the marks are spaced linearly between the
 * earliest and the latest whenever every element carries one. Where the
 * elements are periods rather than dates, the drawing falls back to a bar with
 * a row for each, which is what a validity period and a window inside it are.
 */

import {
  axisLabel,
  box,
  frame,
  group,
  innerWidth,
  rule,
  text,
  textBlock,
} from './common.js';

export function draw(context) {
  const { layout, options } = context;
  const inner = innerWidth(layout);
  const left = layout.pad;

  const dated = context.items.filter((item) => item.quantity && item.quantity.dimension === 'year');
  const periods = context.items.filter((item) => !dated.includes(item));

  const years = dated.map((item) => item.quantity.value);
  const first = years.length > 0 ? Math.min(...years) : 0;
  const last = years.length > 0 ? Math.max(...years) : 0;
  const span = last - first;

  const barHeight = layout.size.label * 1.8;
  const top = layout.pad + layout.size.label * 1.4;
  const axisY = top + barHeight;

  const rowHeight = layout.size.label * 1.35 + layout.size.small * 1.25 + layout.gap * 0.6;
  const listTop = axisY + layout.size.value * 1.6 + layout.gap;
  const insetHeight = options.inset === true ? barHeight + layout.gap : 0;
  const height = listTop + periods.length * rowHeight + insetHeight + layout.pad;

  const svgRoot = frame(context, height);
  const node = group('visual__timeline');

  /* The bar is the whole period the drawing covers. */
  node.append(box(left, top, inner, barHeight, 'visual__box visual__box--band'));
  node.append(rule(left, axisY, left + inner, axisY, 'visual__axis'));

  dated.forEach((item) => {
    const fraction = span > 0 ? (item.quantity.value - first) / span : 0.5;
    const x = left + fraction * inner;
    node.append(rule(x, top, x, axisY + 6, 'visual__tick'));
    const anchor = fraction < 0.1 ? 'start' : fraction > 0.9 ? 'end' : 'middle';
    node.append(text(x, axisY + layout.size.value * 1.5, item.quantity.reading, {
      variant: 'value',
      anchor,
      layout,
    }));
    node.append(text(x, top - layout.size.label * 0.5, item.label, { variant: 'label', anchor, layout }));
  });

  if (options.inset === true) {
    /* The window worth looking at, drawn under the bar it came out of and
     * joined to it, so its smallness against the whole is the point. */
    const insetLeft = left + inner * 0.62;
    const insetWidth = inner * 0.3;
    const insetTop = listTop + periods.length * rowHeight;
    node.append(box(insetLeft, insetTop, insetWidth, barHeight, 'visual__box visual__box--over'));
    node.append(rule(insetLeft, top + barHeight, insetLeft, insetTop, 'visual__leader'));
    node.append(rule(insetLeft + insetWidth, top + barHeight, insetLeft + insetWidth, insetTop, 'visual__leader'));
  }

  periods.forEach((item, index) => {
    const y = listTop + index * rowHeight + layout.size.label;
    const heading = textBlock(left, y, item.label, { maxWidth: inner * 0.6, layout, variant: 'label', maxLines: 1 });
    node.append(heading.node);
    if (item.gloss) {
      const gloss = textBlock(left, y + layout.size.small * 1.25, item.gloss, {
        maxWidth: inner,
        layout,
        variant: 'small',
        maxLines: 1,
      });
      node.append(gloss.node);
    }
    if (item.reading) {
      node.append(text(left + inner, y, item.reading, { variant: 'value', anchor: 'end', layout }));
    }
  });

  if (span > 0) {
    svgRoot.append(axisLabel(left, height - layout.pad * 0.4, 'dates evenly spaced across the period', { layout }));
  }

  svgRoot.append(node);
  return svgRoot;
}
