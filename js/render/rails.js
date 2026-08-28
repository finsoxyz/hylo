/* What the two desktop rails carry.
 *
 * docs/DESIGN.md section 7. `js/render/layout.js` owns whether a rail is on
 * screen; this owns what is written in it, and it is repainted on every route
 * change so the right hand deck answers the screen you are actually on.
 *
 * One rule governs everything below: a rail repeats, it does not hold. Every
 * link in the left index is on the course map, and every reference in the
 * right deck is on the unit page it belongs to. That is what lets a learner
 * put either one away without the course losing a value, a reference or a
 * state, which section 7 does not allow at any width.
 */

import { toHash } from '../router.js';
import { formatValue } from '../estimator.js';
import { courseProgress } from '../progress.js';
import { el, measured } from './dom.js';

/* A group of rows under one label. The label is a paragraph rather than a
 * heading: the rails sit beside the screen rather than in it, and a second
 * outline running down the side of the page is what a screen reader would
 * have to walk past to reach the reading column. */
function group(label) {
  const node = el('div', 'hylo-rail__group');
  node.append(el('p', 'section-label', label));
  return node;
}

function railLink(label, hash, { current = false, testid } = {}) {
  const node = el('a', 'hylo-rail__link', label);
  node.href = hash;
  if (testid) node.dataset.testid = testid;
  if (current) node.setAttribute('aria-current', 'page');
  return node;
}

/* ------------------------------------------------------------------------ */
/* The left rail: the module index                                           */
/* ------------------------------------------------------------------------ */

function moduleIndex(content, currentUnitId) {
  const nodes = [];

  const top = group('Course');
  top.append(railLink('Course map', toHash('rail'), { testid: 'rail-index-map' }));
  top.append(railLink('Today', toHash('today')));
  nodes.push(top);

  const foundation = (content.foundation ?? [])
    .map((unitId) => content.units.get(unitId))
    .filter(Boolean);

  if (foundation.length > 0) {
    const section = group('Foundation');
    for (const unit of foundation) {
      section.append(railLink(unit.title ?? unit.id, toHash('unit', { unitId: unit.id }), {
        current: unit.id === currentUnitId,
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
  row.append(el('p', 'hylo-rail__reference-label', anchor.label));
  return row;
}

/* The references a unit teaches, which is the same list the unit page prints
 * further down under "The references this unit teaches". A foundation unit
 * carries none by design and says so rather than showing an empty deck. */
function unitDeck(unit) {
  const nodes = [];
  const anchors = [...unit.anchors.values()];

  if (anchors.length > 0) {
    const section = group('References here');
    for (const anchor of anchors) section.append(referenceRow(anchor));
    nodes.push(section);
  } else {
    const section = group('This unit');
    section.append(el(
      'p',
      'hylo-rail__note',
      'Part of the foundation sequence. Nothing in it is scored, scheduled or reviewed.',
    ));
    nodes.push(section);
  }

  if ((unit.glossary ?? []).length > 0) {
    const terms = group('Terms introduced');
    for (const entry of unit.glossary) {
      const symbol = entry.symbol ? ` (${entry.symbol})` : '';
      terms.append(el('p', 'hylo-rail__note', `${entry.term ?? ''}${symbol}`));
    }
    nodes.push(terms);
  }

  return nodes;
}

/* Away from a unit page the deck says where the learner stands, in the same
 * three counts Today already prints. */
function courseDeck(content, state, now) {
  const progress = courseProgress(content, state, now);
  const section = group('Where you are');
  section.append(el('p', 'hylo-rail__note', `Due now: ${progress.dueNow}`));
  section.append(el('p', 'hylo-rail__note', `Units started: ${progress.unitsStarted} of ${progress.unitsTotal}`));
  section.append(el('p', 'hylo-rail__note', `Units done: ${progress.unitsDone}`));
  return [section];
}

function referenceLinks() {
  const section = group('Reference');
  section.append(railLink('Syllabus', toHash('syllabus')));
  section.append(railLink('Glossary', toHash('glossary')));
  section.append(railLink('Transfer', toHash('transfer')));
  return section;
}

/* ------------------------------------------------------------------------ */

/**
 * Build the painter for the two rails.
 *
 * `left` and `right` are the two aside elements in `index.html`. `paint` takes
 * the route the router is entering, so the deck on the right answers the
 * screen rather than the course in general.
 */
export function createRails({ left, right, content, store, clock = () => new Date() } = {}) {
  return {
    paint(route = {}) {
      const unitId = route.params?.unitId;
      const unit = unitId ? content.units.get(unitId) : null;

      if (left) left.replaceChildren(...moduleIndex(content, unit ? unit.id : null));

      if (right) {
        const deck = unit
          ? unitDeck(unit)
          : courseDeck(content, store?.read?.() ?? {}, clock());
        deck.push(referenceLinks());
        right.replaceChildren(...deck);
      }
    },
  };
}
