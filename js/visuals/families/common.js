/* What the nine families share.
 *
 * Each family exports one `draw(context)` and returns a finished svg element.
 * The frame, the choice between a true scale layout and an even one, and the
 * small pieces of furniture every drawing needs are here so that nine files do
 * not each grow their own version of them.
 */

import { positions } from '../quantity.js';
import { arrow, box, dot, group, innerWidth, polyline, root, round, rule, text, textBlock, textWidth, wrap } from '../svg.js';

export { arrow, box, dot, group, innerWidth, polyline, round, rule, text, textBlock, textWidth, wrap };

/** The svg root for a drawing of a given height. */
export function frame(context, height) {
  return root({
    layout: context.layout,
    height,
    title: context.title,
    description: context.description,
  });
}

/**
 * Where each item sits on an axis, as a fraction from 0 to 1.
 *
 * True positions when every item measures the same kind of thing, even spacing
 * when they do not. `scale` is passed through to the quantity module, except
 * for temperature and for a `year`, which are interval scales: a ratio between
 * two of their values means nothing, so they are always spaced evenly along
 * their range rather than logarithmically.
 */
export function axisPositions(context, scale = 'auto') {
  const quantities = context.items.map((item) => item.quantity);
  const even = context.items.map((_, index) => (
    context.items.length === 1 ? 0.5 : index / (context.items.length - 1)
  ));

  if (!context.dimension) return { fractions: even, trueScale: false };

  const interval = context.dimension === 'temperature' || context.dimension === 'year';
  const found = positions(quantities, interval ? 'linear' : scale);
  if (!found) return { fractions: even, trueScale: false };

  /* A true scale layout that stacks two marks on top of one another is worse
   * than an even one, so the drawing keeps a floor between neighbours. */
  const sorted = [...found].sort((a, b) => a - b);
  const tightest = sorted.slice(1).reduce((low, value, index) => Math.min(low, value - sorted[index]), 1);
  if (tightest < 0.02 && context.items.length > 3) return { fractions: even, trueScale: false };

  return { fractions: found, trueScale: true };
}

/** An item's figure, ready to set in the monospace face, or null. */
export function readingOf(item) {
  if (item.range) return `${item.range.low.value} to ${item.range.high.reading}`;
  return item.reading;
}

/**
 * A label with its figure beneath it, as a block.
 *
 * The two are drawn together everywhere in the product, so the rule that a
 * measured value renders in the monospace face is applied in one place rather
 * than at forty call sites.
 */
export function labelBlock(x, y, item, { layout, maxWidth, anchor = 'start', withGloss = true }) {
  const node = group('visual__labelling');
  let bottom = y;

  const heading = textBlock(x, y, item.label, { maxWidth, layout, anchor, variant: 'label', maxLines: 2 });
  node.append(heading.node);
  bottom = y + heading.height;

  const reading = readingOf(item);
  if (reading) {
    node.append(text(x, bottom + layout.size.value * 0.15, reading, { variant: 'value', anchor, layout }));
    bottom += layout.size.value * 1.15;
  }

  if (withGloss && item.gloss) {
    const note = textBlock(x, bottom + layout.size.small * 0.2, item.gloss, {
      maxWidth,
      layout,
      anchor,
      variant: 'small',
      maxLines: 2,
    });
    node.append(note.node);
    bottom += note.height + layout.size.small * 0.2;
  }

  return { node, height: bottom - y };
}

/** A caption line under a drawing, used where a family needs to name an axis. */
export function axisLabel(x, y, content, { layout, anchor = 'start' }) {
  return text(x, y, content, { variant: 'small', anchor, layout, className: 'visual__axis-label' });
}

/**
 * A rectangle carrying a label, the piece four families are built from.
 *
 * Returns the group and nothing else: the caller already knows the geometry it
 * asked for, and a panel that reported its own height would invite two sources
 * of truth about where the next one goes.
 */
export function panel(x, y, width, height, item, { layout, tone = '' }) {
  const node = group('visual__panel');
  node.append(box(x, y, width, height, `visual__box${tone ? ` visual__box--${tone}` : ''}`));

  const inset = Math.min(10, width * 0.08);
  const block = labelBlock(x + inset, y + inset + layout.size.label * 0.85, item, {
    layout,
    maxWidth: width - inset * 2,
  });
  node.append(block.node);
  return node;
}
