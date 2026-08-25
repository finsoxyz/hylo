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
  const title = el('h3', 'map-unit__title');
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
    item.append(el('p', 'map-anchor__due', dueWord(state.anchors?.[anchor.id], now)));
    anchors.append(item);
  }
  if (anchors.childElementCount > 0) row.append(anchors);

  return row;
}

/** Paint the course map into `mount`. */
export function mountRail({ mount, content, store, clock = () => new Date() }) {
  const now = clock();
  const state = store.read();

  const head = el('div', 'stack');
  head.dataset.viewHead = '';
  head.tabIndex = -1;
  head.append(el('p', 'eyebrow', 'Gradation'));
  head.append(el('h1', 'transfer-title', 'Course map'));
  head.append(el(
    'p',
    'prose',
    'Every tier, every unit, and every anchor the course teaches. A unit is marked done when its recent drills settle inside the tolerance and three separate sessions are represented, and from that point it stops offering corrections.',
  ));

  const nodes = [head];

  for (const tier of content.tiers) {
    const section = el('section', 'map-tier');
    section.dataset.testid = 'map-tier';
    section.dataset.tier = tier.id;

    const tierHead = el('div', 'map-tier__head');
    tierHead.append(el('h2', 'map-tier__title', tier.title ?? tier.id));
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
