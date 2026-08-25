/* The two stage estimate control: range first, then value.
 *
 * BUILD.md section 7. A single linear control cannot honestly represent six
 * decades of length, so the learner picks a range from four chips and then
 * dials a value inside it. Getting the range right and the value wrong is a
 * different failure from being out by a factor of ten, and the engine that
 * arrives at build step 4 needs both facts separately.
 *
 * The dial is a real input[type=range]. It is styled out of recognition, but
 * it stays native so that pointer drag, arrow keys, touch and assistive
 * technology all work without being re-implemented, and so the smoke tests can
 * drive it.
 *
 * This module owns no state beyond the control itself. It reports what the
 * learner chose and leaves scoring, persistence and flow to later steps.
 *
 * States and motion follow docs/DESIGN.md sections 4 and 5.
 */

/* Both sources of the reduced motion answer, the device setting and the
 * learner's own, live in js/motion.js. This module used to read only the media
 * query, which left the count in `setReading` running when the setting was
 * turned on in the interface rather than in the operating system. */
import { prefersReducedMotion } from '../motion.js';

/* The four ranges, contiguous across the span the course covers, from a
 * centimetre to twelve kilometres. `min` and `max` are in the range's own
 * display unit; `metres` converts one of those values to the base unit that
 * the scoring engine uses. */
export const RANGES = [
  {
    id: 'cm',
    label: 'cm',
    unit: 'cm',
    min: 1,
    max: 100,
    ticks: [1, 2, 5, 10, 20, 50, 100],
    metres: (value) => value / 100,
  },
  {
    id: 'm-small',
    label: '1 to 10 m',
    unit: 'm',
    min: 1,
    max: 10,
    ticks: [1, 2, 3, 5, 7, 10],
    metres: (value) => value,
  },
  {
    id: 'm-large',
    label: '10 to 100 m',
    unit: 'm',
    min: 10,
    max: 100,
    ticks: [10, 20, 30, 50, 70, 100],
    metres: (value) => value,
  },
  {
    id: 'km',
    label: 'km',
    unit: 'km',
    min: 0.1,
    max: 12,
    ticks: [0.1, 0.2, 0.5, 1, 2, 5, 10],
    metres: (value) => value * 1000,
  },
];

/* Positions on the track. The mapping from position to value is logarithmic,
 * because the ranges are ratios: half way along "1 to 10 m" is about 3.2 m,
 * not 5.5 m, and a linear dial would teach the wrong spacing. 240 steps puts a
 * single arrow press at roughly 1% of the value at the narrow end and 2% at
 * the wide one, fine enough that the dial never feels notched. */
const STEPS = 240;
const COARSE_STEP = 10;

/* Mirrors --motion-marker in css/tokens.css. The marker eases in CSS; the live
 * value counts in script, so the duration is needed in both places. */
const COUNT_MS = 160;

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

/* A range is dialled logarithmically unless it says otherwise. A range that
 * reaches zero or below cannot be: the log spacing is undefined there, and an
 * interval scale such as temperature has ordinary answers at and below zero.
 * Those ranges carry `scale: 'linear'`. */
function isLinear(range) {
  return range.scale === 'linear';
}

/** The value at a position on the track, in the range's display unit. */
export function positionToValue(range, position) {
  const t = clamp(position, 0, STEPS) / STEPS;
  if (isLinear(range)) return range.min + (range.max - range.min) * t;
  return range.min * (range.max / range.min) ** t;
}

/** The position nearest a value, in the range's display unit. */
export function valueToPosition(range, value) {
  const t = isLinear(range)
    ? (value - range.min) / (range.max - range.min)
    : Math.log(value / range.min) / Math.log(range.max / range.min);
  return Math.round(clamp(t, 0, 1) * STEPS);
}

/* How many decimals a range reads to. Enough to separate two neighbouring
 * positions, never more, so the readout does not flicker through digits the
 * learner cannot control. */
function decimalsFor(range, value) {
  /* A range built at runtime carries its own answer, because the four named
   * ranges below are the only ones this module knows by id. */
  if (Number.isInteger(range.decimals)) return range.decimals;
  if (range.unit === 'cm') return 0;
  if (range.id === 'm-large') return 0;
  if (range.id === 'km') return value < 1 ? 2 : 1;
  return 1;
}

