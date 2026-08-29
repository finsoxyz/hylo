/* The course map.
 *
 * BUILD.md section 11 calls this the rail: every tier, unit and anchor in one
 * place. Section 10 cut the course wide measurement axis and says not to
 * rebuild a smaller version of it, so there is no shared scale line here and
 * no legend. What is left is a list that reads top to bottom: tier, then unit,
 * then the anchors that unit teaches, each with a plain count of where it
 * stands.
 */

import { toHash } from '../router.js';
import { progressBar } from '../components/progress-bar.js';
import { formatValue } from '../estimator.js';
import { unitProgress } from '../progress.js';
import { el, link, measured } from './dom.js';
import { glyph, tierGlyphName, unitMark } from './glyphs.js';

const STATUS_WORD = {
  untouched: 'not started',
  learning: 'in progress',
  done: 'done',
};

const DAY_MS = 24 * 60 * 60 * 1000;

/* When an anchor comes back round. Written as a plain phrase rather than a
 * date, because the answer the learner wants is "is this waiting for me". */
function dueWord(anchorState, now) {
  if (!anchorState) return 'not met yet';
  const dueAt = Date.parse(anchorState.dueAt ?? '');
  if (Number.isNaN(dueAt)) return 'not met yet';
  const days = Math.round((dueAt - now.getTime()) / DAY_MS);
  if (days <= 0) return 'due now';
  if (days === 1) return 'due tomorrow';
  return `due in ${days} days`;
}

function unitRow(unit, state, now) {
  const progress = unitProgress(unit, state, now);

  const row = el('article', 'map-unit');
  row.dataset.testid = 'map-unit';
  row.dataset.unit = unit.id;

  const head = el('div', 'map-unit__head');
  const title = el('h3', 'map-unit__title marked-title');
  const { mark, markClass } = unitMark(unit, state, () => progress.status);
  title.append(glyph(mark, markClass));
  title.append(link(unit.title ?? unit.id, toHash('unit', { unitId: unit.id }), { testid: 'map-unit-link' }));
  head.append(title);
  head.append(el('p', 'map-unit__status', STATUS_WORD[progress.status] ?? progress.status));
  row.append(head);

  row.append(progressBar(
    progress.fraction,
    `${unit.title ?? unit.id}: ${progress.lessonsSeen} of ${progress.lessonsTotal} lessons read, ${progress.anchorsMet} of ${progress.anchorsTotal} anchors met.`,
  ));

  const counts = el('dl', 'summary summary--tight');
  counts.append(el('dt', '', 'Lessons read'), el('dd', 'value', `${progress.lessonsSeen} of ${progress.lessonsTotal}`));
  counts.append(el('dt', '', 'Anchors met'), el('dd', 'value', `${progress.anchorsMet} of ${progress.anchorsTotal}`));
  counts.append(el('dt', '', 'Due now'), el('dd', 'value', String(progress.dueNow)));
  row.append(counts);

  const anchors = el('ul', 'map-anchors');
  for (const anchor of unit.anchors.values()) {
    const item = el('li', 'map-anchor');
    item.append(measured('map-anchor__value', formatValue(anchor.value, anchor.unit)));
    item.append(el('p', 'map-anchor__label', anchor.label));
    /* An anchor waiting for the learner is the one thing on this page worth a
     * colour, so the clock beside it takes the accent and the rest stay
     * quiet. The word says the same either way. */
    const word = dueWord(state.anchors?.[anchor.id], now);
    const due = el('p', 'map-anchor__due');
    due.append(glyph('due', word === 'due now' ? 'glyph--active' : 'glyph--quiet'));
    due.append(el('span', '', word));
    item.append(due);
    anchors.append(item);
  }
  if (anchors.childElementCount > 0) row.append(anchors);

  return row;
}

/* The foundation sequence gets a plainer row than a tier unit does. It carries
 * no anchors and no drills by design, so `unitRow` would print "0 of 0 anchors
 * met" and a progress bar that can never move, which reads as something broken
 * rather than as something finished. BUILD.md section 6: read once, no
 * scheduling. */
