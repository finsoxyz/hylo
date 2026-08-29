/* Small shared pieces of a row.
 *
 * A term chip and a marked count both turn a phrase into something scanned.
 * They started in the desktop rails; the syllabus, the glossary and the unit
 * page all wanted the same two, so they live here rather than being written
 * out three more times.
 */

import { el } from './dom.js';
import { glyph } from './glyphs.js';

/**
 * A term and its symbol.
 * The symbol leads in the monospace face, because a symbol is the thing a
 * learner is trying to recognise; the word follows in the display face.
 * `definition` rides along on the title attribute for a pointer, where there
 * is one to spare.
 */
export function termChip(entry) {
  const chip = el('span', 'term-chip');
  chip.dataset.testid = 'term-chip';
  if (entry.definition) chip.title = entry.definition;
  if (entry.symbol) chip.append(el('span', 'term-chip__symbol', entry.symbol));
  chip.append(el('span', '', entry.term ?? ''));
  return chip;
}

/**
 * A figure with a mark and a word.
 * A row of these replaces a sentence made of counts, which is a sentence
 * nobody reads as prose and everybody reads as a list.
 */
export function count(mark, value, label) {
  const node = el('span', 'count');
  node.dataset.testid = 'count';
  node.append(glyph(mark));
  node.append(el('span', 'count__value', String(value)));
  node.append(el('span', '', label));
  return node;
}

/** A label with a mark in front of it and a rule running out behind it. */
export function sectionHead(label, mark, { tag = 'p', className = 'section-label' } = {}) {
  const head = el('div', 'section-head');
  if (mark) head.append(glyph(mark));
  head.append(el(tag, className, label));
  return head;
}
