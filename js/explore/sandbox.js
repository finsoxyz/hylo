/* Sandbox.
 *
 * BUILD.md section 6, exploration 5: free estimation practice with feedback
 * but no scoring and no effect on the scheduler. Repetition without
 * consequence, which is the one thing a scheduler cannot offer, because
 * everything a scheduler sees it records.
 *
 * It reuses the drill machinery rather than imitating it, so a question here
 * looks and behaves exactly like a question in a session: the same two stage
 * control, the same two bracketing references, the same metric only feedback
 * line. What it does not do is write. There is no store in this module and no
 * import that could reach one.
 *
 * Two separate things keep imperial out of here, and both are structural.
 * `scoreEstimate` holds no imperial figure to state. And the diagnostic queue,
 * which is the only place in the product where an imperial equivalent may
 * surface at all, is never opened: nothing in this file calls `record` or
 * `close` on the block, so no diagnostic can be built, deferred or shown.
 */

import { button, el, measured } from '../render/dom.js';
import { createEstimateControl } from '../components/estimate-control.js';
import { createDrillBlock, formatValue, scoreEstimate } from '../estimator.js';

/** Pick a question at random, avoiding the one just answered. */
export function nextQuestion(drills = [], lastId = null) {
  if (drills.length === 0) return null;
  const pool = drills.length > 1 ? drills.filter((drill) => drill.id !== lastId) : drills;
  return pool[Math.floor(Math.random() * pool.length)];
}

/* ------------------------------------------------------------------------ */

export function build({ unit }) {
  const drills = unit.drills ?? [];

  const root = el('div', 'explore explore--sandbox');
  root.dataset.testid = 'explore-sandbox';

  if (drills.length === 0) {
    root.append(el('p', 'prose', 'This unit carries no questions yet, so there is nothing to practise here.'));
    return { element: root, destroy() {} };
  }

  /* The block is built for its feedback line and nothing else. `unitStatus` is
   * done, which is the state in which the reveal is switched off permanently,
   * so even a call to `record` that some later edit might add could not queue
   * a correction. */
  const block = createDrillBlock({ unitId: unit.id, unitStatus: 'done' });

  const question = el('h3', 'question');
  question.dataset.testid = 'sandbox-question';

  const references = el('aside', 'reference-pair');
  references.setAttribute('aria-label', 'Two references');

  const mount = el('div', 'estimate-mount');
  const feedback = el('div', 'explore__feedback');
  feedback.dataset.testid = 'sandbox-feedback';
  feedback.hidden = true;

  const actions = el('div', 'panel__actions');
  const lock = button('Lock in estimate', { testid: 'sandbox-submit', variant: 'button--secondary' });
  const another = button('Another question', { testid: 'sandbox-next', variant: 'button--secondary' });
  lock.disabled = true;
  actions.append(lock, another);

  const note = el('p', 'action-note', 'Pick a range and move the dial to answer.');
  const promise = el(
    'p',
    'action-note',
    'Nothing here is recorded. It does not move a review date, it does not count towards a unit being done, and it never shows a correction panel.',
  );

  let drill = null;
  let control = null;

  function ask() {
    drill = nextQuestion(drills, drill?.id ?? null);
    question.textContent = drill.question;

    references.replaceChildren();
    ['Smaller', 'Larger'].forEach((side, index) => {
      const reference = drill.references[index];
      const box = el('div', 'reference');
      box.append(
        el('p', 'reference__side', side),
        measured('reference__value', formatValue(reference.value, reference.unit)),
        el('p', 'reference__label', reference.label),
      );
      references.append(box);
    });

    control = createEstimateControl({ ranges: drill.ranges });
    mount.replaceChildren(control.element);
    control.element.addEventListener('estimate-ready', () => {
      lock.disabled = false;
      note.textContent = '';
    });

    feedback.hidden = true;
    feedback.replaceChildren();
    lock.disabled = true;
    note.textContent = 'Pick a range and move the dial to answer.';
  }

  lock.addEventListener('click', () => {
    const estimate = control.getEstimate();
    if (!estimate.moved) {
      note.textContent = 'Move the dial before locking an estimate.';
      return;
    }

    const guess = estimate.base / drill.answerFactor;
    const result = scoreEstimate({
      guess,
      actual: drill.answer.value,
      unit: drill.answer.unit,
      rangeId: estimate.range,
    });
    if (!result.valid) {
      note.textContent = `That answer cannot be scored: ${result.reason}`;
      return;
    }

    control.lock();
    lock.disabled = true;

    const shown = block.immediateFeedback(result);
    feedback.dataset.tier = shown.tier;
    feedback.replaceChildren(el('p', 'feedback__line', shown.line));
    feedback.hidden = false;
  });

  another.addEventListener('click', () => {
    ask();
    control.element.querySelector('[data-testid="range-chip"]')?.focus();
  });

  ask();
  root.append(question, references, mount, actions, note, feedback, promise);

  return { element: root, destroy() {} };
}
