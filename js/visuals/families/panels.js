/* Cases set beside one another.
 *
 * Eleven kinds, from the two panel before and after pairs to the four and five
 * panel sets that walk through a decision. The drawing is a grid: one panel per
 * element, each carrying the name of the case, its figure, and a short gloss
 * where the specification had one that was written for the learner rather than
 * for the illustrator.
 *
 * Two variants earn their own geometry. `overlay` draws the cases on top of one
 * another from a shared corner, which is what a drawing means when it says one
 * shape is laid over another and covers about half of it. `dimensioned` adds a
 * dimension line under each panel, ticked at both ends, carrying the figure.
 */

import {
  box,
  frame,
  group,
  innerWidth,
  labelBlock,
  panel,
  readingOf,
  rule,
  text,
  wrap,
} from './common.js';

/** How many panels sit across the drawing. */
function columnsFor(context) {
  const asked = context.options.columns ?? 0;
  const count = context.items.length;
  if (asked > 0) return Math.min(asked, count);
  if (context.layout.stack) return count <= 2 ? count : 2;
  return count <= 3 ? count : Math.ceil(count / 2);
}

/** A dimension line with a tick at each end, carrying a figure. */
function dimensionLine(x, y, width, reading, layout) {
  const node = group('visual__dimension');
  node.append(rule(x, y, x + width, y, 'visual__rule'));
  node.append(rule(x, y - 4, x, y + 4, 'visual__tick'));
  node.append(rule(x + width, y - 4, x + width, y + 4, 'visual__tick'));
  if (reading) {
    node.append(text(x + width / 2, y + layout.size.value * 1.1, reading, {
      variant: 'value',
      anchor: 'middle',
      layout,
    }));
  }
  return node;
}

function drawOverlay(context) {
  const { layout } = context;
  const inner = innerWidth(layout);
  const left = layout.pad;

  const frameSide = Math.min(inner, layout.stack ? 230 : 300);
  const rowHeight = layout.size.label * 1.35 + layout.size.value * 1.3 + layout.gap * 0.6;
  const listHeight = context.items.length * rowHeight;
  const top = layout.pad;
  const height = top + frameSide + layout.gap + listHeight + layout.pad;

  const svgRoot = frame(context, height);
  const shapes = group('visual__shapes');

  /* Each case is inset from the one before it, from a shared bottom left
   * corner, so what covers what is read from one place rather than two. */
  context.items.forEach((item, index) => {
    const shrink = 1 - index * (0.9 / Math.max(1, context.items.length));
    const width = frameSide * shrink;
    const boxHeight = frameSide * shrink * (index === 0 ? 1 : 0.72);
    shapes.append(box(left, top + frameSide - boxHeight, width, boxHeight,
      `visual__box visual__box--${index === 0 ? 'shape' : 'over'}`));
  });

  context.items.forEach((item, index) => {
    const y = top + frameSide + layout.gap + layout.size.label + index * rowHeight;
    const block = labelBlock(left, y, item, { layout, maxWidth: inner, withGloss: false });
    shapes.append(block.node);
  });

  svgRoot.append(shapes);
  return svgRoot;
}

export function draw(context) {
  const { layout, options } = context;
  if (options.overlay === true) return drawOverlay(context);

  const inner = innerWidth(layout);
  const left = layout.pad;
  const columns = Math.max(1, columnsFor(context));
  const rows = Math.ceil(context.items.length / columns);

  const gap = layout.gap;
  const panelWidth = (inner - gap * (columns - 1)) / columns;

  /* Every panel takes the height of the tallest, so a row of them reads as a
   * set rather than as a ragged edge. The tallest is measured from what the
   * panels actually carry: a pair with no figure and no gloss is two lines of
   * text and must not be drawn as an empty box four lines deep. */
  const inset = Math.min(10, panelWidth * 0.08);
  const contentHeight = (item) => {
    const labelLines = Math.min(2, wrap(item.label, panelWidth - inset * 2, layout.size.label).length);
    const glossLines = item.gloss
      ? Math.min(2, wrap(item.gloss, panelWidth - inset * 2, layout.size.small, 'small').length)
      : 0;
    return labelLines * layout.size.label * 1.35
      + (readingOf(item) ? layout.size.value * 1.15 : 0)
      + glossLines * layout.size.small * 1.35;
  };

  const panelHeight = Math.max(...context.items.map(contentHeight))
    + inset * 2
    + gap * 0.6
    + (options.dimensioned ? layout.size.value * 1.8 : 0);

  const top = layout.pad;
  const height = top + rows * (panelHeight + gap) - gap + layout.pad;

  const svgRoot = frame(context, height);
  const grid = group('visual__grid');

  context.items.forEach((item, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const x = left + column * (panelWidth + gap);
    const y = top + row * (panelHeight + gap);

    if (options.split === true) {
      /* A split drawing has no boxes. The two halves are divided by one rule,
       * which is the whole of its geometry. */
      const block = labelBlock(x, y + layout.size.label, item, { layout, maxWidth: panelWidth });
      grid.append(block.node);
      if (column > 0) grid.append(rule(x - gap / 2, y, x - gap / 2, y + panelHeight, 'visual__rule'));
    } else {
      grid.append(panel(x, y, panelWidth, panelHeight, item, { layout }));
    }

    if (options.dimensioned === true) {
      grid.append(dimensionLine(
        x + panelWidth * 0.1,
        y + panelHeight - layout.size.value * 1.4,
        panelWidth * 0.8,
        item.reading,
        layout,
      ));
    }
  });

  svgRoot.append(grid);
  return svgRoot;
}
