/* The mark set.
 *
 * docs/DESIGN.md section 7a started these in the rails, and they are the one
 * part of that work worth having on every screen: a mark carrying a state is
 * read without being read, which is what a page of counts and lists most
 * needs. So they live here rather than beside the rails, and every screen
 * draws from the same set.
 *
 * Three rules hold this together.
 *
 * A glyph never carries meaning on its own. Every one sits beside words that
 * say the same thing, so each is aria-hidden and the row reads correctly with
 * the drawing switched off. docs/DESIGN.md section 6 asks for exactly that of
 * every non-text mark in the product.
 *
 * A glyph is drawn, not set. No icon font, no third face, nothing to load.
 * Each is a handful of stroke paths on a 16 unit grid, inheriting currentColor
 * so a row's own colour reaches it.
 *
 * Colour on a glyph means state and nothing else. The accent is the only
 * colour in this product that means something; a mark that is merely
 * decorative stays at --rule or --label. See the .glyph rules in
 * css/components.css.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/* Each entry is a list of [tag, attributes]. Keep them on the 16 unit grid and
 * keep them stroked: a filled glyph beside a stroked one reads as a different
 * weight of thing, which is a distinction this set does not want to make
 * except where it does, on the half filled "under way" ring. */
export const GLYPHS = {
  /* ---- The three states a unit can be in, plus the one it cannot ---- */
  untouched: [['circle', { cx: 8, cy: 8, r: 5.5 }]],
  learning: [
    ['circle', { cx: 8, cy: 8, r: 5.5 }],
    ['path', { d: 'M8 2.5A5.5 5.5 0 0 1 8 13.5Z', class: 'glyph__fill' }],
  ],
  done: [
    ['circle', { cx: 8, cy: 8, r: 5.5 }],
    ['path', { d: 'M5.5 8.2 7.3 10l3.2-3.6' }],
  ],
  /* A page with a turned corner. A foundation unit is read once and nothing
   * about it is scored, so none of the three above would be true of it. */
  reading: [
    ['path', { d: 'M4 2.5h5l3 3v8H4Z' }],
    ['path', { d: 'M9 2.5v3h3' }],
  ],

  /* ---- Places ---- */
  map: [
    ['path', { d: 'M2.5 4.5 6 3l4 1.5L13.5 3v8.5L10 13 6 11.5 2.5 13Z' }],
    ['path', { d: 'M6 3v8.5M10 4.5V13' }],
  ],
  today: [
    ['rect', { x: 2.5, y: 3.5, width: 11, height: 10 }],
    ['path', { d: 'M2.5 6.5h11M5.5 2v3M10.5 2v3' }],
  ],
  book: [
    ['path', { d: 'M3 3h4.2c.6 0 1 .4 1 1v9c0-.6-.4-1-1-1H3Z' }],
    ['path', { d: 'M13.2 3H9c-.6 0-1 .4-1 1v9c0-.6.4-1 1-1h4.2Z' }],
  ],
  tag: [
    ['path', { d: 'M8.4 2.5H13.5v5.1L8 13.1 2.9 8Z' }],
    ['circle', { cx: 10.8, cy: 5.2, r: 1 }],
  ],
  transfer: [['path', { d: 'M3 6h9l-2.4-2.4M13 10H4l2.4 2.4' }]],

  /* ---- Counts and states on a screen ---- */
  due: [
    ['circle', { cx: 8, cy: 8, r: 5.5 }],
    ['path', { d: 'M8 5v3.2l2 1.3' }],
  ],
  started: [['path', { d: 'M3 12.5 6.5 8l3 2.5L13 4' }]],
  /* Concentric rings. A drill is an estimate aimed at a value, and how near it
   * lands is the whole of what the course measures. */
  drill: [
    ['circle', { cx: 8, cy: 8, r: 5.5 }],
    ['circle', { cx: 8, cy: 8, r: 2 }],
  ],

  /* ---- Tiers ---- */
  core: [
    ['circle', { cx: 8, cy: 8, r: 5.5 }],
    ['circle', { cx: 8, cy: 8, r: 1.6, class: 'glyph__fill' }],
  ],
  aviation: [['path', { d: 'M8 2.2v11.6M2.5 9.2 8 6l5.5 3.2M5.6 13.4 8 12.3l2.4 1.1' }]],
  extended: [['path', { d: 'M8 3v10M3 8h10' }]],

  /* ---- Settings and transfer ---- */
  display: [
    ['circle', { cx: 8, cy: 8, r: 5.5 }],
    ['path', { d: 'M8 2.5A5.5 5.5 0 0 0 8 13.5Z', class: 'glyph__fill' }],
  ],
  layers: [['path', { d: 'M8 2.5 13.5 5.5 8 8.5 2.5 5.5ZM2.5 8.9 8 11.9l5.5-3M2.5 11.4 8 14.4l5.5-3' }]],
  archive: [
    ['rect', { x: 2.5, y: 3, width: 11, height: 3 }],
    ['path', { d: 'M3.6 6v7h8.8V6M6.6 8.6h2.8' }],
  ],
  download: [['path', { d: 'M8 2.5v7.4M5.2 7.2 8 10l2.8-2.8M3 12.6h10' }]],
  upload: [['path', { d: 'M8 10.4V3M5.2 5.8 8 3l2.8 2.8M3 13h10' }]],
  key: [
    ['circle', { cx: 5.2, cy: 8, r: 2.7 }],
    ['path', { d: 'M7.9 8h5.6M11.4 8v2.4' }],
  ],
  reset: [
    ['path', { d: 'M12.8 8a4.8 4.8 0 1 1-1.6-3.6' }],
    ['path', { d: 'M13.2 2.6v2.8h-2.8' }],
  ],
};

