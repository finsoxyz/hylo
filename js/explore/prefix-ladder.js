/* Prefix ladder.
 *
 * BUILD.md section 6, exploration 3: pick a base unit and a prefix, and see
 * the quantity that results with a real example of something that size.
 *
 * The reason this earns a screen of its own is in the same section. A metric
 * quantity needs no conversion within the system, and that single property is
 * what makes intuition possible at all. Moving from millimetres to kilometres
 * is a decimal move inside one unit, not a translation between two, and a
 * learner who has felt that once stops treating cm and m as separate units to
 * be reconciled.
 *
 * Nothing here is scored and nothing is written.
 */

import { el } from '../render/dom.js';
import { PREFIXES } from '../ranges.js';
import { createChips, createReading } from './parts.js';

/* The rungs, smallest first, with the plain unit sitting in the middle where a
 * learner meets it. `symbol` is empty for the unprefixed rung. */
export const RUNGS = [
  { symbol: 'm', name: 'milli', factor: 1e-3 },
  { symbol: 'c', name: 'centi', factor: 1e-2 },
  { symbol: 'd', name: 'deci', factor: 1e-1 },
  { symbol: '', name: 'none', factor: 1 },
  { symbol: 'da', name: 'deca', factor: 1e1 },
  { symbol: 'h', name: 'hecto', factor: 1e2 },
  { symbol: 'k', name: 'kilo', factor: 1e3 },
];

/* The shared table in js/ranges.js is the authority on what each prefix is
 * worth. This check runs at import and shouts in the console rather than
 * letting the two drift quietly apart. */
for (const rung of RUNGS) {
  if (rung.symbol === '') continue;
  const known = PREFIXES.find(([symbol]) => symbol === rung.symbol);
  if (known && known[1] !== rung.factor) {
    console.error(`gradation: the prefix "${rung.symbol}" is ${known[1]} in js/ranges.js and ${rung.factor} here`);
  }
}

/** A number written out in full, with no exponent and no trailing zeros. */
export function plain(value) {
  if (value === 0) return '0';
  const size = Math.abs(value);
  const decimals = size >= 1 ? 0 : Math.min(12, Math.ceil(-Math.log10(size)) + 2);
  const text = value.toFixed(decimals);
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
}

/**
 * The whole ladder for one quantity: one of the chosen unit, written at every
 * rung of the same base unit.
 *
 * This is the operation the exploration exists to show. The quantity does not
 * change as it moves down the list; only the symbol it is written on does.
 */
export function ladderRows({ base, prefix, rungs = RUNGS }) {
  const chosen = rungs.find((rung) => rung.symbol === prefix) ?? rungs.find((rung) => rung.symbol === '');
  return rungs.map((rung) => ({
    symbol: `${rung.symbol}${base}`,
    name: rung.name,
    value: chosen.factor / rung.factor,
    current: rung.symbol === chosen.symbol,
  }));
}

/** The example written for a symbol, or null when the set has none. */
export function exampleFor(symbol, examples = []) {
  return examples.find((example) => example.unit === symbol) ?? null;
}

/* ------------------------------------------------------------------------ */

export function build({ lesson }) {
  const bases = lesson.bases ?? [{ label: 'metre', value: 'm' }];
  const examples = lesson.examples ?? [];

  const root = el('div', 'explore explore--ladder');
  root.dataset.testid = 'explore-prefix-ladder';

  const head = el('div', 'explore__head');
  head.append(el('p', 'section-label', 'One of these'));
  const chosenReading = createReading();
  head.append(chosenReading.element);

  const example = el('p', 'prose', '');
  example.dataset.testid = 'ladder-example';

  const listLabel = el('p', 'section-label', 'The same quantity, written at each step');
  const list = el('ul', 'explore__ladder');
  list.dataset.testid = 'ladder-rows';

  function paint() {
    const base = baseChips.value().value;
    const prefix = prefixChips.value().value;
    const symbol = `${prefix}${base}`;

    chosenReading.write('1', symbol);

    const found = exampleFor(symbol, examples);
    example.textContent = found
      ? found.text
      : 'Nothing in this set is written on that step. It is a legal way to write the quantity; it is just not one anybody uses.';

    list.replaceChildren();
    for (const row of ladderRows({ base, prefix })) {
      const item = el('li', `explore__ladder-row${row.current ? ' is-current' : ''}`);
      const measured = el('span', 'value');
      measured.append(
        el('span', 'value__number', plain(row.value)),
        el('span', 'unit', row.symbol),
      );
      item.append(measured);
      item.append(el('span', 'explore__list-note', row.name));
      list.append(item);
    }
  }

  const baseChips = createChips({
    label: 'Base unit',
    items: bases,
    testid: 'ladder-base',
    onSelect: () => paint(),
  });

  /* The prefix chips open on the plain unit rather than on milli, because that
   * is the rung the learner already stands on. */
  const prefixItems = RUNGS.map((rung) => ({
    label: rung.symbol === '' ? 'none' : rung.symbol,
    value: rung.symbol,
  }));
  const prefixChips = createChips({
    label: 'Prefix',
    items: prefixItems,
    testid: 'ladder-prefix',
    selected: prefixItems.findIndex((item) => item.value === ''),
    onSelect: () => paint(),
  });

  paint();
  root.append(head, example, baseChips.element, prefixChips.element, listLabel, list);

  return { element: root, destroy() {} };
}
