/* One row per element, length carrying the figure.
 *
 * Five kinds: the paired bars, the stacked bar that takes an aircraft apart
 * into empty mass and useful load, the rate table where the time to cover a
 * kilometre is drawn rather than tabulated, and the two time axis drawings.
 *
 * A bar is only honest if it starts at zero and its length is the figure, so
 * this family draws nothing proportional unless every element yields a figure
 * in the same dimension. Where they do not, each row still gets its label and
 * its reading and the bar is dropped rather than drawn at a length that means
 * nothing.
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
  textWidth,
} from './common.js';

/** The figures a bar drawing can use, or null when the set is incomplete. */
function valuesFor(context) {
  if (!context.dimension || context.dimension === 'temperature') return null;
  const values = context.items.map((item) => {
    const quantity = item.quantity;
    if (!quantity) return null;
    const value = quantity.base ?? quantity.value;
    return Number.isFinite(value) && value >= 0 ? value : null;
  });
  return values.some((value) => value === null) ? null : values;
}

function drawStacked(context, values) {
  const { layout } = context;
  const inner = innerWidth(layout);
  const left = layout.pad;

  const barHeight = layout.size.label * 2.4;
  const rowHeight = layout.size.label * 1.35 + layout.size.value * 1.3 + layout.gap * 0.5;
  const top = layout.pad;
  const height = top + barHeight + layout.gap + context.items.length * rowHeight + layout.pad;

  const svgRoot = frame(context, height);
  const node = group('visual__bars');

  const total = values ? values.reduce((sum, value) => sum + value, 0) : 0;
  let x = left;

  context.items.forEach((item, index) => {
    /* Proportional segments where the figures allow it, equal ones where they
     * do not, which keeps the drawing a bar rather than a claim. */
    const share = values && total > 0 ? values[index] / total : 1 / context.items.length;
    const width = inner * share;
    node.append(box(x, top, width, barHeight, `visual__box visual__box--seg-${index % 3}`));
    if (index > 0) node.append(rule(x, top, x, top + barHeight, 'visual__rule'));
    x += width;
  });

  context.items.forEach((item, index) => {
    const y = top + barHeight + layout.gap + layout.size.label + index * rowHeight;
    /* A swatch drawn the way the segment is, so a row in the list can be found
     * in the bar without counting along it. */
    const swatchSize = layout.size.small;
    node.append(box(left, y - swatchSize, swatchSize, swatchSize, `visual__box visual__box--seg-${index % 3}`));
    const heading = textBlock(left + swatchSize + 6, y, item.label, {
      maxWidth: inner - swatchSize - 6,
      layout,
      variant: 'label',
      maxLines: 1,
    });
    node.append(heading.node);
    if (item.reading) {
      node.append(text(left + inner, y, item.reading, { variant: 'value', anchor: 'end', layout }));
    }
  });

  if (values) {
    svgRoot.append(axisLabel(left, height - layout.pad * 0.4, 'segments at true proportion', { layout }));
  }
  svgRoot.append(node);
  return svgRoot;
}

export function draw(context) {
  const { layout, options } = context;
  const values = valuesFor(context);
  if (options.stacked === true) return drawStacked(context, values);

  const inner = innerWidth(layout);
  const left = layout.pad;

  /* At the wide layout the label sits in a column on the left and the bar runs
   * from a common origin, which is what makes two rows comparable at a glance.
   * At the narrow one the label goes above its own bar. */
  const labelColumn = layout.stack ? 0 : inner * 0.3;
  const barLeft = left + labelColumn + (layout.stack ? 0 : layout.gap);
  /* Room at the end of the longest bar for the longest reading, measured
   * rather than guessed at a fixed number of characters: "12 minutes" is
   * wider than "36 s" and the drawing has to hold whichever it carries. */
  const widestReading = Math.max(
    0,
    ...context.items.map((item) => (item.reading ? textWidth(item.reading, layout.size.value, 'value') : 0)),
  );
  const barMax = left + inner - barLeft - widestReading - 10;

  const barHeight = layout.size.label * 1.1;
  const rowHeight = layout.stack
    ? layout.size.label * 1.35 + barHeight + layout.gap
    : Math.max(barHeight, layout.size.label * 1.35) + layout.gap;

  const top = layout.pad;
  const height = top + context.items.length * rowHeight + layout.pad + layout.size.small;

  const svgRoot = frame(context, height);
  const node = group('visual__bars');
  const largest = values ? Math.max(...values) : 0;

  context.items.forEach((item, index) => {
    const rowTop = top + index * rowHeight;
    const labelY = rowTop + layout.size.label;

    const heading = textBlock(left, labelY, item.label, {
      maxWidth: layout.stack ? inner : labelColumn,
      layout,
      variant: 'label',
      maxLines: 1,
    });
    node.append(heading.node);

    const barY = layout.stack ? rowTop + layout.size.label * 1.5 : rowTop + (rowHeight - layout.gap - barHeight) / 2;

    if (values && largest > 0) {
      const width = Math.max(2, (values[index] / largest) * barMax);
      node.append(box(barLeft, barY, width, barHeight, 'visual__box visual__box--bar'));
      if (item.reading) {
        node.append(text(barLeft + width + 6, barY + barHeight * 0.85, item.reading, { variant: 'value', layout }));
      }
      /* A second figure in the same sentence is the paired reading, drawn as a
       * lighter bar under the first. */
      if (options.paired === true && item.quantities.length > 1) {
        const second = item.quantities[1];
        /* Only when it measures the same kind of thing. Energy per litre
         * against energy per kilogram is two axes, and drawing the second one
         * against the first one's scale would say something untrue about
         * hydrogen. */
        const secondValue = second.dimension === context.dimension ? second.base ?? second.value : null;
        if (Number.isFinite(secondValue) && secondValue >= 0) {
          const secondWidth = Math.max(2, (secondValue / largest) * barMax);
          node.append(box(barLeft, barY + barHeight + 2, secondWidth, barHeight * 0.6, 'visual__box visual__box--bar-2'));
        }
      }
    } else if (item.reading) {
      node.append(text(barLeft, barY + barHeight * 0.85, item.reading, { variant: 'value', layout }));
    }
  });

  /* The origin every bar starts from. Without it a set of bars is a set of
   * lengths rather than a set of quantities. */
  if (values) {
    node.append(rule(barLeft, top, barLeft, top + context.items.length * rowHeight - layout.gap, 'visual__axis'));
    const caption = options.axis === 'time' ? 'bars at true relative duration' : 'bars from a common zero';
    svgRoot.append(axisLabel(left, height - layout.pad * 0.4, caption, { layout }));
  }

  svgRoot.append(node);
  return svgRoot;
}