/**
 * Draw one mark.
 *
 * `className` takes the state classes in css/components.css, which is where a
 * mark gets its colour. Decoration as far as assistive technology is
 * concerned, always: see the rule at the top of this file.
 */
export function glyph(name, className = '', doc = document) {
  const spec = GLYPHS[name] ?? GLYPHS.untouched;
  const node = doc.createElementNS(SVG_NS, 'svg');
  node.setAttribute('class', `glyph ${className}`.trim());
  node.setAttribute('viewBox', '0 0 16 16');
  node.setAttribute('aria-hidden', 'true');
  node.setAttribute('focusable', 'false');
  for (const [tag, attributes] of spec) {
    const shape = doc.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attributes)) shape.setAttribute(key, String(value));
    node.append(shape);
  }
  return node;
}

/* Which mark a tier wears, by the id in content/manifest.json. A tier the
 * manifest gains later gets the neutral one rather than no mark at all, which
 * would leave one heading in a column of headings sitting out of line. */
const TIER_GLYPH = {
  foundation: 'reading',
  core: 'core',
  aviation: 'aviation',
  extended: 'extended',
};

export function tierGlyphName(tierId) {
  return TIER_GLYPH[tierId] ?? 'core';
}

/**
 * The mark and the colour class for a unit's state.
 *
 * The three statuses are the ones `js/progress.js` reports and the course map
 * prints in words. A foundation unit has none of them: it carries no drills
 * and no anchors, so it is read rather than worked, and it is finished when
 * every teaching lesson in it has been seen.
 *
 * Untouched is quiet on purpose, and says so with a class rather than by
 * leaving one off. A course nobody has started should read as quiet, not as
 * twenty marks each asking for a look, and stating it means no screen has to
 * reach back over these rules with a selector of its own to get it.
 *
 * An unread foundation unit is not one of the three states and does not take
 * the quiet class: it is a kind of unit rather than a stage of one, so its
 * page mark stays at the neutral --label.
 */
export function unitMark(unit, state = {}, progressOf = null) {
  if (unit.tier === 'foundation') {
    const seen = new Set(state.units?.[unit.id]?.lessonsSeen ?? []);
    const teaching = unit.lessons.filter((lesson) => lesson.teaching);
    const read = teaching.length > 0 && teaching.every((lesson) => seen.has(lesson.id));
    return { mark: read ? 'done' : 'reading', markClass: read ? 'glyph--done' : '' };
  }
  const status = progressOf ? progressOf() : (state.units?.[unit.id]?.status ?? 'untouched');
  if (status === 'done') return { mark: 'done', markClass: 'glyph--done' };
  if (status === 'learning') return { mark: 'learning', markClass: 'glyph--active' };
  return { mark: 'untouched', markClass: 'glyph--quiet' };
}
