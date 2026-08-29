/* Reading a quantity out of a visual specification.
 *
 * Every `explain` segment in the course carries a `visualSpec` whose elements
 * were written for a person drawing the picture, not for a parser. Some carry
 * an explicit `value` and `unit`; most carry the figure inside the `detail`
 * sentence, as in "0.25 m squared, 500 mm square" or "1981 mm, dimensioned
 * against 95th percentile stature".
 *
 * This module pulls the first figure out of whichever of those it finds, and
 * says what dimension it belongs to. A family renderer uses that to place its
 * elements at true relative scale when every element in the drawing measures
 * the same kind of thing, and falls back to even spacing when they do not.
 * Roughly half of the 395 elements in the course yield a figure this way.
 *
 * The matched text is kept verbatim rather than reformatted. The author wrote
 * "10 000 m squared" with a space in the thousands and the drawing should say
 * what the author wrote.
 */

/* Every unit the course actually uses, with the factor that takes it to the
 * base unit of its dimension. Temperature is a scale rather than a ratio, so
 * it carries an offset instead and is never used for a proportional layout.
 *
 * Written longest symbol first inside each dimension so the alternation below
 * cannot match "m" at the front of "mm".
 */
const UNITS = [
  // length, base metre
  ['nm', 'length', 1e-9],
  ['µm', 'length', 1e-6],
  ['um', 'length', 1e-6],
  ['mm', 'length', 1e-3],
  ['cm', 'length', 1e-2],
  ['km', 'length', 1e3],
  ['Mm', 'length', 1e6],
  ['AU', 'length', 1.495978707e11],
  ['m', 'length', 1],

  // area, base square metre
  ['mm²', 'area', 1e-6],
  ['cm²', 'area', 1e-4],
  ['km²', 'area', 1e6],
  ['ha', 'area', 1e4],
  ['m²', 'area', 1],

  // volume, base litre
  ['mL', 'volume', 1e-3],
  ['cm³', 'volume', 1e-3],
  ['m³', 'volume', 1e3],
  ['L', 'volume', 1],

  // mass, base kilogram
  ['µg', 'mass', 1e-9],
  ['mg', 'mass', 1e-6],
  ['kg', 'mass', 1],
  ['g', 'mass', 1e-3],
  ['t', 'mass', 1e3],

  // speed, base metre per second
  ['km/h', 'speed', 1 / 3.6],
  ['m/s', 'speed', 1],
  ['kt', 'speed', 1852 / 3600],

  // pressure, base pascal
  ['hPa', 'pressure', 100],
  ['kPa', 'pressure', 1e3],
  ['MPa', 'pressure', 1e6],
  ['mbar', 'pressure', 100],
  ['bar', 'pressure', 1e5],
  ['Pa', 'pressure', 1],

  // Energy per kilogram and energy per litre. Two dimensions rather than one,
  // because the whole point of the fuel drawing is that hydrogen is excellent
  // by mass and poor by volume, and a drawing that put both on one axis would
  // lose exactly that. Written before the plain energy units so the alternation
  // cannot stop at the MJ in MJ/kg.
  ['MJ/kg', 'specific-energy', 1e6],
  ['kJ/kg', 'specific-energy', 1e3],
  ['J/kg', 'specific-energy', 1],
  ['kWh/kg', 'specific-energy', 3.6e6],
  ['Wh/kg', 'specific-energy', 3600],
  ['MJ/L', 'energy-density', 1e6],
  ['kJ/L', 'energy-density', 1e3],
  ['kWh/L', 'energy-density', 3.6e6],

  // energy, base joule
  ['kWh', 'energy', 3.6e6],
  ['kcal', 'energy', 4184],
  ['MJ', 'energy', 1e6],
  ['kJ', 'energy', 1e3],
  ['Wh', 'energy', 3600],
  ['J', 'energy', 1],

  // power, base watt
  ['MW', 'power', 1e6],
  ['kW', 'power', 1e3],
  ['W', 'power', 1],

  // force, base newton
  ['MN', 'force', 1e6],
  ['kN', 'force', 1e3],
  ['N', 'force', 1],

  // density, base kilogram per cubic metre
  ['kg/m³', 'density', 1],
  ['g/cm³', 'density', 1e3],
  ['kg/L', 'density', 1e3],

  // time, base second. The spelled out forms are here because several specs
  // write "12 minutes per km" rather than "12 min", and a bar whose length is
  // a duration needs the figure either way.
  ['minutes', 'time', 60],
  ['minute', 'time', 60],
  ['seconds', 'time', 1],
  ['second', 'time', 1],
  ['hours', 'time', 3600],
  ['hour', 'time', 3600],
  ['ms', 'time', 1e-3],
  ['min', 'time', 60],
  ['h', 'time', 3600],
  ['s', 'time', 1],

  // proportion, its own dimension so a percentage never shares an axis with a
  // measured quantity
  ['%', 'proportion', 1],
];

