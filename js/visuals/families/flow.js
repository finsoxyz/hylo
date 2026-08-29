/* Nodes joined by links.
 *
 * Four kinds: the two chain diagrams that take base units out to derived ones,
 * the numbered sequence strip, and the annotated string that sets a coded
 * report across the top and hangs an explanation under each of its groups.
 *
 * The chains carry no numbers on their links, and that is deliberate on the
 * content side rather than a limitation here: the point of the coherence chain
 * is that no line between two metric units carries a conversion factor, so a
 * link is drawn as a plain arrow and nothing is written on it.
 *
 * At the narrow layout a chain runs down the page instead of across. A four
 * node chain squeezed into 420 units of width would give each node fifty of
 * them, which is not enough for a word.
 */

import {
  arrow,
  frame,
  group,
  innerWidth,
  panel,
  panelRoom,
  rule,
  text,
  textBlock,
} from './common.js';

/** The coded string a `string` drawing is built around. */
function stringSource(context) {
  const longest = context.mono
    .filter((value) => typeof value === 'string')
    .sort((a, b) => b.length - a.length)[0];
  return longest ?? '';
}

function drawString(context) {
  const { layout } = context;
  const inner = innerWidth(layout);
  const left = layout.pad;

  const source = stringSource(context);
  const top = layout.pad + layout.size.value;
  const coded = textBlock(left, top, source, {
    maxWidth: inner,
    layout,
    variant: 'value',
    maxLines: 4,
    lineHeight: 1.5,
  });

  const rowHeight = layout.size.label * 1.35 + layout.size.small * 1.35 + layout.gap * 0.7;
  const listTop = top + coded.height + layout.gap;
  const height = listTop + context.items.length * rowHeight + layout.pad;

  const svgRoot = frame(context, height);
  const node = group('visual__string');
  node.append(coded.node);
  node.append(rule(left, listTop - layout.gap * 0.6, left + inner, listTop - layout.gap * 0.6, 'visual__rule'));

  /* One row per group, in reading sequence, so the fixed structure of the
   * report is visible as a shape before any of it is understood. */
  context.items.forEach((item, index) => {
    const y = listTop + index * rowHeight + layout.size.label;
    node.append(text(left, y, item.label, { variant: 'value', layout }));
    if (item.gloss) {
      const gloss = textBlock(left, y + layout.size.small * 1.35, item.gloss, {
        maxWidth: inner,
        layout,
        variant: 'small',
        maxLines: 1,
      });
      node.append(gloss.node);
    }
  });

  svgRoot.append(node);
  return svgRoot;
}

function drawTree(context) {
  const { layout } = context;
  const inner = innerWidth(layout);
  const left = layout.pad;

  /* The first half of the elements are the roots and the rest hang below
   * them. Every tree specification in the course is written that way: the
   * base units first, then what is derived from them. */
  const split = Math.ceil(context.items.length / 2);
  const roots = context.items.slice(0, split);
  const leaves = context.items.slice(split);

  const gap = layout.gap * 0.7;
  const rootWidth = (inner - gap * (roots.length - 1)) / Math.max(1, roots.length);
  const leafWidth = (inner - gap * (leaves.length - 1)) / Math.max(1, leaves.length);

  /* Every node in a row is drawn the same depth, and that depth is whatever
   * the deepest thing in it needs. A fixed guess of two label lines and one
   * gloss line is right until a symbol wraps, and then the last row of the
   * drawing hangs below its own viewBox. `kg per m cubed` is that symbol. */
  const room = (item, width) => panelRoom(width, item, { layout });
  const nodeHeight = Math.max(
    layout.size.label * 1.35 * 2 + layout.size.small * 1.35 + gap,
    ...roots.map((item) => room(item, rootWidth)),
    ...leaves.map((item) => room(item, leafWidth)),
  );
  const top = layout.pad;
  const leafTop = top + nodeHeight + layout.gap * 2.2;
  const height = leafTop + nodeHeight + layout.pad;

  const svgRoot = frame(context, height);
  const tree = group('visual__tree');

  roots.forEach((item, index) => {
    const x = left + index * (rootWidth + gap);
    tree.append(panel(x, top, rootWidth, nodeHeight, item, { layout, tone: 'shape' }));
  });

  leaves.forEach((item, index) => {
    const x = left + index * (leafWidth + gap);
    tree.append(panel(x, leafTop, leafWidth, nodeHeight, item, { layout }));

    /* Each derived quantity is joined to the root above it. The line carries
     * no label, because there is no factor on it to write. */
    const fromX = left + Math.min(roots.length - 1, index) * (rootWidth + gap) + rootWidth / 2;
    tree.append(rule(fromX, top + nodeHeight, x + leafWidth / 2, leafTop, 'visual__leader'));
  });

  svgRoot.append(tree);
  return svgRoot;
}

export function draw(context) {
  const { layout, options } = context;
  if (options.shape === 'string') return drawString(context);
  if (options.shape === 'tree') return drawTree(context);

  const inner = innerWidth(layout);
  const left = layout.pad;
  const down = layout.stack;

  const gap = layout.gap * 1.6;
  const count = context.items.length;
  const nodeWidth = down ? inner : (inner - gap * (count - 1)) / count;
  const nodeHeight = Math.max(
    layout.size.label * 1.35 * 2 + layout.size.value * 1.3 + layout.size.small * 1.35 + gap * 0.5,
    ...context.items.map((item) => panelRoom(nodeWidth, item, { layout })),
  );

  const top = layout.pad;
  const height = down
    ? top + count * (nodeHeight + gap) - gap + layout.pad
    : top + nodeHeight + layout.pad;

  const svgRoot = frame(context, height);
  const chain = group('visual__chain');

  context.items.forEach((item, index) => {
    const x = down ? left : left + index * (nodeWidth + gap);
    const y = down ? top + index * (nodeHeight + gap) : top;

    chain.append(panel(x, y, nodeWidth, nodeHeight, item, { layout, tone: index === 0 ? 'shape' : '' }));

    if (options.numbered === true) {
      chain.append(text(x + nodeWidth - 8, y + layout.size.small * 1.6, String(index + 1), {
        variant: 'small',
        anchor: 'end',
        layout,
      }));
    }

    if (index === 0) return;
    /* The link. Down the page at the narrow layout, across it at the wide one. */
    if (down) {
      chain.append(arrow(x + nodeWidth / 2, y - gap + 3, x + nodeWidth / 2, y - 3, {}));
    } else {
      chain.append(arrow(x - gap + 3, y + nodeHeight / 2, x - 3, y + nodeHeight / 2, {}));
    }
  });

  svgRoot.append(chain);
  return svgRoot;
}
