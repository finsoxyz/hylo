/* The glossary.
 *
 * BUILD.md section 12c: "a glossary of every term and unit symbol introduced."
 *
 * Like the syllabus, this is assembled from the content rather than written
 * here. Each unit file carries a `glossary` array of terms it introduces, and
 * this screen gathers them, sorts them, and says which unit each came from. A
 * term defined in two units keeps the first definition and lists both units,
 * which is the honest behaviour: the alternative is a screen that silently
 * shows whichever file happened to load last.
 *
 * BUILD.md section 3, rule 1: there is no conversion table anywhere in this
 * product, and a glossary is exactly the place one would otherwise creep into.
 * A term here defines what a unit measures and where it sits on the decimal
 * ladder. It never gives an equivalent in another system.
 */

import { toHash } from '../router.js';
import { el, link } from './dom.js';
import { sectionHead } from './chips.js';

/* Sort on the term itself, not on the symbol, and fold case so that "Base
 * unit" and "bar" land where a reader expects rather than in two blocks. */
function byTerm(a, b) {
  return a.term.localeCompare(b.term, undefined, { sensitivity: 'base' });
}

/** Every glossary entry in the course, deduplicated by term. */
export function collectTerms(content) {
  const found = new Map();

  const order = [...(content.foundation ?? []), ...content.unitOrder];
  for (const unitId of order) {
    const unit = content.units.get(unitId);
    if (!unit) continue;
    for (const entry of unit.glossary ?? []) {
      if (typeof entry?.term !== 'string' || entry.term.trim() === '') continue;
      const key = entry.term.trim().toLowerCase();
      const existing = found.get(key);
      if (existing) {
        if (!existing.units.includes(unit.id)) existing.units.push(unit.id);
        continue;
      }
      found.set(key, {
        term: entry.term.trim(),
        symbol: typeof entry.symbol === 'string' ? entry.symbol.trim() : '',
        definition: typeof entry.definition === 'string' ? entry.definition : '',
        units: [unit.id],
      });
    }
  }

  return [...found.values()].sort(byTerm);
}

function entryRow(entry, content) {
  const row = el('article', 'map-unit');
  row.dataset.testid = 'glossary-entry';
  row.dataset.term = entry.term;

  const head = el('div', 'map-unit__head');
  const title = el('h3', 'map-unit__title marked-title');
  /* BUILD.md section 10: every measured value renders in the monospace face,
   * and a unit symbol is the smallest measured thing on any screen. It leads
   * here rather than trailing the word, because on a page of a hundred terms
   * the symbol is what the eye is hunting for. */
  /* The slot is always drawn, empty or not. Half the terms in the course carry
   * no symbol, and letting those start where the symbol would have been leaves
   * a column of titles that shuffles left and right down the page. */
  const symbol = el('span', 'glossary-symbol');
  if (entry.symbol) symbol.append(el('span', 'value', entry.symbol));
  title.append(symbol);
  title.append(el('span', '', entry.term));
  head.append(title);
  row.append(head);

  row.append(el('p', 'prose', entry.definition));

  const sources = el('p', 'action-note');
  sources.append(el('span', '', 'Introduced in '));
  entry.units.forEach((unitId, index) => {
    const unit = content.units.get(unitId);
    if (index > 0) sources.append(el('span', '', ', '));
    sources.append(link(unit?.title ?? unitId, toHash('unit', { unitId }), { className: 'link' }));
  });
  sources.append(el('span', '', '.'));
  row.append(sources);

  return row;
}

/** Paint the glossary into `mount`. */
export function mountGlossary({ mount, content }) {
  const head = el('div', 'stack');
  head.dataset.viewHead = '';
  head.tabIndex = -1;
  head.append(el('h1', 'transfer-title', 'Glossary'));
  head.append(el(
    'p',
    'prose',
    'Every term and unit symbol the course introduces, with the unit that introduces it. A definition here says what a quantity measures and where it sits on the decimal ladder. None of them gives an equivalent in another system, and none of them ever will.',
  ));
  head.append(link('Syllabus', toHash('syllabus'), { className: 'link', testid: 'glossary-syllabus' }));

  const terms = collectTerms(content);
  const nodes = [head];

  if (terms.length === 0) {
    nodes.push(el('p', 'prose', 'No terms have been written yet. They arrive with the units.'));
    mount.replaceChildren(...nodes);
    return;
  }

  const count = el('p', 'action-note', `${terms.length} ${terms.length === 1 ? 'term' : 'terms'}.`);
  head.append(count);

  /* Grouped by first letter, which is the one division a glossary has that
   * costs nothing to compute and is exactly what a reader scanning for a term
   * is already doing. The groups are in the same sort as the terms, so the
   * page still reads as one alphabetical run rather than as sections.
   *
   * A term beginning with anything other than a letter, a figure or a symbol,
   * lands under a group of its own at the end rather than being dropped. */
  const list = el('section', 'map-tier');
  list.dataset.testid = 'glossary-list';

  let initial = null;
  for (const entry of terms) {
    const first = entry.term.slice(0, 1).toUpperCase();
    const letter = /[A-Z]/.test(first) ? first : '0 to 9 and symbols';
    if (letter !== initial) {
      initial = letter;
      const head = sectionHead(letter, null, { tag: 'h2', className: 'section-label' });
      head.dataset.testid = 'glossary-initial';
      list.append(head);
    }
    list.append(entryRow(entry, content));
  }
  nodes.push(list);

  mount.replaceChildren(...nodes);
}
