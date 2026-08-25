/* Bootstrap.
 *
 * At build step 2 there is one screen and one control, so this file does the
 * smallest possible job: mount the estimate control into the task surface and
 * wire the action row to it. Routing, the session flow and persistence arrive
 * at later steps and belong in their own modules, not here.
 */

import { createEstimateControl } from './components/estimate-control.js';

const mount = document.querySelector('[data-estimate-mount]');
const submit = document.querySelector('[data-testid="submit-estimate"]');
const note = document.querySelector('[data-action-note]');

if (mount) {
  const control = createEstimateControl();
  mount.replaceChildren(control.element);

  /* Lock in estimate stays disabled until the dial has been moved at least
   * once, so an untouched control cannot be submitted as an answer.
   * docs/DESIGN.md section 4. */
  control.element.addEventListener('estimate-ready', () => {
    if (submit) submit.disabled = false;
    if (note) note.textContent = '';
  });

  if (submit) {
    submit.addEventListener('click', () => {
      const estimate = control.getEstimate();
      if (!estimate.moved) return;

      control.lock();
      submit.disabled = true;
      if (note) note.textContent = `Locked at ${estimate.reading}. Scoring and feedback arrive with the next build step.`;
    });
  }
}
