/* Scale traveller.
 *
 * BUILD.md section 6, exploration 1: continuous zoom from a millimetre to a
 * hundred kilometres, with objects appearing at true size as the learner
 * passes them. That section also records what this is not. An axis carrying
 * the whole course was tried on every screen and cut, because it was
 * unreadable and needed a legend. It works here because it is a place you go
 * to and play with, one scale at a time, with nothing else competing for the
 * screen.
 *
 * Nothing here is scored and nothing is written. The module never sees the
 * store.
 */

import { el } from '../render/dom.js';
import { toBaseUnit } from '../ranges.js';
import { clamp, createSlider, figure, svg } from './parts.js';

/* Eight decades, a millimetre to a hundred kilometres, at a hundred steps
 * each. One arrow press is a hundredth of a decade, which is about 2.3% of the
 * current size: fine enough that the travel reads as continuous. */
export const LOW_POWER = -3;
export const HIGH_POWER = 5;
const STEPS_PER_DECADE = 100;
export const STEPS = (HIGH_POWER - LOW_POWER) * STEPS_PER_DECADE;

/* The frame is three times the size being looked at, so the thing at the
 * current scale fills a third of it and has room either side to be compared
 * against. */
const FRAME_MULTIPLE = 3;

/* Below a two hundredth of the frame an object is a hairline with a label
 * longer than the object. It has not gone anywhere; it is off the bottom of
 * this scale, and zooming in is how the learner reaches it. */
const SMALLEST_VISIBLE = 1 / 200;

/* Six is what fits at 402px without the labels colliding. */
const MOST_SHOWN = 6;

/** The size in metres at a position on the track. */
export function positionToMetres(position) {
  const t = clamp(position, 0, STEPS) / STEPS_PER_DECADE;
  return 10 ** (LOW_POWER + t);
}

/** The position nearest a size in metres. */
export function metresToPosition(metres) {
  if (!(metres > 0)) return 0;
  return Math.round(clamp((Math.log10(metres) - LOW_POWER) * STEPS_PER_DECADE, 0, STEPS));
}

/** How wide the frame is, in metres, at a given size. */
export function frameSpanFor(metres) {
  return metres * FRAME_MULTIPLE;
}

/**
 * The objects that can be drawn at this scale, largest first.
 *
 * Anything wider than the frame is off the sides and anything under a two
 * hundredth of it is a line too thin to read. Both are the point of the
 * control: the way to see them is to travel.
 */
export function visibleObjects(metres, objects = []) {
  const span = frameSpanFor(metres);
  return objects
    .filter((object) => object.metres <= span && object.metres >= span * SMALLEST_VISIBLE)
    .sort((a, b) => b.metres - a.metres)
    .slice(0, MOST_SHOWN);
}

/* The decimal ladder, which is a move inside one unit rather than a
 * conversion. BUILD.md section 6 calls this the property that makes intuition
 * possible at all. */
const LADDER = [
  { at: 1000, unit: 'km', factor: 1000 },
  { at: 1, unit: 'm', factor: 1 },
  { at: 0.01, unit: 'cm', factor: 0.01 },
  { at: 0, unit: 'mm', factor: 0.001 },
];

/** A size in metres written on the rung of the ladder a person would use. */
export function readScale(metres) {
  const rung = LADDER.find((step) => metres >= step.at) ?? LADDER.at(-1);
  const value = metres / rung.factor;
  const decimals = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return { number: String(Number(value.toFixed(decimals))), unit: rung.unit };
}

function toMetres(object) {
  return { ...object, metres: toBaseUnit(object.value, object.unit) };
}

/* ------------------------------------------------------------------------ */

export function build({ lesson }) {
  const objects = (lesson.objects ?? []).map(toMetres).filter((object) => object.metres > 0);

  const root = el('div', 'explore explore--scale');
  root.dataset.testid = 'explore-scale-traveller';

  const head = el('div', 'explore__head');
  const label = el('p', 'section-label', 'Looking at');
  const size = el('p', 'explore__reading');
  const sizeValue = el('span', 'value');
  const sizeNumber = el('span', 'value__number', '');
  const sizeUnit = el('span', 'unit', '');
  sizeValue.append(sizeNumber, sizeUnit);
  size.append(sizeValue);
  head.append(label, size);

  const frame = figure('0 0 300 30', 'Objects drawn at true size against each other');
  const listLabel = el('p', 'section-label', 'In frame, largest first');
  const list = el('ul', 'explore__list');
  list.dataset.testid = 'scale-objects';
  /* The drawing carries the comparison and the list carries the figures. A
   * screen reader gets the list; it is not a duplicate of the drawing so much
   * as the part of it that can be read aloud. */
  const empty = el('p', 'action-note', 'Nothing in the set is this size. Travel up or down to find something.');

  function describe(position) {
    const metres = positionToMetres(position);
    const reading = readScale(metres);
    const shown = visibleObjects(metres, objects);
    const nearest = shown[0];
    const where = nearest ? `, showing ${nearest.label}` : ', nothing in frame';
    return `${reading.number} ${reading.unit}${where}`;
  }

  function paint(position) {
    const metres = positionToMetres(position);
    const span = frameSpanFor(metres);
    const reading = readScale(metres);
    sizeNumber.textContent = reading.number;
    sizeUnit.textContent = reading.unit;

    const shown = visibleObjects(metres, objects);
    frame.replaceChildren();
    list.replaceChildren();
    empty.hidden = shown.length > 0;

    /* The drawing grows a row at a time rather than dividing a fixed height
     * between however many objects are in frame. Six rows squeezed into the
     * height one row had was unreadable at 380px, and every bar is drawn from
     * the same left edge, so the comparison survives the extra space.
     *
     * There is no text in the drawing. An SVG scales its type along with
     * everything else, so a label set to read at 402px was two centimetres
     * tall at 1280, and the list underneath already names every bar in the
     * same sequence. */
    const rowHeight = 16;
    frame.setAttribute('viewBox', `0 0 300 ${Math.max(shown.length, 1) * rowHeight + 6}`);

    shown.forEach((object, index) => {
      const width = (object.metres / span) * 280;
      const top = 4 + index * rowHeight;
      frame.append(svg('rect', {
        x: 10,
        y: top,
        width: Math.max(width, 1),
        height: 9,
        class: 'explore__bar',
      }));

      const item = el('li', 'explore__list-item');
      item.append(el('span', 'explore__list-label', object.label));
      const measured = el('span', 'value');
      measured.append(
        el('span', 'value__number', String(object.value)),
        el('span', 'unit', object.unit),
      );
      item.append(measured);
      if (object.note) item.append(el('span', 'explore__list-note', object.note));
      list.append(item);
    });
  }

  const slider = createSlider({
    label: 'Travel',
    min: 0,
    max: STEPS,
    value: metresToPosition(1),
    coarse: STEPS_PER_DECADE,
    testid: 'scale-slider',
    describe,
    onInput: paint,
  });

  const hint = el(
    'p',
    'action-note',
    'Drag, or use the arrow keys. Hold shift to move a whole factor of ten at a time.',
  );

  paint(slider.get());
  root.append(head, frame, slider.element, hint, listLabel, list, empty);

  return { element: root, destroy() {} };
}
