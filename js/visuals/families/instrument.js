/* The three drawings that are a picture of a thing rather than of a set.
 *
 * The airspeed indicator with its arcs, the flight envelope with its two
 * closing boundaries, and the wind vectors resolved against a runway. They are
 * one family because each is a shape the learner will meet in the world, and
 * because each takes its figures from the same place: the ranges and angles in
 * the specification.
 *
 * The dial puts an arc at its true angular position when the boundaries parse,
 * which they do for the airspeed indicator: the arcs are written as speed
 * ranges and the whole point of the drawing is where they sit relative to one
 * another around the face.
 */

import {
  axisLabel,
  arrow,
  dot,
  frame,
  group,
  innerWidth,
  polyline,
  round,
  rule,
  text,
  textBlock,
} from './common.js';

import { svg } from '../svg.js';

/* The dial runs from the bottom left round to the bottom right, the way an
 * airspeed indicator does, leaving a gap at the bottom. */
const DIAL_START = 150;
const DIAL_SWEEP = 240;

function polar(cx, cy, radius, degrees) {
  const radians = ((degrees - 90) * Math.PI) / 180;
  return [cx + radius * Math.cos(radians), cy + radius * Math.sin(radians)];
}

/** An arc of the dial, from one angle to another, as a stroked path. */
function arc(cx, cy, radius, fromDegrees, toDegrees, className) {
  const [x1, y1] = polar(cx, cy, radius, fromDegrees);
  const [x2, y2] = polar(cx, cy, radius, toDegrees);
  const large = Math.abs(toDegrees - fromDegrees) > 180 ? 1 : 0;
  return svg('path', {
    d: `M${round(x1)} ${round(y1)} A${round(radius)} ${round(radius)} 0 ${large} 1 ${round(x2)} ${round(y2)}`,
    class: className,
  });
}

