/* Pieces the five explorations share.
 *
 * BUILD.md section 6 asks for five interactive explorations and section 10
 * asks for one visual language, so the parts that appear in more than one of
 * them are built once here: the slider, the chip group, the live reading, and
 * the SVG helper the drawings are made of.
 *
 * The slider is a native input[type=range] for the same reason the estimate
 * control's dial is one. Pointer drag, touch, arrow keys, Home and End, and
 * every assistive technology that knows what a slider is all work without
 * being written again, and a test can drive it.
 */

import { el } from '../render/dom.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

let sequence = 0;

/** An id nothing else on the page holds, for label and control pairs. */
export function uniqueId(stem) {
  sequence += 1;
  return `${stem}-${sequence}`;
}

/** An SVG element with its attributes. Attribute names are written as in SVG. */
export function svg(tag, attributes = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === null || value === undefined) continue;
    node.setAttribute(name, String(value));
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

/** An SVG figure with a viewBox, sized by its container rather than in pixels. */
export function figure(viewBox, label) {
  const node = svg('svg', { viewBox, class: 'explore__figure', role: 'img', 'aria-label': label });
  node.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  return node;
}

export function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

/**
 * A labelled slider.
 *
 * `describe(position)` returns the reading a screen reader hears, which is a
 * full sentence rather than the raw position: the position is an
 * implementation detail and nobody wants to hear "173 of 240".
 *
 * `coarse` is the shift step. docs/DESIGN.md section 4 gives the value dial a
 * coarse and a fine step and these controls follow it, so one habit works
 * everywhere in the product.
 */
export function createSlider({
  label,
  min = 0,
  max = 240,
  step = 1,
  value = 0,
  coarse = 10,
  testid,
  describe = () => '',
  onInput = () => {},
}) {
  const group = el('div', 'explore__control');
  const caption = el('p', 'section-label', label);
  caption.id = uniqueId('explore-slider');

  const input = el('input', 'explore__slider');
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(value);
  input.setAttribute('aria-labelledby', caption.id);
  if (testid) input.dataset.testid = testid;

  const announce = () => {
    input.setAttribute('aria-valuetext', describe(Number(input.value)));
  };

  input.addEventListener('input', () => {
    announce();
    onInput(Number(input.value));
  });

  /* One arrow press is a fine step, which the input does itself. Shift and an
   * arrow is the coarse one, which it does not. */
  input.addEventListener('keydown', (event) => {
    if (!event.shiftKey) return;
    const direction = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (!direction) return;
    event.preventDefault();
    const next = clamp(Number(input.value) + direction * coarse * step, min, max);
    if (next === Number(input.value)) return;
    input.value = String(next);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

  announce();
  group.append(caption, input);

  return {
    element: group,
    input,
    /** Move the slider from script and run the same path a drag would. */
    set(next) {
      input.value = String(clamp(next, min, max));
      input.dispatchEvent(new Event('input', { bubbles: true }));
    },
    get() {
      return Number(input.value);
    },
  };
}

/**
 * A group of chips behaving as one radio group, arrow navigable.
 *
 * The same shape as the range chips in the estimate control, and it reuses
 * their styling. It is not shared code with that module: the estimate control
 * owns a two stage flow this does not have, and pulling the chips out of it
 * would mean editing a step 2 file to gain nothing.
 */
export function createChips({ label, items, testid, onSelect = () => {}, selected = 0 }) {
  const group = el('div', 'explore__control');
  const caption = el('p', 'section-label', label);
  caption.id = uniqueId('explore-chips');

  const list = el('div', 'range-chips');
  list.setAttribute('role', 'radiogroup');
  list.setAttribute('aria-labelledby', caption.id);

  let current = selected;

  const chips = items.map((item, index) => {
    const chip = el('button', 'range-chip', item.label);
    chip.type = 'button';
    chip.dataset.value = String(item.value ?? item.label);
    if (testid) chip.dataset.testid = testid;
    chip.setAttribute('role', 'radio');
    chip.setAttribute('aria-checked', index === selected ? 'true' : 'false');
    chip.tabIndex = index === selected ? 0 : -1;
    chip.addEventListener('click', () => choose(index, { focus: false }));
    return chip;
  });

  function choose(index, { focus = true } = {}) {
    current = index;
    chips.forEach((chip, i) => {
      chip.setAttribute('aria-checked', i === index ? 'true' : 'false');
      chip.tabIndex = i === index ? 0 : -1;
    });
    if (focus) chips[index].focus();
    onSelect(items[index], index);
  }

  list.addEventListener('keydown', (event) => {
    const at = chips.indexOf(document.activeElement);
    if (at === -1) return;
    const last = chips.length - 1;
    let next = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = at === last ? 0 : at + 1;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = at === 0 ? last : at - 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = last;
    else return;
    event.preventDefault();
    choose(next);
  });

  chips.forEach((chip) => list.append(chip));
  group.append(caption, list);

  return {
    element: group,
    /** The item on screen, without having run the callback for it. */
    value() {
      return items[current];
    },
    select: choose,
  };
}

/** A reading in the monospace face. BUILD.md section 10, without exception. */
export function createReading(className = 'explore__reading') {
  const node = el('p', className);
  const value = el('span', 'value');
  const number = el('span', 'value__number', '');
  const symbol = el('span', 'unit', '');
  value.append(number, symbol);
  node.append(value);
  return {
    element: node,
    write(numberText, symbolText = '') {
      number.textContent = numberText;
      symbol.textContent = symbolText;
    },
  };
}
