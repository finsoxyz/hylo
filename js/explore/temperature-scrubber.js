/* Temperature scrubber.
 *
 * BUILD.md section 6, exploration 2: drag from minus ten to forty five, and at
 * every value read what it feels like, what you would wear, and where it
 * occurs. Section 6 is also specific that temperature is taught as a band
 * structure rather than as a scale, which is what a native speaker of the unit
 * actually runs on: nobody thinks 21.4, they think room.
 *
 * The bar is drawn as separate blocks, one per band, with a hairline between
 * them. No gradient, per BUILD.md section 10, and a gradient would be wrong
 * here anyway: the bands have edges, and blurring them is the opposite of the
 * thing being taught.
 *
 * Nothing here is scored and nothing is written.
 */

import { el } from '../render/dom.js';
import { clamp, createSlider, figure, svg } from './parts.js';

export const LOW = -10;
export const HIGH = 45;

/* Whole degrees. A tenth of a degree is a reading an instrument takes, not a
 * judgement a person makes, and the band it falls in is the same either way. */
const STEP = 1;
const COARSE = 5;

/**
 * Which band holds a temperature.
 *
 * Bands are half open, so a value sits in exactly one of them, and the top
 * band keeps its own upper edge so that the end of the travel is not a gap.
 */
export function bandFor(celsius, bands = []) {
  if (bands.length === 0) return null;
  const found = bands.find((band) => celsius >= band.from && celsius < band.to);
  if (found) return found;
  const last = bands.reduce((high, band) => (band.to > high.to ? band : high), bands[0]);
  if (celsius >= last.to) return last;
  return bands.reduce((low, band) => (band.from < low.from ? band : low), bands[0]);
}

/** Where a temperature sits along the track, as a fraction. */
export function fractionFor(celsius) {
  return clamp((celsius - LOW) / (HIGH - LOW), 0, 1);
}

/* ------------------------------------------------------------------------ */

export function build({ lesson }) {
  const bands = (lesson.bands ?? []).slice().sort((a, b) => a.from - b.from);

  const root = el('div', 'explore explore--temperature');
  root.dataset.testid = 'explore-temperature-scrubber';

  const head = el('div', 'explore__head');
  const value = el('p', 'explore__reading');
  const valueWrap = el('span', 'value');
  const valueNumber = el('span', 'value__number', '');
  const valueUnit = el('span', 'unit', '°C');
  valueWrap.append(valueNumber, valueUnit);
  value.append(valueWrap);
  head.append(el('p', 'section-label', 'Outside'), value);

  const bar = figure('0 0 300 34', 'The bands from cold to hot, with the current value marked');
  const bandLayer = svg('g', {});
  const marker = svg('g', {});
  bar.append(bandLayer, marker);

  const bandName = el('h3', 'explore__band-name', '');
  const feel = el('p', 'prose', '');
  const wear = el('p', 'prose', '');
  const where = el('p', 'action-note', '');

  /* The blocks never move, so they are drawn once. Only the marker and the
   * three lines below it change as the value travels. */
  bands.forEach((band) => {
    const x = fractionFor(band.from) * 300;
    const width = Math.max((fractionFor(band.to) - fractionFor(band.from)) * 300, 1);
    const block = svg('rect', { x, y: 8, width, height: 18, class: 'explore__band' });
    block.dataset.band = band.label;
    bandLayer.append(block);
  });

  function describe(celsius) {
    const band = bandFor(celsius, bands);
    return band ? `${celsius} degrees, ${band.label}` : `${celsius} degrees`;
  }

  function paint(celsius) {
    valueNumber.textContent = String(celsius);

    const band = bandFor(celsius, bands);
    [...bandLayer.children].forEach((block) => {
      block.classList.toggle('is-current', band !== null && block.dataset.band === band.label);
    });

    const x = fractionFor(celsius) * 300;
    marker.replaceChildren(
      svg('line', { x1: x, y1: 2, x2: x, y2: 32, class: 'explore__marker' }),
    );

    bandName.textContent = band?.label ?? '';
    feel.textContent = band?.feel ?? '';
    wear.textContent = band?.wear ?? '';
    where.textContent = band?.where ?? '';
  }

  const slider = createSlider({
    label: 'Temperature',
    min: LOW,
    max: HIGH,
    step: STEP,
    value: 20,
    coarse: COARSE,
    testid: 'temperature-slider',
    describe,
    onInput: paint,
  });

  const hint = el(
    'p',
    'action-note',
    'Drag, or use the arrow keys for a degree at a time. Hold shift for five.',
  );

  const detail = el('div', 'explore__detail');
  detail.dataset.testid = 'temperature-detail';
  detail.append(bandName, feel, wear, where);

  paint(slider.get());
  root.append(head, bar, slider.element, hint, detail);

  return { element: root, destroy() {} };
}
