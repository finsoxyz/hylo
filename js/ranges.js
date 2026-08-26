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
  ['n', 1e-9],
  ['µ', 1e-6],
  ['m', 1e-3],
  ['c', 1e-2],
  ['d', 1e-1],
  ['h', 1e2],
  ['k', 1e3],
  ['M', 1e6],
  ['G', 1e9],
];

/* Symbols that are a unit on their own, so that the leading letter is never
 * read as a prefix. Without this, `m` parses as milli with nothing under it,
 * and `min` parses as a prefixed symbol rather than as minutes. */
const BARE_UNITS = new Set([
  'm', 'g', 'L', 's', 'K', 'min', 'h', 'd', 'Pa', 'N', 'J', 'W', 'C', '°C',
  /* The extended tier. `Wh` and `cal` are here so that `kWh` and `kcal` parse
   * as prefixed forms rather than as families of their own, which is what gives
   * an energy unit a dial labelled with the symbol its own content uses.
   *
   * `t` is deliberately absent. Adding the tonne would make `kt` parse as
   * kilo-tonnes, and `kt` is knots, which the aviation tier uses throughout. */
  'Wh', 'cal',
]);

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

/* The prefixes a chip may be written in, largest first. Only the ones that step
 * by a thousand, which is what keeps a chip's own numbers between 1 and 1000
 * however far up or down the ladder it sits. centi, deci, deca and hecto are
 * left out on purpose: a chip reading "10 to 100 dag" is correct and nobody
 * would say it. */
const CHIP_PREFIXES = [
  ['G', 1e9],
  ['M', 1e6],
  ['k', 1e3],
  ['', 1],
  ['m', 1e-3],
  ['µ', 1e-6],
  ['n', 1e-9],
];

/* The prefix a chip starting at `min` base units should be written in, given
 * the symbol underneath. A symbol that is not on the decimal ladder, `km/h` or
 * `m²`, has no prefixed form that means what it looks like: prefixing a squared
 * symbol scales by the square, and `km/h` is one token rather than a prefix on
 * an hour. Those keep the base symbol and plain numbers. */
function chipUnitFor(min, unit) {
  if (!BARE_UNITS.has(unit)) return { symbol: unit, factor: 1 };
  const found = CHIP_PREFIXES.find(([, factor]) => min >= factor) ?? CHIP_PREFIXES.at(-1);
  return { symbol: `${found[0]}${unit}`, factor: found[1] };
}

/* Decade chips, one per factor of ten, for a family whose span the named
 * length chips cannot reach. The bracket is widened by a decade at each end so
 * that no answer sits against a stop.
 *
 * Each chip is written on the rung of the ladder that keeps its own numbers
 * readable, so a mass drill offers "10 to 100 kg" rather than "10000 to 100000
 * g". The dial still works in one family throughout; only the symbol the chip
 * is labelled and dialled in moves, which is a decimal prefix move inside one
 * unit and never a conversion. */
function decadeChips(low, high, unit) {
  const bottom = Math.floor(Math.log10(low)) - 1;
  const top = Math.ceil(Math.log10(high));
  const decades = [];
  /* Every decade the span touches, and the trimming happens afterwards. An
   * earlier version stopped this loop at the chip budget, which trimmed from
   * the top instead of the bottom and left the largest answers with no chip
   * that reached them: a span from a bed to a building plot offered a highest
   * range of 1000 and an answer of 2500 could not be dialled at all. */
  for (let power = bottom; power < top; power += 1) {
    decades.push(power);
  }
  /* A span narrower than a decade still needs something to dial. */
  if (decades.length === 0) decades.push(Math.floor(Math.log10(low)));

  /* Keep the widest decades when there are more than the chip budget: the
   * answers cluster at the top of the span, not the bottom. */
  const kept = decades.slice(-MAX_CHIPS);

  return kept.map((power) => {
    const base = 10 ** power;
    const { symbol, factor } = chipUnitFor(base, unit);
    const min = base / factor;
    const max = (10 ** (power + 1)) / factor;
    return {
      id: `decade-${power}`,
      label: label(min, max, symbol),
      unit: symbol,
      min,
      max,
      ticks: [1, 2, 3, 5, 7, 10].map((step) => step * min),
      decimals: min >= 10 ? 0 : min >= 1 ? 1 : 2,
      toBase: (value) => value * factor,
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

/* Rewrite a chip set so every chip is labelled and dialled in one given
 * symbol, rather than each one picking its own rung.
 *
 * This exists for the unit that is written in one symbol throughout and whose
 * symbol is not the family's base: atmospheric pressure is quoted in hPa by
 * every aviation document in the world, and a dial offering "100 to 1000 kPa"
 * against a question about a QNH of 1013 is correct arithmetic and the wrong
 * instrument. When the content is unambiguous about what it is written in, the
 * chips follow it.
 */
function inSymbol(chips, symbol, factor) {
  return chips.map((chip) => {
    const min = chip.toBase(chip.min) / factor;
    const max = chip.toBase(chip.max) / factor;
    return {
      ...chip,
      label: label(min, max, symbol),
      unit: symbol,
      min,
      max,
      ticks: [1, 2, 3, 5, 7, 10].map((step) => step * min),
      decimals: min >= 10 ? 0 : min >= 1 ? 1 : 2,
      toBase: (value) => value * factor,
    };
  });
}

/**
 * The chip set for one unit's drills, given the span of their answers on the
 * family's base symbol.
 *
 * `unitSymbol` is the base symbol the span is written in, taken from the
 * content rather than named here, so a unit this module has never heard of
 * still gets a usable dial.
 *
 * `symbol` is the symbol the unit's answers are actually written in, passed
 * only when every answer on this family agrees. A unit writing some answers in
 * g and some in kg has no single right symbol for its chips, so it does not get
 * one and each chip picks its own rung instead.
 */
export function rangesFor({ unitSymbol, low, high, symbol = null }) {
  const rule = intervalRuleFor(unitSymbol);
  if (rule) return linearChips(low, high, unitSymbol);

  if (parseUnit(unitSymbol).base === 'm' && low >= NAMED_LENGTH_LOW && high <= NAMED_LENGTH_HIGH) {
    return NAMED_LENGTH;
  }

  const chips = decadeChips(Math.max(low, Number.MIN_VALUE), high, unitSymbol);

  const written = symbol === null ? null : parseUnit(symbol);
  if (written && written.base === unitSymbol && written.factor !== 1) {
    return inSymbol(chips, symbol, written.factor);
  }

  return chips;
}
