/* Curves and lines against a pair of axes.
 *
 * Eight kinds: the two divergence drawings, the curves with bands or marks on
 * them, the two axis plot, and the distributions where the gap between the
 * peak and the mean is the entire lesson.
 *
 * These are the drawings whose specifications describe a shape rather than a
 * set of figures: "rising with height", "skewed with a long upper tail", "a
 * spread of lines diverging upward". So the geometry here is qualitative on
 * purpose. The curve shows the shape the prose describes and the figures sit
 * beside it as readings; nothing on the plot is positioned at a value it does
 * not have, and no axis carries a scale it cannot justify.
 */

import {
  axisLabel,
  box,
  dot,
  frame,
  group,
  innerWidth,
  polyline,
  rule,
  text,
  textBlock,
} from './common.js';

/** A bell, drawn from its peak and its skew, as a run of points. */
function bell(x0, y0, width, height, { skew = 0, steps = 40 } = {}) {
  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    /* A plain normal shape, pushed to the right by the skew so the tail runs
     * one way and the peak stays where it is. */
    const centre = 0.42 + skew * 0.1;
    const spread = 0.16 + skew * 0.06 * t;
    const y = Math.exp(-((t - centre) ** 2) / (2 * spread * spread));
    points.push([x0 + t * width, y0 - y * height]);
  }
  return points;
}

/** The legend under a plot: one row per element, label and figure. */
function legend(context, x, y, width) {
  const { layout } = context;
  const node = group('visual__legend');
  const rowHeight = layout.size.label * 1.35 + layout.size.small * 1.2 + layout.gap * 0.4;

  context.items.forEach((item, index) => {
    const rowY = y + index * rowHeight + layout.size.label;
    const heading = textBlock(x + 14, rowY, item.label, { maxWidth: width - 14, layout, variant: 'label', maxLines: 1 });
    node.append(heading.node);
    node.append(dot(x + 5, rowY - layout.size.label * 0.3, 3, `visual__mark visual__mark--${index % 3}`));
    if (item.reading) {
      node.append(text(x + width, rowY, item.reading, { variant: 'value', anchor: 'end', layout }));
    }
    if (item.gloss) {
      const gloss = textBlock(x + 14, rowY + layout.size.small * 1.2, item.gloss, {
        maxWidth: width - 14,
        layout,
        variant: 'small',
        maxLines: 1,
      });
      node.append(gloss.node);
    }
  });

  return { node, height: context.items.length * rowHeight };
}

export function draw(context) {
  const { layout, options } = context;
  const inner = innerWidth(layout);
  const left = layout.pad;

  const plotHeight = layout.stack ? 150 : 190;
  const top = layout.pad;
  const baseY = top + plotHeight;
  const plotWidth = inner - layout.size.value * 0.62 * 6;

  const rowHeight = layout.size.label * 1.35 + layout.size.small * 1.2 + layout.gap * 0.4;
  const height = baseY + layout.gap * 1.5 + context.items.length * rowHeight + layout.pad + layout.size.small;

  const svgRoot = frame(context, height);
  const plot = group('visual__plot');

  /* The axes. Both are unlabelled lines: the specifications name what runs up
   * the side and across the bottom in words, and those words are in the
   * legend rather than turned into a scale that was never given. */
  plot.append(rule(left, top, left, baseY, 'visual__axis'));
  plot.append(rule(left, baseY, left + plotWidth, baseY, 'visual__axis'));

  const shape = options.shape ?? 'curve';

  if (shape === 'diverge') {
    /* Lines from one origin, spreading as they run right. `from: zero` pins
     * the first of them flat, which is what a drawing means when one line is
     * the definition and the others drift away from it. */
    const lines = Math.min(context.items.length, 4);
    for (let index = 0; index < lines; index += 1) {
      const flat = options.from === 'zero' && index === 0;
      const rise = flat ? 0 : (index / lines) * plotHeight * 0.72 + plotHeight * 0.12;
      const startY = baseY - plotHeight * 0.12;
      plot.append(polyline([
        [left, startY],
        [left + plotWidth * 0.45, startY - rise * 0.35],
        [left + plotWidth, startY - rise],
      ], `visual__line visual__line--${index % 3}`));
      plot.append(dot(left + plotWidth, startY - rise, 3.5, `visual__mark visual__mark--${index % 3}`));
    }
  } else if (shape === 'distribution') {
    const series = Math.min(options.series ?? 1, 2);
    for (let index = 0; index < series; index += 1) {
      const points = bell(left, baseY, plotWidth, plotHeight * 0.82, { skew: index });
      plot.append(polyline(points, `visual__line visual__line--${index % 3}`));
    }
    if (options.line === true || (options.series ?? 1) > 1) {
      /* The mean, marked apart from the peak. The distance between the two is
       * the reason an intuition about people runs low. */
      const meanX = left + plotWidth * 0.56;
      plot.append(rule(meanX, top + layout.gap, meanX, baseY, 'visual__leader'));
    }
  } else {
    if (options.bands === true) {
      /* Bands across the plot, one per element, read as ranges of the
       * quantity up the side rather than as points on the curve. */
      const bandHeight = (plotHeight - layout.gap) / Math.max(1, context.items.length);
      context.items.forEach((item, index) => {
        plot.append(box(left, top + index * bandHeight, plotWidth, bandHeight - 2,
          `visual__box visual__box--seg-${index % 3}`));
      });
    }

    const points = [];
    const steps = 36;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      /* A rising curve that steepens, which is the shape every `curve` kind in
       * the course describes: energy against speed, spread against height. */
      points.push([left + t * plotWidth, baseY - t * t * plotHeight * 0.88]);
    }
    plot.append(polyline(points, 'visual__line'));

    if (options.marks === true) {
      context.items.forEach((item, index) => {
        const t = context.items.length === 1 ? 0.5 : index / (context.items.length - 1);
        plot.append(dot(left + t * plotWidth, baseY - t * t * plotHeight * 0.88, 3.5,
          `visual__mark visual__mark--${index % 3}`));
      });
    }

    if ((options.axes ?? 1) > 1) {
      /* A second axis on the right, for the plots that carry two quantities
       * against the same run of the horizontal one. */
      plot.append(rule(left + plotWidth, top, left + plotWidth, baseY, 'visual__axis'));
    }
  }

  const list = legend(context, left, baseY + layout.gap * 1.5, inner);
  plot.append(list.node);

  svgRoot.append(axisLabel(left, height - layout.pad * 0.4, 'the shape, not a scale', { layout }));
  svgRoot.append(plot);
  return svgRoot;
}
