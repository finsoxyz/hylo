/* What the two desktop rails carry.
 *
 * docs/DESIGN.md section 7a. `js/render/layout.js` owns whether a rail is on
 * screen; this owns what is written in it, and it is repainted on every route
 * change so the deck on the right answers the screen you are actually on.
 *
 * One rule governs everything below: a rail repeats, it does not hold. Every
 * link in the left index is on the course map, and every reference in the
 * right deck is on the unit page it belongs to. That is what lets a learner
 * put either one away without the course losing a value, a reference or a
 * state, which section 7 does not allow at any width.
 *
 * The second rule is that a rail is scanned rather than read. Twenty four unit
 * names stacked in a column is a wall, and the way out of it is not shorter
 * words: it is a mark that carries the state so the words do not have to. Each
 * row leads with a glyph, the counts on the right are bars rather than
 * sentences, and the terms a unit introduces are their symbols.
 */

import { toHash } from '../router.js';
import { progressBar } from '../components/progress-bar.js';
import { formatValue } from '../estimator.js';
import { courseProgress, unitProgress } from '../progress.js';
import { el, measured } from './dom.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/* The glyph set. Each entry is a list of [element, attributes] pairs, drawn at
 * 16 by 16 in currentColor with no fill unless the shape asks for one.
 *
 * Three of them are the three states a unit can be in, and they are the same
 * three words the course map prints: not started, in progress, done. An empty
 * ring, a ring half filled, and a ring with a check. Two things a learner has
 * to tell apart at a glance should differ in shape and not only in weight, so
 * the done mark gains a stroke rather than merely darkening. */
const GLYPHS = {
  untouched: [['circle', { cx: 8, cy: 8, r: 5.5 }]],
  learning: [
    ['circle', { cx: 8, cy: 8, r: 5.5 }],
    ['path', { d: 'M8 2.5A5.5 5.5 0 0 1 8 13.5Z', class: 'hylo-rail__glyph-fill' }],
  ],
  done: [
    ['circle', { cx: 8, cy: 8, r: 5.5 }],
    ['path', { d: 'M5.5 8.2 7.3 10l3.2-3.6' }],
  ],
  /* A page with a turned corner, for a foundation unit: read once, nothing
   * scored, so none of the three states above would be true of it. */
  reading: [
    ['path', { d: 'M4 2.5h5l3 3v8H4Z' }],
    ['path', { d: 'M9 2.5v3h3' }],
  ],
  map: [
    ['path', { d: 'M2.5 4.5 6 3l4 1.5L13.5 3v8.5L10 13 6 11.5 2.5 13Z' }],
    ['path', { d: 'M6 3v8.5M10 4.5V13' }],
  ],
  today: [
    ['rect', { x: 2.5, y: 3.5, width: 11, height: 10 }],
    ['path', { d: 'M2.5 6.5h11M5.5 2v3M10.5 2v3' }],
  ],
  due: [
    ['circle', { cx: 8, cy: 8, r: 5.5 }],
    ['path', { d: 'M8 5v3.2l2 1.3' }],
  ],
  started: [['path', { d: 'M3 12.5 6.5 8l3 2.5L13 4' }]],
  book: [
    ['path', { d: 'M3 3h4.2c.6 0 1 .4 1 1v9c0-.6-.4-1-1-1H3Z' }],
    ['path', { d: 'M13.2 3H9c-.6 0-1 .4-1 1v9c0-.6.4-1 1-1h4.2Z' }],
  ],
  tag: [
    ['path', { d: 'M8.4 2.5H13.5v5.1L8 13.1 2.9 8Z' }],
    ['circle', { cx: 10.8, cy: 5.2, r: 1 }],
  ],
  transfer: [['path', { d: 'M3 6h9l-2.4-2.4M13 10H4l2.4 2.4' }]],
};

function glyph(name, className = '') {
  const spec = GLYPHS[name] ?? GLYPHS.untouched;
  const node = document.createElementNS(SVG_NS, 'svg');
  node.setAttribute('class', `hylo-rail__glyph ${className}`.trim());
  node.setAttribute('viewBox', '0 0 16 16');
  /* Every glyph here sits beside words that already say the same thing, so as
   * far as a screen reader is concerned it is decoration. */
  node.setAttribute('aria-hidden', 'true');
  node.setAttribute('focusable', 'false');
  for (const [tag, attributes] of spec) {
    const shape = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attributes)) shape.setAttribute(key, String(value));
    node.append(shape);
  }
  return node;
}

