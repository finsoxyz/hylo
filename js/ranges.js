/* Chip sets for the estimate control.
 *
 * BUILD.md section 7 names the four chips the `length` unit uses and stops
 * there, because at the time it was written length was the only unit with a
 * control. Three units now have drills and they do not share a scale: one runs
 * from a few metres to a few kilometres, one is an interval scale that has to
 * be dialled linearly, and one runs an order of magnitude higher than the
 * length chips reach.
 *
 * So the chip set is chosen per unit and per the unit its answers are written
 * in, never per question. A set tailored to one answer would hand the learner
 * the bracket for free, which is the opposite of what the two references are
 * for.
 *
 * Nothing here converts between systems. The only scaling is the decimal
 * prefix ladder, which is a move inside one unit rather than a conversion, and
 * is the property BUILD.md section 6 says makes intuition possible at all. A
 * unit whose symbol carries no prefix, whatever system it belongs to, is its
 * own family and is never scaled into another one.
 */

import { RANGES } from './components/estimate-control.js';
import { intervalRuleFor } from './estimator.js';

/* The decimal prefixes this course uses, with the ones a learner meets first
 * at the top. `da` is two characters and has to be tested before `d`.
 *
 * Exported because the prefix ladder exploration teaches this table directly
 * rather than using it to parse a symbol, and two copies of it would be two
 * things to keep in step. */
export const PREFIXES = [
  ['da', 1e1],
  ['µ', 1e-6],
  ['m', 1e-3],
  ['c', 1e-2],
  ['d', 1e-1],
  ['h', 1e2],
  ['k', 1e3],
  ['M', 1e6],
];

/* Symbols that are a unit on their own, so that the leading letter is never
 * read as a prefix. Without this, `m` parses as milli with nothing under it,
 * and `min` parses as a prefixed symbol rather than as minutes. */
const BARE_UNITS = new Set(['m', 'g', 'L', 's', 'K', 'min', 'h', 'd', 'Pa', 'N', 'J', 'W', 'C', '°C']);

/**
 * Split a unit symbol into its decimal prefix and the symbol underneath.
 * A symbol with no prefix, or one this module does not know, comes back as its
 * own family with a factor of 1, which is what keeps two families apart.
 */
export function parseUnit(symbol) {
  const unit = String(symbol ?? '').trim();
  if (unit === '' || BARE_UNITS.has(unit)) return { factor: 1, base: unit };

  for (const [prefix, factor] of PREFIXES) {
    if (!unit.startsWith(prefix)) continue;
    const rest = unit.slice(prefix.length);
    if (rest === '' || !BARE_UNITS.has(rest)) continue;
    return { factor, base: rest };
  }

  return { factor: 1, base: unit };
}

/** A value moved onto its family's base symbol. Decimal prefixes only. */
export function toBaseUnit(value, symbol) {
  return value * parseUnit(symbol).factor;
}

/** Whether two symbols sit on the same decimal ladder. */
export function sameFamily(a, b) {
  return parseUnit(a).base === parseUnit(b).base;
}

/* ------------------------------------------------------------------------ */
/* Building a chip set                                                       */
/* ------------------------------------------------------------------------ */

/* The chips have to stay countable at 402px, and BUILD.md section 7 asks for a
 * small set. Four is the most the length set uses and the most any set gets. */
const MAX_CHIPS = 4;

/* Steps a linear chip set is allowed to use, so the edges land on figures a
 * person would say out loud. */
const LINEAR_STEPS = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];

/* Plain digits, no thousands separator. Grouping large figures the way the SI
 * brochure does reads better on a wide chip, and it was tried, but the dial
 * readout and the feedback line are formatted elsewhere and would not follow.
 * One figure written two ways on one screen is worse than one written plainly
 * everywhere. See NOTES.md, step 6. */
function readable(value) {
  return String(Number(value.toFixed(2)));
}

function label(min, max, unit) {
  return `${readable(min)} to ${readable(max)} ${unit}`;
}

/* Decade chips, one per factor of ten, for a family whose span the named
 * length chips cannot reach. The bracket is widened by a decade at each end so
 * that no answer sits against a stop. */
function decadeChips(low, high, unit) {
  const bottom = Math.floor(Math.log10(low)) - 1;
  const top = Math.ceil(Math.log10(high));
  const decades = [];
  for (let power = bottom; power < top && decades.length < MAX_CHIPS; power += 1) {
    decades.push(power);
  }
  /* A span narrower than a decade still needs something to dial. */
  if (decades.length === 0) decades.push(Math.floor(Math.log10(low)));

  /* Keep the widest decades when there are more than the chip budget: the
   * answers cluster at the top of the span, not the bottom. */
  const kept = decades.slice(-MAX_CHIPS);

  return kept.map((power) => {
    const min = 10 ** power;
    const max = 10 ** (power + 1);
    return {
      id: `decade-${power}`,
      label: label(min, max, unit),
      unit,
      min,
      max,
      ticks: [1, 2, 3, 5, 7, 10].map((step) => step * min),
      decimals: min >= 10 ? 0 : min >= 1 ? 1 : 2,
      toBase: (value) => value,
    };
  });
}

/* Linear chips, for an interval scale unit. Log spacing is undefined at and
 * below zero, and a temperature of zero is an ordinary answer rather than an
 * error, so these ranges are dialled linearly. */
function linearChips(low, high, unit) {
  const span = Math.max(high - low, 1);
  const step = LINEAR_STEPS.find((candidate) => span / candidate <= MAX_CHIPS) ?? LINEAR_STEPS.at(-1);

  const start = Math.floor(low / step) * step - step;
  const chips = [];
  for (let edge = start; edge < high + step && chips.length < MAX_CHIPS; edge += step) {
    chips.push({
      id: `band-${chips.length}`,
      label: label(edge, edge + step, unit),
      unit,
      scale: 'linear',
      min: edge,
      max: edge + step,
      ticks: [0, 0.25, 0.5, 0.75, 1].map((fraction) => edge + fraction * step),
      decimals: step <= 10 ? 1 : 0,
      toBase: (value) => value,
    });
  }
  return chips;
}

/* The four chips BUILD.md section 7 names, carried through unchanged. They
 * cover a centimetre to twelve kilometres, so they serve any length unit whose
 * answers sit inside that. */
const NAMED_LENGTH = RANGES.map((range) => ({ ...range, toBase: range.metres }));
const NAMED_LENGTH_LOW = 0.01;
const NAMED_LENGTH_HIGH = 12000;

/**
 * The chip set for one unit's drills, given the span of their answers on the
 * family's base symbol.
 *
 * `unitSymbol` is the base symbol the span is written in, taken from the
 * content rather than named here, so a unit this module has never heard of
 * still gets a usable dial.
 */
export function rangesFor({ unitSymbol, low, high }) {
  const rule = intervalRuleFor(unitSymbol);
  if (rule) return linearChips(low, high, unitSymbol);

  if (parseUnit(unitSymbol).base === 'm' && low >= NAMED_LENGTH_LOW && high <= NAMED_LENGTH_HIGH) {
    return NAMED_LENGTH;
  }

  return decadeChips(Math.max(low, Number.MIN_VALUE), high, unitSymbol);
}
