/* Bootstrap.
 *
 * Read the content, build the session screen over the shared store, and put it
 * on the page. Routing across the other screens arrives at build step 7 and
 * belongs here when it does; nothing else does.
 */

import { loadContent } from './content.js';
import { mountSession } from './render/session.js';
import { store } from './store.js';
import { el } from './render/dom.js';

const root = document.querySelector('[data-session-root]');

/* A content failure is loud in the console with the offending file and key,
 * per BUILD.md section 4, and plain on screen. It is a broken install rather
 * than anything the learner did, so the copy says what happened and stops. */
function reportFailure(error) {
  console.error(`gradation: the course content could not be read. ${error.message}`);
  if (!root) return;
  const panel = el('section', 'panel');
  panel.append(
    el('p', 'eyebrow', 'Gradation'),
    el('h1', 'panel__title', 'The course content did not load'),
    el('p', 'prose', 'The console names the file and the key. Nothing has been written and no progress is lost.'),
  );
  root.replaceChildren(panel);
}

if (root) {
  loadContent()
    .then((content) => mountSession({ root, content, store }))
    .catch(reportFailure);
}