/* A group of rows under one label. The label is a paragraph rather than a
 * heading: the rails sit beside the screen rather than in it, and a second
 * outline running down the side of the page is what a screen reader would have
 * to walk past to reach the reading column. */
function group(label) {
  const node = el('div', 'hylo-rail__group');
  const head = el('div', 'hylo-rail__label');
  head.append(el('p', 'section-label', label));
  node.append(head);
  return node;
}

function railLink(label, hash, { current = false, mark = 'untouched', markClass = '', place = false, testid } = {}) {
  /* A place to go and a thing to learn are set in different faces, monospace
   * and display, the same split the top bar and the course map already use. */
  const node = el('a', `hylo-rail__link${place ? ' hylo-rail__link--place' : ''}`);
  node.href = hash;
  if (testid) node.dataset.testid = testid;
  if (current) node.setAttribute('aria-current', 'page');
  node.append(glyph(mark, markClass));
  /* The visible text is clamped to two lines in css/components.css. The title
   * carries the rest for a pointer, and the accessible name is the whole
   * string either way, because the clamp is a paint and not a truncation. */
  const title = el('span', 'hylo-rail__title', label);
  title.title = label;
  node.append(title);
  return node;
}

/* ------------------------------------------------------------------------ */
/* The left rail: the module index                                           */
/* ------------------------------------------------------------------------ */

/* Which of the three marks a unit has earned. A foundation unit is not one of
 * the three: it carries no drills and no anchors, so it is read rather than
 * worked, and it gets the page mark instead. */
function unitMark(unit, state, now, isFoundation) {
  if (isFoundation) {
    const seen = new Set(state.units?.[unit.id]?.lessonsSeen ?? []);
    const teaching = unit.lessons.filter((lesson) => lesson.teaching);
    const read = teaching.length > 0 && teaching.every((lesson) => seen.has(lesson.id));
    return { mark: read ? 'done' : 'reading', markClass: read ? 'hylo-rail__glyph--done' : 'hylo-rail__glyph--reading' };
  }
  const status = unitProgress(unit, state, now).status;
  if (status === 'done') return { mark: 'done', markClass: 'hylo-rail__glyph--done' };
  if (status === 'learning') return { mark: 'learning', markClass: 'hylo-rail__glyph--active' };
  /* Untouched carries no class, so it stays at --rule and a course nobody has
   * started yet reads as quiet rather than as twenty marks demanding a look. */
  return { mark: 'untouched', markClass: '' };
}

function moduleIndex(content, state, now, currentUnitId) {
  const nodes = [];

  const top = group('Course');
  top.append(railLink('Course map', toHash('rail'), { mark: 'map', place: true, testid: 'rail-index-map' }));
  top.append(railLink('Today', toHash('today'), { mark: 'today', place: true }));
  nodes.push(top);

  const foundation = (content.foundation ?? [])
    .map((unitId) => content.units.get(unitId))
    .filter(Boolean);

  if (foundation.length > 0) {
    const section = group('Foundation');
    for (const unit of foundation) {
      section.append(railLink(unit.title ?? unit.id, toHash('unit', { unitId: unit.id }), {
        current: unit.id === currentUnitId,
        ...unitMark(unit, state, now, true),
        testid: 'rail-index-unit',
      }));
    }
    nodes.push(section);
  }

  for (const tier of content.tiers) {
    const section = group(tier.title ?? tier.id);
    for (const unitId of tier.units) {
      const unit = content.units.get(unitId);
      if (!unit) continue;
      section.append(railLink(unit.title ?? unit.id, toHash('unit', { unitId: unit.id }), {
        current: unit.id === currentUnitId,
        ...unitMark(unit, state, now, false),
        testid: 'rail-index-unit',
      }));
    }
    if (section.childElementCount > 1) nodes.push(section);
  }

  return nodes;
}

/* ------------------------------------------------------------------------ */
/* The right rail: the reference deck                                        */
/* ------------------------------------------------------------------------ */