function foundationRow(unit, state) {
  const seen = new Set(state.units?.[unit.id]?.lessonsSeen ?? []);
  const teaching = unit.lessons.filter((lesson) => lesson.teaching);
  const read = teaching.filter((lesson) => seen.has(lesson.id)).length;

  const row = el('article', 'map-unit');
  row.dataset.testid = 'map-foundation-unit';
  row.dataset.unit = unit.id;

  const head = el('div', 'map-unit__head');
  const title = el('h3', 'map-unit__title marked-title');
  const { mark, markClass } = unitMark({ ...unit, tier: 'foundation' }, state);
  title.append(glyph(mark, markClass));
  /* A testid of its own rather than "map-unit-link". The two rows look alike
   * and mean different things: a tier unit has anchors, drills and a status,
   * and a foundation unit has none of them. A test reaching for the first unit
   * on the map wants a tier unit. */
  title.append(link(unit.title ?? unit.id, toHash('unit', { unitId: unit.id }), { testid: 'map-foundation-link' }));
  head.append(title);
  head.append(el('p', 'map-unit__status', read === 0 ? 'not read yet' : read >= teaching.length ? 'read' : 'part read'));
  row.append(head);

  return row;
}

/** Paint the course map into `mount`. */
export function mountRail({ mount, content, store, clock = () => new Date() }) {
  const now = clock();
  const state = store.read();

  const head = el('div', 'stack');
  head.dataset.viewHead = '';
  head.tabIndex = -1;
  head.append(el('h1', 'transfer-title', 'Course map'));
  head.append(el(
    'p',
    'prose',
    'Every tier, every unit, and every anchor the course teaches. A unit is marked done when its recent drills settle inside the tolerance and three separate sessions are represented, and from that point it stops offering corrections.',
  ));

  /* The syllabus and the glossary live here rather than in the nav. BUILD.md
   * section 10 is explicit that crowding was the persistent problem, and the
   * nav already carries four items at 402px. Both belong to the course map in
   * any event: one lists what the course covers, the other defines the terms
   * it uses. */
  const references = el('p', 'action-note');
  references.append(link('Syllabus', toHash('syllabus'), { className: 'link', testid: 'rail-syllabus' }));
  references.append(el('span', '', ' and '));
  references.append(link('glossary', toHash('glossary'), { className: 'link', testid: 'rail-glossary' }));
  references.append(el('span', '', '.'));
  head.append(references);

  const nodes = [head];

  const foundation = (content.foundation ?? [])
    .map((unitId) => content.units.get(unitId))
    .filter(Boolean);

  if (foundation.length > 0) {
    const section = el('section', 'map-tier');
    section.dataset.testid = 'map-foundation';
    section.dataset.tier = 'foundation';

    const foundationHead = el('div', 'map-tier__head');
    const foundationTitle = el('h2', 'map-tier__title marked-title');
    foundationTitle.append(glyph(tierGlyphName('foundation')));
    foundationTitle.append(el('span', '', 'Foundation'));
    foundationHead.append(foundationTitle);
    foundationHead.append(el('p', 'map-tier__status', 'read once, not scheduled'));
    section.append(foundationHead);
    section.append(el(
      'p',
      'prose',
      'What the base units are, how the prefixes work as one decimal ladder, and how to use this course. Nothing here is drilled or reviewed. Read it before the tiers below, or come back to it whenever a term stops making sense.',
    ));

    for (const unit of foundation) section.append(foundationRow(unit, state));
    nodes.push(section);
  }

  for (const tier of content.tiers) {
    const section = el('section', 'map-tier');
    section.dataset.testid = 'map-tier';
    section.dataset.tier = tier.id;

    const tierHead = el('div', 'map-tier__head');
    const tierTitle = el('h2', 'map-tier__title marked-title');
    tierTitle.append(glyph(tierGlyphName(tier.id)));
    tierTitle.append(el('span', '', tier.title ?? tier.id));
    tierHead.append(tierTitle);
    const status = state.tiers?.[tier.id] ?? 'active';
    tierHead.append(el('p', 'map-tier__status', status === 'active' ? 'in the rotation' : 'paused'));
    section.append(tierHead);

    for (const unitId of tier.units) {
      const unit = content.units.get(unitId);
      if (unit) section.append(unitRow(unit, state, now));
    }

    nodes.push(section);
  }

  mount.replaceChildren(...nodes);
}
