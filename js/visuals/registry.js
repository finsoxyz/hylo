/* Which drawing each `kind` of visual specification asks for.
 *
 * The course carries 82 specifications across 61 distinct kinds, most of them
 * used once or twice. Sixty one bespoke drawings would be sixty one things to
 * keep in step with the tokens; instead each kind names one of nine families
 * and passes it options. `log-strip`, `band-scale` and `dual-scale` are all
 * the same drawing with different settings, and saying so here is what keeps
 * them looking like one product.
 *
 * This file holds data and nothing else. It touches no DOM, which is what lets
 * tools/validate-content.mjs import it and fail a content file whose kind has
 * no entry, rather than letting a new kind quietly render as a fallback that
 * nobody looks at.
 *
 * Adding a kind to the content means adding a line here. That is the intended
 * cost: it is the moment to decide which existing drawing it is a variant of.
 */

/** The nine families. A kind maps to exactly one. */
export const FAMILIES = Object.freeze([
  'scale',
  'ladder',
  'nesting',
  'panels',
  'flow',
  'bars',
  'plot',
  'timeline',
  'instrument',
]);

/* kind: [family, options]
 *
 * Options are read by the family. The common ones:
 *   scale     'log' | 'linear' | 'auto', how an axis spaces its marks
 *   lanes     how many parallel axes a scale drawing carries
 *   band      elements are ranges rather than points
 *   shape     'square' | 'cube' | 'volume', what a nesting drawing draws
 *   columns   how many panels sit side by side, or 0 for one per element
 *   overlay   panels are drawn on top of one another rather than beside
 *   axis      'x' | 'y', which way a plot or a ladder runs
 */
const KINDS = {
  // ---- scale: one or more axes with marks, bands or both ----
  'log-strip': ['scale', { scale: 'log' }],
  'band-scale': ['scale', { scale: 'auto', band: true }],
  'band-spectrum': ['scale', { scale: 'linear', band: true, spectrum: true }],
  'range-band': ['scale', { scale: 'auto', band: true }],
  'detail-scale': ['scale', { scale: 'linear', magnify: true }],
  'deviation-scale': ['scale', { scale: 'linear', deviation: true }],
  'dual-scale': ['scale', { scale: 'auto', lanes: 2 }],
  'triple-scale': ['scale', { scale: 'auto', lanes: 3 }],
  'stacked-scale': ['scale', { scale: 'linear', lanes: 2, stacked: true }],
  'scale-with-labels': ['scale', { scale: 'log' }],
  'true-scale-strip': ['scale', { scale: 'log', trueScale: true }],

  // ---- ladder: steps or levels read from top to bottom ----
  'decimal-ladder': ['ladder', { step: 'decade' }],
  'interval-ladder': ['ladder', { step: 'interval' }],
  'quantity-to-unit-map': ['ladder', { step: 'interval', pairs: true }],
  'vertical-profile': ['ladder', { step: 'height', profile: true }],
  'vertical-section': ['ladder', { step: 'height', profile: true }],
  'cross-section': ['ladder', { step: 'height', profile: true, section: true }],
  'approach-profile': ['ladder', { step: 'height', profile: true, slope: true }],

  // ---- nesting: shapes inside shapes, at true relative size where possible ----
  'nested-squares': ['nesting', { shape: 'square' }],
  'nested-cubes': ['nesting', { shape: 'cube' }],
  'nested-volumes': ['nesting', { shape: 'volume' }],
  'cube-decomposition': ['nesting', { shape: 'cube', decompose: true }],
  'inscribed-shapes': ['nesting', { shape: 'square', inscribe: true }],
  'unit-tiling': ['nesting', { shape: 'square', tile: true }],
  'scaling-comparison': ['nesting', { shape: 'square', sequence: true }],
  'area-comparison': ['nesting', { shape: 'square', sequence: true }],
  /* Equal by construction: one volume repeated, with a different material
   * each time. The shapes must not vary with the figures, because the fact
   * that they do not vary is the lesson. */
  'equal-volume-comparison': ['nesting', { shape: 'volume', sequence: true, equal: true }],
  'stacked-volumes': ['nesting', { shape: 'volume', sequence: true }],

  // ---- panels: cases set beside one another ----
  'before-after-pair': ['panels', { columns: 2 }],
  'comparison-pair': ['panels', { columns: 2 }],
  'two-case-comparison': ['panels', { columns: 2 }],
  'path-comparison': ['panels', { columns: 2 }],
  'split-etymology': ['panels', { columns: 2, split: true }],
  'plan-and-section': ['panels', { columns: 2 }],
  'comparison-set': ['panels', { columns: 0 }],
  'decision-panels': ['panels', { columns: 0 }],
  'figure-with-dimensions': ['panels', { columns: 0, dimensioned: true }],
  'plan-with-cone': ['panels', { columns: 0, cone: true }],
  'overlay-comparison': ['panels', { columns: 0, overlay: true }],

  // ---- flow: nodes joined by labelled links ----
  'chain-diagram': ['flow', { shape: 'chain' }],
  'derivation-tree': ['flow', { shape: 'tree' }],
  'sequence-strip': ['flow', { shape: 'chain', numbered: true }],
  'annotated-string': ['flow', { shape: 'string' }],

  // ---- bars: one row per element, length carrying the figure ----
  'paired-bars': ['bars', { paired: true }],
  'stacked-bar': ['bars', { stacked: true }],
  'rate-table-as-bars': ['bars', {}],
  'time-bar': ['bars', { stacked: true, axis: 'time' }],
  'timeline-bars': ['bars', { axis: 'time' }],

  // ---- plot: a curve or a set of lines against axes ----
  'divergence-plot': ['plot', { shape: 'diverge', from: 'zero' }],
  'diverging-lines': ['plot', { shape: 'diverge' }],
  'curve-with-bands': ['plot', { shape: 'curve', bands: true }],
  'curve-with-marks': ['plot', { shape: 'curve', marks: true }],
  'multi-axis-plot': ['plot', { shape: 'curve', axes: 2 }],
  'chart-with-scale': ['plot', { shape: 'curve', marks: true }],
  'distribution-pair': ['plot', { shape: 'distribution', series: 2 }],
  'distribution-with-line': ['plot', { shape: 'distribution', line: true }],

  // ---- timeline: events along a dated axis ----
  timeline: ['timeline', {}],
  'timeline-with-inset': ['timeline', { inset: true }],

  // ---- instrument: a face, an envelope, a set of components ----
  'instrument-face': ['instrument', { shape: 'face' }],
  'envelope-diagram': ['instrument', { shape: 'envelope' }],
  'vector-diagram': ['instrument', { shape: 'vector' }],
};

/** Every kind the renderer knows, sorted, for the content validator. */
export function knownKinds() {
  return Object.keys(KINDS).sort();
}

/** The family and options for a kind, or null when it has no entry. */
export function lookup(kind) {
  const entry = KINDS[kind];
  if (!entry) return null;
  return { kind, family: entry[0], options: entry[1] };
}