function referenceRow(anchor) {
  const row = el('div', 'hylo-rail__reference');
  row.dataset.testid = 'rail-reference';
  row.append(measured('hylo-rail__reference-value', formatValue(anchor.value, anchor.unit)));
  const label = el('p', 'hylo-rail__reference-label', anchor.label);
  label.title = anchor.label;
  row.append(label);
  return row;
}

/* A count with a mark beside it, and a bar under it when the count is part of
 * something. Three sentences of the form "units started: 0 of 20" was the
 * densest text in either rail and the least worth reading as words. */
function stat(mark, label, value, { fraction = null, meterLabel, waiting = false } = {}) {
  const row = el('div', `hylo-rail__stat${waiting ? ' hylo-rail__stat--waiting' : ''}`);
  row.dataset.testid = 'rail-stat';
  row.append(glyph(mark));
  row.append(el('span', '', label));
  row.append(el('span', 'hylo-rail__stat-value', value));
  if (fraction !== null) {
    const meter = el('div', 'hylo-rail__meter');
    meter.append(progressBar(fraction, meterLabel ?? `${label}, ${value}.`));
    row.append(meter);
  }
  return row;
}

/* The references a unit teaches, which is the same list the unit page prints
 * under "The references this unit teaches". A foundation unit carries none by
 * design, so its deck leads with what it does carry instead. */
function unitDeck(unit) {
  const nodes = [];
  const anchors = [...unit.anchors.values()];

  if (anchors.length > 0) {
    const section = group('References here');
    for (const anchor of anchors) section.append(referenceRow(anchor));
    nodes.push(section);
  }

  if ((unit.glossary ?? []).length > 0) {
    const section = group('Terms');
    const list = el('div', 'hylo-rail__terms');
    for (const entry of unit.glossary) {
      const chip = el('span', 'hylo-rail__term');
      chip.title = entry.definition ?? entry.term ?? '';
      if (entry.symbol) chip.append(el('span', 'hylo-rail__term-symbol', entry.symbol));
      chip.append(el('span', '', entry.term ?? ''));
      list.append(chip);
    }
    section.append(list);
    nodes.push(section);
  }

  return nodes;
}

/* Away from a unit page the deck says where the learner stands, in the same
 * three counts Today already prints. */
function courseDeck(content, state, now) {
  const progress = courseProgress(content, state, now);
  const section = group('Where you are');
  section.append(stat('due', 'Due now', String(progress.dueNow), { waiting: progress.dueNow > 0 }));
  section.append(stat('started', 'Started', `${progress.unitsStarted}/${progress.unitsTotal}`, {
    fraction: progress.unitsTotal === 0 ? 0 : progress.unitsStarted / progress.unitsTotal,
    meterLabel: `${progress.unitsStarted} of ${progress.unitsTotal} units started.`,
  }));
  section.append(stat('done', 'Done', `${progress.unitsDone}/${progress.unitsTotal}`, {
    fraction: progress.unitsTotal === 0 ? 0 : progress.unitsDone / progress.unitsTotal,
    meterLabel: `${progress.unitsDone} of ${progress.unitsTotal} units marked done.`,
  }));
  return [section];
}

function referenceLinks() {
  const section = group('Reference');
  section.append(railLink('Syllabus', toHash('syllabus'), { mark: 'book', place: true }));
  section.append(railLink('Glossary', toHash('glossary'), { mark: 'tag', place: true }));
  section.append(railLink('Transfer', toHash('transfer'), { mark: 'transfer', place: true }));
  return section;
}

/* ------------------------------------------------------------------------ */

/**
 * Build the painter for the two rails.
 *
 * `left` and `right` are the inner block of each aside in `index.html`, not
 * the aside itself: the aside is what clips, and the block is what has a fixed
 * width and can therefore be painted without the collapse re-wrapping it.
 */
export function createRails({ left, right, content, store, clock = () => new Date() } = {}) {
  return {
    paint(route = {}) {
      const now = clock();
      const state = store?.read?.() ?? {};
      const unitId = route.params?.unitId;
      const unit = unitId ? content.units.get(unitId) : null;

      if (left) left.replaceChildren(...moduleIndex(content, state, now, unit ? unit.id : null));

      if (right) {
        const deck = unit ? unitDeck(unit) : courseDeck(content, state, now);
        deck.push(referenceLinks());
        right.replaceChildren(...deck);
      }
    },
  };
}
