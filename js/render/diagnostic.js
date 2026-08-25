/* The correction panel.
 *
 * BUILD.md section 7, step 5, and CLAUDE.md rule 3. One card per missed
 * anchor, shown at the close of the drill block and never on submit. The card
 * names the reasoning error and says what to do instead. It states no figure
 * from any other system of measurement, and it has none to state: the
 * diagnostic objects the estimator builds carry a metric answer, a metric
 * reference, and prose.
 *
 * `tools/lint-rules.mjs` names this path as the one place in the shipped tree
 * where a unit from another system is permitted to appear. That permission is
 * not used and should stay unused. It exists because an earlier draft of the
 * spec had this panel naming the value the learner had evidently been thinking
 * in, which hands over the exact value pair the whole rule exists to prevent.
 */

import { formatValue } from '../estimator.js';
import { el, measured } from './dom.js';

/* What each diagnostic kind is pointing the learner at, in plain words. The
 * strategy name comes from the estimator; this is the sentence that goes with
 * it on screen. */
const STRATEGY_NOTE = {
  chunking: 'Copy a reference you trust along the thing you are judging, and count the copies.',
  bracketing: 'Name one reference below and one above before you dial anything.',
};

function card(diagnostic) {
  const item = el('article', 'correction');

  const head = el('div', 'correction__head');
  head.append(el('p', 'section-label', 'Correction'), el('h3', 'correction__title', diagnostic.title));

  const body = el('p', 'correction__body', diagnostic.body);

  const foot = el('div', 'correction__foot');
  foot.append(
    el('p', 'correction__strategy', STRATEGY_NOTE[diagnostic.strategy] ?? ''),
    measured('correction__value', formatValue(diagnostic.actual, diagnostic.unit)),
  );

  item.append(head, body, foot);
  if (diagnostic.question) {
    item.prepend(el('p', 'correction__question', diagnostic.question));
  }
  return item;
}

/**
 * Build the panel, or return null when nothing was missed.
 *
 * A panel with no cards is not rendered at all, so the learner never meets an
 * empty box telling them there is nothing to correct.
 */
export function renderDiagnostics(diagnostics = []) {
  if (diagnostics.length === 0) return null;

  const panel = el('section', 'panel panel--correction');
  panel.dataset.testid = 'diagnostic-panel';
  panel.setAttribute('aria-labelledby', 'corrections-heading');

  const heading = el('h2', 'panel__title', diagnostics.length === 1 ? 'One to look at' : `${diagnostics.length} to look at`);
  heading.id = 'corrections-heading';

  const intro = el(
    'p',
    'panel__intro',
    'Held back until the end of the block on purpose. Reading a correction after the fact is what makes it stick.',
  );

  panel.append(heading, intro, ...diagnostics.map(card));
  return panel;
}