/* Temperature is handled apart from the table. A drawing may space Celsius
 * values along an axis, which works because the scale is even, but a ratio
 * between two of them means nothing and no family is allowed to take one. */
const TEMPERATURE = [
  ['°C', 'temperature'],
  ['K', 'temperature'],
];

const SYMBOLS = [...UNITS.map((row) => row[0]), ...TEMPERATURE.map((row) => row[0])];

/** Regex-safe form of a unit symbol. */
function escape(symbol) {
  return symbol.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

/* A number, then a unit symbol.
 *
 * The number allows a space as the thousands separator, which is how the
 * course writes 10 000, and a decimal point. The trailing guard keeps "m" in
 * "m of" from matching while letting "m," and "m." through, and keeps "t" from
 * matching the front of a word.
 */
const QUANTITY_RE = new RegExp(
  `(-?\\d(?:[\\d\\u00a0 ]*\\d)?(?:\\.\\d(?:[\\d\\u00a0 ]*\\d)?)?)\\s?(${SYMBOLS.map(escape).join('|')})(?![\\w\\u00b2\\u00b3/])`,
);

/* A bare four figure year, for the timeline and divergence drawings, whose
 * elements are labelled 1791 and 2019 rather than with a unit. Kept narrow on
 * purpose: a loose number match would read the 500 in "500 mm square" as a
 * year the moment the unit table missed the symbol. */
const YEAR_RE = /\b(1[5-9]\d{2}|20\d{2})\b/;

/**
 * The first four figure year in a string, or null.
 *
 * `parseQuantity` reads a year only when it finds no unit before one, which is
 * right for the general case and wrong for a timeline: "1799 bar" describes a
 * bar whose detail happens to mention 0.2 mm, and the figure that decides
 * where it sits on a dated axis is the year in its name, not the millimetres
 * in its description. The timeline asks this question directly.
 */
export function parseYear(text) {
  if (typeof text !== 'string' || text === '') return null;
  const found = YEAR_RE.exec(text);
  if (!found) return null;
  const value = toNumber(found[1]);
  return value === null ? null : { value, reading: found[1] };
}

/** The numeric value of a figure written with spaces between digit groups. */
function toNumber(text) {
  const cleaned = String(text).replace(/[  ]/g, '');
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/** What dimension a unit symbol measures, or null if it is not one we know. */
export function dimensionOf(symbol) {
  const row = UNITS.find((entry) => entry[0] === symbol);
  if (row) return row[1];
  return TEMPERATURE.some((entry) => entry[0] === symbol) ? 'temperature' : null;
}

/**
 * A value in the base unit of its dimension, for comparing two figures written
 * in different units. Temperature returns null: the scale has a true zero
 * somewhere else and a ratio between two Celsius values is meaningless.
 */
export function toBase(value, symbol) {
  const row = UNITS.find((entry) => entry[0] === symbol);
  if (!row || value === null) return null;
  return value * row[2];
}

/**
 * The first quantity in a string, or null.
 *
 * Returns the parsed number, the unit symbol, the dimension, the base-unit
 * value where one exists, and the text exactly as it was written.
 */
export function parseQuantity(text) {
  if (typeof text !== 'string' || text === '') return null;

  const match = QUANTITY_RE.exec(text);
  if (match) {
    const value = toNumber(match[1]);
    if (value === null) return null;
    const unit = match[2];
    return {
      value,
      unit,
      dimension: dimensionOf(unit),
      base: toBase(value, unit),
      reading: `${match[1].replace(/ /g, ' ')} ${unit}`,
    };
  }

  const year = YEAR_RE.exec(text);
  if (year) {
    const value = toNumber(year[1]);
    return { value, unit: '', dimension: 'year', base: value, reading: year[1] };
  }

  return null;
}

/* The same pattern, global, for reading every figure in a sentence. */
const ALL_RE = new RegExp(QUANTITY_RE.source, 'g');

/**
 * Every quantity in a string, in the sequence it was written.
 *
 * The dual and triple scale drawings need this. "15 kt, 7.7 m/s, 28 km/h" is
 * one observable wind written three ways, and the drawing puts each of the
 * three on its own row, so the row a figure belongs to is its position in the
 * sentence.
 */
export function parseAll(text) {
  if (typeof text !== 'string' || text === '') return [];
  const found = [];
  for (const match of text.matchAll(ALL_RE)) {
    const value = toNumber(match[1]);
    if (value === null) continue;
    const unit = match[2];
    found.push({
      value,
      unit,
      dimension: dimensionOf(unit),
      base: toBase(value, unit),
      reading: `${match[1].replace(/ /g, ' ')} ${unit}`,
    });
  }
  return found;
}

/**
 * The range an element covers, or null when it is a single point.
 *
 * Two forms occur in the content. A `value` written as a pair, which is the
 * author being explicit, and a sentence of the shape "about 15 to 25 kg",
 * which is the author writing a band in prose. Both mean the same thing to a
 * drawing that shades a span.
 */
export function rangeOf(element) {
  if (!element || typeof element !== 'object') return null;

  if (Array.isArray(element.value) && element.value.length === 2) {
    const unit = element.unit ?? '';
    const low = parseQuantity(`${element.value[0]} ${unit}`);
    const high = parseQuantity(`${element.value[1]} ${unit}`);
    if (low && high) return { low, high };
  }

  const detail = typeof element.detail === 'string' ? element.detail : '';
  if (/\bto\b/.test(detail)) {
    const found = parseAll(detail);
    if (found.length >= 2 && found[0].dimension === found[1].dimension) {
      /* "0 to 3 kt" leaves the first figure without a symbol of its own, so it
       * is read with the symbol of the one that follows it. */
      return { low: found[0], high: found[1] };
    }
    const bare = /(-?\d[\d ]*(?:\.\d+)?)\s+to\s+/.exec(detail);
    if (bare && found.length >= 1) {
      const low = parseQuantity(`${bare[1]} ${found[0].unit}`);
      if (low) return { low, high: found[0] };
    }
  }

  return null;
}

/**
 * The quantity an element measures, taken from its own fields first and from
 * its detail sentence second.
 *
 * The `value` and `unit` fields are the author saying which figure matters, so
 * they win over anything the sentence happens to mention.
 */
export function quantityOf(element) {
  if (!element || typeof element !== 'object') return null;

  /* A pair is a band. Its single position on an axis is the middle of it,
   * which is what a family uses when it has room for a mark but not a span. */
  const range = rangeOf(element);
  if (range && Array.isArray(element.value)) {
    const middle = (range.low.value + range.high.value) / 2;
    return {
      value: middle,
      unit: range.high.unit,
      dimension: range.high.dimension,
      base: toBase(middle, range.high.unit),
      reading: `${range.low.value} to ${range.high.reading}`,
    };
  }

  if (element.value !== undefined && element.value !== null && !Array.isArray(element.value)) {
    const written = element.unit ? `${element.value} ${element.unit}` : String(element.value);
    const parsed = parseQuantity(written);
    if (parsed) return parsed;
  }

  return parseQuantity(element.detail) ?? parseQuantity(element.label);
}

/**
 * What an element's figure says on the page, even when this module cannot
 * measure it.
 *
 * The aviation tier writes altitudes in the units the flight deck uses, and
 * those are not in the table above: this course does not convert, so no factor
 * for them exists here to convert with. The figure is still the author's, and
 * a drawing that dropped it would be showing a labelled rung with no number on
 * it. So the value and unit fields are set as written, and the drawing simply
 * cannot place that element proportionally.
 */
export function displayReading(element) {
  if (!element || element.value === undefined || element.value === null) return null;
  const unit = typeof element.unit === 'string' ? element.unit : '';
  const suffix = unit ? ` ${unit}` : '';
  if (Array.isArray(element.value)) {
    if (element.value.length !== 2) return null;
    return `${element.value[0]} to ${element.value[1]}${suffix}`;
  }
  return `${element.value}${suffix}`;
}

/**
 * The shared dimension of a list of quantities, or null when they disagree or
 * when any of them is missing.
 *
 * A family renderer calls this to decide between a true scale layout and an
 * evenly spaced one. All or nothing is deliberate: a strip where four elements
 * sit at their true position and the fifth sits wherever there was room would
 * be worse than one that never claimed to be to scale.
 */
export function sharedDimension(quantities) {
  if (!Array.isArray(quantities) || quantities.length < 2) return null;
  if (quantities.some((q) => !q || !q.dimension)) return null;
  const first = quantities[0].dimension;
  return quantities.every((q) => q.dimension === first) ? first : null;
}

/**
 * Positions from 0 to 1 for a set of quantities on a shared axis.
 *
 * `log` is the right choice when the span crosses more than about two decades,
 * which most of this course's scale drawings do: a strip running from a grain
 * of sand to a mountain has nothing to show on a linear axis. The caller
 * passes `scale: 'linear'` where the span is narrow or the quantity is an
 * interval scale such as temperature.
 */
export function positions(quantities, scale = 'auto') {
  const values = quantities.map((q) => (q && q.base !== null ? q.base : q ? q.value : null));
  if (values.some((v) => v === null || !Number.isFinite(v))) return null;

  const low = Math.min(...values);
  const high = Math.max(...values);
  if (low === high) return values.map((_, index) => (values.length === 1 ? 0.5 : index / (values.length - 1)));

  const decades = low > 0 ? Math.log10(high / low) : 0;
  const useLog = scale === 'log' || (scale === 'auto' && low > 0 && decades > 2);

  if (useLog) {
    const from = Math.log10(low);
    const span = Math.log10(high) - from;
    return values.map((v) => (Math.log10(v) - from) / span);
  }

  return values.map((v) => (v - low) / (high - low));
}