/** The legend every instrument drawing carries under it. */
function legend(context, x, y, width, { readings = true } = {}) {
  const { layout } = context;
  const node = group('visual__legend');
  const rowHeight = layout.size.label * 1.35 + layout.size.value * 1.25 + layout.gap * 0.4;

  context.items.forEach((item, index) => {
    const rowY = y + index * rowHeight + layout.size.label;
    const heading = textBlock(x, rowY, item.label, { maxWidth: width * 0.55, layout, variant: 'label', maxLines: 1 });
    node.append(heading.node);
    const reading = item.range ? `${item.range.low.value} to ${item.range.high.reading}` : item.reading;
    if (readings && reading) {
      node.append(text(x + width, rowY, reading, { variant: 'value', anchor: 'end', layout }));
    } else if (item.gloss) {
      const gloss = textBlock(x + width, rowY, item.gloss, {
        maxWidth: width * 0.42,
        layout,
        anchor: 'end',
        variant: 'small',
        maxLines: 2,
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
  const shape = options.shape ?? 'face';

  const figureHeight = shape === 'face' ? (layout.stack ? 250 : 300) : (layout.stack ? 190 : 230);
  const top = layout.pad;
  const rowHeight = layout.size.label * 1.35 + layout.size.value * 1.25 + layout.gap * 0.4;
  const height = top + figureHeight + layout.gap * 1.4 + context.items.length * rowHeight + layout.pad + layout.size.small;

  const svgRoot = frame(context, height);
  const node = group('visual__instrument');

  const values = context.items
    .flatMap((item) => (item.range ? [item.range.low, item.range.high] : item.quantity ? [item.quantity] : []))
    .map((quantity) => quantity.base ?? quantity.value)
    .filter((value) => Number.isFinite(value));
  const low = values.length > 0 ? Math.min(...values) : 0;
  const high = values.length > 0 ? Math.max(...values) : 1;
  const spread = high - low;
  const angleFor = (value) => DIAL_START + (spread > 0 ? (value - low) / spread : 0.5) * DIAL_SWEEP;

  if (shape === 'face') {
    const cx = left + inner / 2;
    const cy = top + figureHeight / 2;
    /* Room outside the face for the two marks that are not on a real
     * instrument, which are set beyond the rim on their own leaders. */
    const radius = Math.min(inner, figureHeight) / 2 - layout.size.value * 2.6;

    node.append(svg('circle', { cx: round(cx), cy: round(cy), r: round(radius + 6), class: 'visual__dial' }));

    /* Arcs step inward, one ring per arc. On the instrument itself they sit on
     * one ring in four colours; this product has one accent and no colour
     * coding, so overlapping ranges are separated by radius instead. Without
     * that, the green arc would cover the white one entirely. */
    let ring = 0;
    let outside = 0;
    context.items.forEach((item, index) => {
      if (item.range) {
        const from = angleFor(item.range.low.base ?? item.range.low.value);
        const to = angleFor(item.range.high.base ?? item.range.high.value);
        node.append(arc(cx, cy, radius - ring * 11, from, to, `visual__arc visual__arc--${ring % 3}`));
        ring += 1;
      } else if (item.quantity) {
        const angle = angleFor(item.quantity.base ?? item.quantity.value);
        const [x1, y1] = polar(cx, cy, radius - 34, angle);
        /* Two marks a few knots apart would write their readings on top of one
         * another, so every second one is set further out. */
        const reach = radius + 12 + (outside % 2) * layout.size.value * 1.5;
        outside += 1;
        const [x2, y2] = polar(cx, cy, reach - 4, angle);
        node.append(rule(x1, y1, x2, y2, 'visual__tick'));
        node.append(text(...polar(cx, cy, reach + layout.size.value * 0.8, angle), item.reading ?? item.label, {
          variant: 'value',
          anchor: 'middle',
          layout,
        }));
      }
    });
  } else if (shape === 'envelope') {
    /* Two boundaries closing on one another as they climb, with the gap
     * between them shaded and a point marked inside it. */
    const rightEdge = left + inner;
    const baseY = top + figureHeight;
    node.append(rule(left, top, left, baseY, 'visual__axis'));
    node.append(rule(left, baseY, rightEdge, baseY, 'visual__axis'));

    const stallPoints = [];
    const machPoints = [];
    const steps = 24;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const y = baseY - t * figureHeight * 0.92;
      stallPoints.push([left + inner * (0.16 + t * 0.3), y]);
      machPoints.push([left + inner * (0.9 - t * 0.32), y]);
    }
    node.append(polyline(stallPoints, 'visual__line visual__line--0'));
    node.append(polyline(machPoints, 'visual__line visual__line--1'));
    node.append(polyline([...stallPoints, ...machPoints.reverse()], 'visual__envelope'));
    node.append(dot(left + inner * 0.5, baseY - figureHeight * 0.72, 4, 'visual__mark visual__mark--2'));
  } else {
    /* Vectors from one origin, at the angles the labels name, each resolved
     * into the two components under it. */
    const originX = left + inner * 0.5;
    const baseY = top + figureHeight - layout.size.label * 1.6;
    node.append(rule(left, baseY, left + inner, baseY, 'visual__axis'));
    const reach = Math.min(inner * 0.42, figureHeight - layout.size.label * 3);

    context.items.forEach((item, index) => {
      const degrees = Number((/(\d{1,3})\s*(?:degrees|°)/.exec(item.label) ?? [])[1]);
      if (!Number.isFinite(degrees)) return;
      const radians = (degrees * Math.PI) / 180;
      const endX = originX + Math.sin(radians) * reach;
      const endY = baseY - Math.cos(radians) * reach;
      node.append(arrow(originX, baseY, endX, endY, { className: `visual__line visual__line--${index % 3}` }));
      node.append(rule(endX, endY, endX, baseY, 'visual__leader'));
      node.append(text(endX, endY - 6, `${degrees}°`, { variant: 'value', anchor: 'middle', layout }));
    });
  }

  /* The vector drawing's figures are fractions of a wind rather than measured
   * quantities, so its list carries the sentence the specification wrote
   * instead of a number that would read as a speed. */
  const list = legend(context, left, top + figureHeight + layout.gap * 1.4, inner, { readings: shape !== 'vector' });
  node.append(list.node);

  if (shape === 'face' && spread > 0) {
    svgRoot.append(axisLabel(left, height - layout.pad * 0.4, 'arcs at their true angular positions', { layout }));
  }

  svgRoot.append(node);
  return svgRoot;
}
