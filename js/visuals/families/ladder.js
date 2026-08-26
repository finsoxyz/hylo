/* Rungs, read from the top down.
 *
 * Seven kinds: the decimal ladder that writes one quantity at every prefix, the
 * interval ladder, the map from a quantity to the unit it is usually said in,
 * and the four vertical profiles that run from the ground upward.
 *
 * The two halves of the family differ in what the vertical position means. A
 * profile puts a rung at its true height, so the compression of everyday
 * flying against the top of the column is visible. A ladder spaces its rungs
 * evenly, because the steps between them are equal by construction and drawing
 * a decade ladder to true scale would put six of its seven rungs on the floor.
 *
 * The figures are set right against one column so the decimal points line up
 * down the drawing. That is the whole point of the prefix ladder: the digits
 * stay put and the point moves.
 */

import {
  axisLabel,
  axisPositions,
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
  const right = left + inner;

  const profile = options.profile === true;
  const items = context.items;

  /* The column the figures are set against. Wide enough for the longest one
   * the layout can produce, and never more than half the drawing. */
  const valueColumn = Math.min(inner * 0.42, layout.size.value * 0.62 * 12);
  const labelWidth = inner - valueColumn - layout.gap;

  /* Two lines of label, one of gloss, and the space a rung needs under it. */
  const rowHeight = layout.size.label * 2.7 + layout.size.small * 1.35 + layout.gap * 0.8;
  const bodyHeight = Math.max(items.length * rowHeight, profile ? items.length * rowHeight : 0);
  const top = layout.pad + layout.size.label;
  const height = top + bodyHeight + layout.pad;

  const svgRoot = frame(context, height);
  const rungs = group('visual__rungs');

  /* A profile is a height axis, so it gets a spine on the left and its rungs
   * sit at their true fraction of the column. */
  const { fractions, trueScale } = axisPositions(context, 'linear');
  const spineX = left + 6;

  if (profile) rungs.append(rule(spineX, top, spineX, top + bodyHeight, 'visual__axis'));

  items.forEach((item, index) => {
    /* Evenly spaced by default. On a true profile the rung climbs the column,
     * with the largest figure at the top, which is how height reads. */
    const evenY = top + index * rowHeight + layout.size.label;
    const trueY = top + (1 - fractions[index]) * (bodyHeight - rowHeight) + layout.size.label;
    const y = profile && trueScale ? trueY : evenY;

    const textLeft = profile ? spineX + layout.gap : left;
    const heading = textBlock(textLeft, y, item.label, {
      maxWidth: labelWidth,
      layout,
      variant: 'label',
      maxLines: 2,
    });
    rungs.append(heading.node);

    if (item.gloss) {
      const note = textBlock(textLeft, y + heading.height, item.gloss, {
        maxWidth: labelWidth,
        layout,
        variant: 'small',
        maxLines: 1,
      });
      rungs.append(note.node);
    }

    const reading = item.reading ?? (item.range ? item.range.high.reading : null);
    if (reading) {
      rungs.append(text(right, y, reading, { variant: 'value', anchor: 'end', layout }));
    }

    /* The rung itself: a hairline under the row, running the full width, which
     * is what ties a label on the left to a figure on the right. */
    const ruleY = y + heading.height + (item.gloss ? layout.size.small * 1.35 : 0) + layout.gap * 0.25;
    rungs.append(rule(textLeft, ruleY, right, ruleY, 'visual__rung'));
    if (profile) {
      const tickY = y - layout.size.label * 0.3;
      rungs.append(rule(spineX - 5, tickY, spineX + 5, tickY, 'visual__tick'));
    }
  });

  if (profile && trueScale) {
    svgRoot.append(axisLabel(left, height - layout.pad * 0.4, 'true vertical scale', { layout }));
  }

  svgRoot.append(rungs);
  return svgRoot;
}
