/* The syllabus.
 *
 * BUILD.md section 12c: "The course as a whole carries a syllabus page listing
 * every tier and unit with its objectives."
 *
 * Everything on this screen is read out of the loaded content. Nothing is
 * listed by hand, which is the point: a unit added to the manifest appears here
 * without anybody remembering to add it, and a unit whose objectives change
 * cannot end up described one way here and another way on its own page.
 *
 * The foundation sequence comes first, because that is the sequence order, and
 * it is labelled as read-once rather than given a lesson count it would be
 * measured against.
 *
 * What a unit contains was a sentence of four counts under every title, twenty
 * four of them down one page, which is the shape nobody reads. It is a row of
 * marked figures instead: same numbers, scanned rather than parsed, and they
 * line up down the page so two units can be compared by eye.
 */

import { toHash } from '../router.js';
import { el, link } from './dom.js';
import { count } from './chips.js';
import { glyph, tierGlyphName } from './glyphs.js';

/* Lesson types that count as teaching when this screen says what a unit
 * contains. It matches the split tools/audit-content.mjs enforces, which is
 * the one BUILD.md section 12 names. `js/content.js` carries a narrower
 * `teaching` flag for a different question, what a session may put on screen,
 * and reading that one here would undercount every exploration. */
const TEACHING_TYPES = ['explain', 'strategy', 'explore'];
const PRACTICE_TYPES = ['drill', 'review'];

function countTypes(unit, types) {
  return unit.lessons.filter((lesson) => types.includes(lesson.type)).length;
}

/** What is in a unit, as a row of marked figures under its title. */
function shapeRow(unit) {
  const teaching = countTypes(unit, TEACHING_TYPES);
  /* `buildUnit` in js/content.js lifts drills out of `lessons` into their own
   * list, so they are counted from there and `review` from what is left. */
  const practice = countTypes(unit, PRACTICE_TYPES) + unit.drills.length;
  const anchors = unit.anchors.size;

  const row = el('div', 'count-row');
  row.dataset.testid = 'syllabus-shape';
  row.append(count('book', teaching, `teaching ${teaching === 1 ? 'lesson' : 'lessons'}`));
  if (anchors > 0) row.append(count('tag', anchors, anchors === 1 ? 'reference' : 'references'));
  if (practice > 0) row.append(count('drill', practice, practice === 1 ? 'question' : 'questions'));
  if (typeof unit.estimatedMinutes === 'number') {
    row.append(count('due', unit.estimatedMinutes, 'minutes or so'));
  }
  return row;
}

function unitEntry(unit) {
  const entry = el('article', 'map-unit');
  entry.dataset.testid = 'syllabus-unit';
  entry.dataset.unit = unit.id;

  const head = el('div', 'map-unit__head');
  const title = el('h3', 'map-unit__title');
  title.append(link(unit.title ?? unit.id, toHash('unit', { unitId: unit.id }), { testid: 'syllabus-unit-link' }));
  head.append(title);
  entry.append(head);

  entry.append(shapeRow(unit));

  if ((unit.objectives ?? []).length > 0) {
    const list = el('ul', 'bullets');
    for (const line of unit.objectives) list.append(el('li', 'prose', line));
    entry.append(list);
  }

  return entry;
}

function section({ id, title, note, units }) {
  const node = el('section', 'map-tier');
  node.dataset.testid = 'syllabus-tier';
  node.dataset.tier = id;

  const head = el('div', 'map-tier__head');
  const heading = el('h2', 'map-tier__title marked-title');
  heading.append(glyph(tierGlyphName(id)));
  heading.append(el('span', '', title));
  head.append(heading);
  head.append(el('p', 'map-tier__status', `${units.length} ${units.length === 1 ? 'unit' : 'units'}`));
  node.append(head);
  if (note) node.append(el('p', 'prose', note));

  for (const unit of units) node.append(unitEntry(unit));
  return node;
}

const TIER_NOTES = {
  core: 'Everything a metric-raised person uses without thinking. Required.',
  aviation: 'Unlocks alongside core rather than after it. This is the one tier where mixed units are taught as first-class content, because that is the real operating environment.',
  extended: 'Optional, and switched on from settings once the core tier is settled.',
};

/** Paint the syllabus into `mount`. */
export function mountSyllabus({ mount, content }) {
  const head = el('div', 'stack');
  head.dataset.viewHead = '';
  head.tabIndex = -1;
  head.append(el('h1', 'transfer-title', 'Syllabus'));
  head.append(el(
    'p',
    'prose',
    'Every unit in the course with what it is for. The objectives under each one are what you should be able to do when it is marked done, so they are worth reading before a unit rather than after it.',
  ));
  head.append(link('Glossary', toHash('glossary'), { className: 'link', testid: 'syllabus-glossary' }));

  const nodes = [head];

  const foundation = (content.foundation ?? [])
    .map((unitId) => content.units.get(unitId))
    .filter(Boolean);

  if (foundation.length > 0) {
    nodes.push(section({
      id: 'foundation',
      title: 'Foundation',
      note: 'Worked through once, at the start. No questions and no review dates.',
      units: foundation,
    }));
  }

  for (const tier of content.tiers) {
    const units = tier.units.map((unitId) => content.units.get(unitId)).filter(Boolean);
    if (units.length === 0) continue;
    nodes.push(section({
      id: tier.id,
      title: tier.title ?? tier.id,
      note: TIER_NOTES[tier.id] ?? '',
      units,
    }));
  }

  mount.replaceChildren(...nodes);
}
