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
 * Where a run of text should be anchored so that it reads against `x` without
 * running out of the drawing.
 *
 * Every family that writes a label against a mark needs this, and the naive
 * version, choosing the anchor from the mark's fraction along the axis, gets
 * it wrong in both directions: a short label near the end is pushed off its
 * mark for no reason, and a long one just inside the threshold still spills.
 * The anchor is a question about the width of the string, so it is answered
 * from the width of the string. `x` is never moved, which is what keeps the
 * text tied to the thing it labels.
 */
export function anchorAt(x, halfWidth, left, right) {
  if (x - halfWidth < left) return 'start';
  if (x + halfWidth > right) return 'end';
  return 'middle';
}

/**
 * Centres for a row of labels that must not overlap one another.
 *
 * Marks at their true positions are frequently closer together than the words
 * naming them, and two strings drawn on top of each other say less than one.
 * Each entry gives where it wants to sit and how wide it is; the sweep runs
 * left to right opening the minimum gap between neighbours, then right to left
 * to pull the row back inside `right`, and returns the adjusted centres in the
 * order given.
 *
 * Only the separation between neighbours is enforced, never a margin against
 * the ends: a run of text at the far end of an axis is anchored to hang inward
 * from its mark rather than centred on it, so reserving half its width there
 * would push the first and last marks off the ends of the line they date.
 *
 * Where the row is wider than the space it has, the entries are spread evenly
 * across the whole of it: the positions stop meaning anything at that point,
 * and an even row at least remains readable.
 */
export function spreadAlong(entries, { left, right, gap = 6 }) {
  const centres = new Array(entries.length);
  if (entries.length === 0) return centres;

  const order = entries.map((_, index) => index).sort((a, b) => entries[a].x - entries[b].x);
  const between = (a, b) => (entries[a].width + entries[b].width) / 2 + gap;

  const needed = order.slice(1).reduce((sum, index, at) => sum + between(order[at], index), 0);
  if (needed > right - left) {
    const step = (right - left) / entries.length;
    order.forEach((index, at) => { centres[index] = left + step * (at + 0.5); });
    return centres;
  }

  order.forEach((index, at) => {
    const wanted = Math.max(entries[index].x, left);
    centres[index] = at === 0 ? wanted : Math.max(wanted, centres[order[at - 1]] + between(order[at - 1], index));
  });

  for (let at = order.length - 1; at >= 0; at -= 1) {
    const index = order[at];
    const ceiling = at === order.length - 1
      ? right
      : centres[order[at + 1]] - between(index, order[at + 1]);
    centres[index] = Math.max(left, Math.min(centres[index], ceiling));
  }

  return centres;
}

/** How many lines `content` takes at `maxWidth`, never more than `maxLines`. */
function lineCount(content, maxWidth, fontSize, variant, maxLines) {
  if (!content) return 0;
  return Math.min(maxLines, wrap(content, maxWidth, fontSize, variant).length);
}

/**
 * The height `labelBlock` will occupy, without building it.
 *
 * A family has to know how tall a row is before it can decide where the next
 * one starts, and the only honest answer counts the lines the label actually
 * wraps to. Guessing at two lines and a gloss is what puts the last row of a
 * drawing below its own viewBox. This mirrors `labelBlock` exactly: change one
 * and change the other.
 */
export function labelBlockRoom(item, { layout, maxWidth, withGloss = true }) {
  const labelLines = lineCount(item.label, maxWidth, layout.size.label, 'label', 2);
  const glossLines = withGloss
    ? lineCount(item.gloss, maxWidth, layout.size.small, 'small', 2)
    : 0;

  return layout.size.label * 1.35 * labelLines
    + (readingOf(item) ? layout.size.value * 1.15 : 0)
    + (glossLines > 0 ? layout.size.small * 1.35 * glossLines + layout.size.small * 0.2 : 0);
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

/**
 * A caption line under a drawing, used where a family needs to name an axis.
 *
 * The room it is given is one line, at the bottom of a height the family has
 * already committed to, so a caption too long for the narrow layout cannot
 * wrap: it would run out of the side of the drawing instead. It is trimmed to
 * what fits, measured against the face that actually renders it.
 */
export function axisLabel(x, y, content, { layout, anchor = 'start', maxWidth } = {}) {
  const room = maxWidth ?? innerWidth(layout);
  const words = String(content).split(/\s+/).filter(Boolean);
  let fitted = String(content);
  while (words.length > 1 && textWidth(fitted, layout.size.small, 'caption') > room) {
    words.pop();
    fitted = `${words.join(' ').replace(/[,;:.]$/, '')}...`;
  }
  return text(x, y, fitted, { variant: 'small', anchor, layout, className: 'visual__axis-label' });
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

  const inset = panelInset(width);
  const block = labelBlock(x + inset, y + inset + layout.size.label * 0.85, item, {
    layout,
    maxWidth: width - inset * 2,
  });
  node.append(block.node);
  return node;
}

/** The margin `panel` keeps between its box and the words inside it. */
export function panelInset(width) {
  return Math.min(10, width * 0.08);
}

/**
 * The height a panel of a given width needs to hold an item's labelling.
 *
 * `panel` still reports nothing about itself, for the reason given above. This
 * asks the same question of the same inputs before either of them is drawn,
 * which is what lets a family size a row of panels from the tallest thing any
 * of them carries rather than from an assumption about how a label wraps.
 */
export function panelRoom(width, item, { layout }) {
  const inset = panelInset(width);
  return inset * 2
    + layout.size.label * 0.85
    + labelBlockRoom(item, { layout, maxWidth: width - inset * 2 });
}