/** The number half of a reading, as a string. */
export function formatNumber(range, value) {
  return value.toFixed(decimalsFor(range, value));
}

/* A gradation label is a landmark, not a reading, so it drops the trailing
 * zeros the live value keeps: the scale reads 1, 2, 3, 5, 7, 10 rather than
 * 1.0, 2.0, 3.0. The live value keeps its fixed decimals so that the figure
 * does not jitter in width while the dial moves. */
function formatTick(value) {
  return String(Number(value.toFixed(2)));
}

/** A full reading, number and unit, for a screen reader and for copy. */
export function formatReading(range, value) {
  return `${formatNumber(range, value)} ${range.unit}`;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Build an estimate control.
 *
 * Returns the element to mount plus a small API. Nothing is read from or
 * written to storage here: the session flow at build step 6 listens for the
 * events and decides what to do with them.
 *
 * Events dispatched on the element, both bubbling:
 *   estimate-change  detail: { range, value, metres, reading, moved }
 *   estimate-ready   the same detail, once, when the dial first moves
 */
export function createEstimateControl({ ranges = RANGES } = {}) {
  const element = el('div', 'estimate');
  element.dataset.testid = 'estimate-control';

  let range = null;
  let position = 0;
  let moved = false;
  let dragging = false;
  let shownValue = null;
  let countFrame = 0;

  /* ---- Range chips ---- */

  const chipGroup = el('div', 'estimate__group');
  const chipLabelId = 'estimate-range-label';
  const chipLabel = el('p', 'section-label', 'Range');
  chipLabel.id = chipLabelId;

  const chipList = el('div', 'range-chips');
  chipList.setAttribute('role', 'radiogroup');
  chipList.setAttribute('aria-labelledby', chipLabelId);

  const chips = ranges.map((item, index) => {
    const chip = el('button', 'range-chip', item.label);
    chip.type = 'button';
    chip.dataset.testid = 'range-chip';
    chip.dataset.range = item.id;
    chip.setAttribute('role', 'radio');
    chip.setAttribute('aria-checked', 'false');
    chip.tabIndex = index === 0 ? 0 : -1;
    chip.addEventListener('click', () => selectRange(index, { focus: false }));
    return chip;
  });

  chipList.addEventListener('keydown', onChipKeydown);
  chips.forEach((chip) => chipList.append(chip));
  chipGroup.append(chipLabel, chipList);

  /* ---- Value dial ---- */

  const dialGroup = el('div', 'estimate__group');
  const dialLabelId = 'estimate-value-label';
  const dialLabel = el('p', 'section-label', 'Value');
  dialLabel.id = dialLabelId;

  const dial = el('div', 'dial');
  dial.dataset.state = 'waiting';

  /* The live value sits directly above the marker and travels with it. It is
   * hidden from assistive technology because the input carries the same
   * reading in aria-valuetext, and hearing it twice helps nobody. */
  const readout = el('p', 'dial__readout');
  readout.setAttribute('aria-hidden', 'true');
  const readoutValue = el('span', 'value');
  const readoutNumber = el('span', 'dial__number', '');
  const readoutUnit = el('span', 'unit', '');
  readoutValue.append(readoutNumber, readoutUnit);
  readout.append(readoutValue);

  const track = el('div', 'dial__track');
  const gradations = el('div', 'dial__gradations');
  const marker = el('span', 'dial__marker');

  const input = el('input', 'dial__input');
  input.type = 'range';
  input.min = '0';
  input.max = String(STEPS);
  input.step = '1';
  input.value = '0';
  input.disabled = true;
  input.dataset.testid = 'value-dial';
  input.setAttribute('aria-labelledby', dialLabelId);

  input.addEventListener('input', onInput);
  input.addEventListener('keydown', onDialKeydown);
  input.addEventListener('pointerdown', onPointerDown);
  input.addEventListener('pointermove', onPointerMove);
  input.addEventListener('pointerleave', clearNearTick);
  input.addEventListener('blur', clearNearTick);

  track.append(gradations, marker, input);

  const scale = el('div', 'dial__scale');

  const hint = el('p', 'dial__hint', 'Pick a range to open the dial.');
  hint.id = 'estimate-dial-hint';
  input.setAttribute('aria-describedby', hint.id);

  dial.append(readout, track, scale);
  dialGroup.append(dialLabel, dial, hint);

  element.append(chipGroup, dialGroup);

  /* ---- Behaviour ---- */

  function selectRange(index, { focus = true } = {}) {
    const first = range === null;
    range = ranges[index];

    chips.forEach((chip, i) => {
      const chosen = i === index;
      chip.setAttribute('aria-checked', chosen ? 'true' : 'false');
      chip.tabIndex = chosen ? 0 : -1;
    });
    if (focus) chips[index].focus();

    /* A new range reopens the question of where inside it the answer sits, so
     * the dial starts at the middle of the new range rather than carrying a
     * position over from the last one. The learner still has to move it before
     * the estimate can be locked. */
    position = Math.round(STEPS / 2);
    moved = false;
    input.disabled = false;
    input.value = String(position);
    dial.dataset.state = 'ready';
    hint.textContent = 'Drag or use the arrow keys. Hold shift for a coarse step.';

    buildGradations();
    paint({ animate: !first });
    announce();
  }

  function onChipKeydown(event) {
    const current = chips.indexOf(document.activeElement);
    if (current === -1) return;

    const last = chips.length - 1;
    let next = null;

    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = current === last ? 0 : current + 1;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = current === 0 ? last : current - 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = last;
    else return;

    event.preventDefault();
    selectRange(next);
  }

  function onInput() {
    position = Number(input.value);
    if (!moved) {
      moved = true;
      dial.dataset.state = 'moved';
      emit('estimate-ready');
    }
    paint({ animate: false });
    announce();
    emit('estimate-change');
  }

  /* Arrow keys step by one position, which the input does itself. Shift plus
   * an arrow steps by ten, which it does not. docs/DESIGN.md section 4. */
  function onDialKeydown(event) {
    if (!event.shiftKey) return;
    const direction = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (!direction) return;

    event.preventDefault();
    const next = clamp(position + direction * COARSE_STEP, 0, STEPS);
    if (next === position) return;
    input.value = String(next);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /* While a pointer is down the marker has to sit under the finger exactly, so
   * the easing is suspended for the duration of the drag and restored on
   * release. docs/DESIGN.md section 5. */
  function onPointerDown() {
    if (input.disabled) return;
    dragging = true;
    dial.classList.add('is-dragging');
    const end = () => {
      dragging = false;
      dial.classList.remove('is-dragging');
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  function onPointerMove(event) {
    if (input.disabled || !range) return;
    const bounds = track.getBoundingClientRect();
    if (bounds.width === 0) return;
    const fraction = clamp((event.clientX - bounds.left) / bounds.width, 0, 1);
    const nearest = nearestTickIndex(fraction);
    [...gradations.children].forEach((tick, index) => {
      tick.classList.toggle('is-near', index === nearest);
    });
  }

  function clearNearTick() {
    [...gradations.children].forEach((tick) => tick.classList.remove('is-near'));
  }

  function nearestTickIndex(fraction) {
    let best = -1;
    let bestGap = Infinity;
    [...gradations.children].forEach((tick, index) => {
      if (tick.dataset.major !== 'true') return;
      const gap = Math.abs(Number(tick.dataset.fraction) - fraction);
      if (gap < bestGap) {
        bestGap = gap;
        best = index;
      }
    });
    return best;
  }

  /* Gradations are drawn from the range's own tick values, so they land on
   * readable figures rather than on even fractions of the track. The minor
   * ticks in between carry no label and no meaning beyond spacing. */
  function buildGradations() {
    gradations.replaceChildren();
    scale.replaceChildren();

    const majors = range.ticks.map((value) => ({
      value,
      fraction: valueToPosition(range, value) / STEPS,
      major: true,
    }));

    const marks = [];
    for (let step = 0; step <= STEPS; step += STEPS / 24) {
      const fraction = step / STEPS;
      const clash = majors.some((major) => Math.abs(major.fraction - fraction) < 0.02);
      if (!clash) marks.push({ fraction, major: false, value: null });
    }
    marks.push(...majors);
    marks.sort((a, b) => a.fraction - b.fraction);

    marks.forEach((mark) => {
      const tick = el('span', mark.major ? 'dial__tick dial__tick--major' : 'dial__tick');
      tick.dataset.major = String(mark.major);
      tick.dataset.fraction = String(mark.fraction);
      tick.style.setProperty('--tick-pos', `${mark.fraction * 100}%`);
      gradations.append(tick);
    });

    majors.forEach((major) => {
      const label = el('span', 'dial__scale-label', formatTick(major.value));
      label.style.setProperty('--tick-pos', `${major.fraction * 100}%`);
      scale.append(label);
    });
  }

  function paint({ animate }) {
    const value = positionToValue(range, position);
    setReading(value, animate && !dragging && !prefersReducedMotion());
    place();
  }

  /* The live value counts through the figures between the last reading and the
   * new one, and becomes a single substitution under reduced motion. During a
   * drag there is nothing to count: the value is already moving with the
   * pointer. docs/DESIGN.md section 5. */
  function setReading(value, animate) {
    cancelAnimationFrame(countFrame);

    if (!animate || shownValue === null) {
      shownValue = value;
      writeReading(value);
      return;
    }

    const from = shownValue;
    const start = performance.now();
    const step = (now) => {
      const t = clamp((now - start) / COUNT_MS, 0, 1);
      const current = from + (value - from) * t;
      shownValue = current;
      writeReading(current);
      place();
      if (t < 1) countFrame = requestAnimationFrame(step);
    };
    countFrame = requestAnimationFrame(step);
  }

  function writeReading(value) {
    readoutNumber.textContent = formatNumber(range, value);
    readoutUnit.textContent = range.unit;
  }

  /* Put the marker and the reading at the position, in pixels along the track.
   *
   * Both move by transform rather than by offset, because the position is
   * already known in pixels here and a transform is the cheaper of the two to
   * animate. The reading is centred on the marker, then pulled back inside the
   * track at the two ends so it never hangs off the surface. */
  function place() {
    const trackWidth = track.clientWidth;
    if (trackWidth === 0) return;

    const at = (position / STEPS) * trackWidth;
    marker.style.transform = `translateX(${at}px) translateX(-50%)`;

    const half = readoutValue.offsetWidth / 2;
    const kept = clamp(at, half, Math.max(half, trackWidth - half));
    readoutValue.style.transform = `translateX(${kept}px) translateX(-50%)`;
  }

  function announce() {
    input.setAttribute('aria-valuetext', formatReading(range, positionToValue(range, position)));
  }

  function detail() {
    if (!range) return { range: null, unit: '', value: null, base: null, metres: null, reading: '', moved: false };
    const value = positionToValue(range, position);
    /* `base` is the value on the family's base symbol, which is what the
     * session scores against. `metres` stays for the four named length ranges
     * that carry their own converter. */
    const toBase = range.toBase ?? range.metres ?? ((given) => given);
    return {
      range: range.id,
      unit: range.unit,
      value,
      base: toBase(value),
      metres: typeof range.metres === 'function' ? range.metres(value) : null,
      reading: formatReading(range, value),
      moved,
    };
  }

  function emit(name) {
    element.dispatchEvent(new CustomEvent(name, { bubbles: true, detail: detail() }));
  }

  /* The track's width decides where the marker sits, so a resize has to be
   * followed. A ResizeObserver catches the breakpoint, an orientation change
   * and a font swap alike. */
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => {
      if (range) place();
    }).observe(track);
  } else {
    window.addEventListener('resize', () => {
      if (range) place();
    });
  }

  return {
    element,

    /** What the learner has chosen so far. `moved` stays false until the dial is used. */
    getEstimate: detail,

    /** Put the control back to no range and no value, for the next question. */
    reset() {
      range = null;
      position = 0;
      moved = false;
      shownValue = null;
      cancelAnimationFrame(countFrame);
      chips.forEach((chip, index) => {
        chip.disabled = false;
        chip.setAttribute('aria-checked', 'false');
        chip.tabIndex = index === 0 ? 0 : -1;
      });
      gradations.replaceChildren();
      scale.replaceChildren();
      readoutNumber.textContent = '';
      readoutUnit.textContent = '';
      input.value = '0';
      input.disabled = true;
      input.removeAttribute('aria-valuetext');
      dial.dataset.state = 'waiting';
      marker.style.removeProperty('transform');
      readoutValue.style.removeProperty('transform');
      hint.textContent = 'Pick a range to open the dial.';
    },

    /** Freeze the control once the learner has locked an estimate. */
    lock() {
      input.disabled = true;
      chips.forEach((chip) => {
        chip.disabled = true;
      });
      dial.dataset.state = 'locked';
    },
  };
}
