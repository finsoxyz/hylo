/* Bootstrap.
 *
 * Read the content, put the learner's display choices on the document, wire
 * the screens to the router, and start it. Section 11 names six; section 12c
 * adds the syllabus and the glossary, both painted from the content. Nothing
 * else belongs here: every screen paints itself and `js/router.js` decides
 * which one is running.
 */

import { createRouter, toHash } from './router.js';
import { loadContent } from './content.js';
import { store } from './store.js';
import { el, link } from './render/dom.js';
import { createShell, SITE_NAME } from './render/shell.js';
import { createLayout } from './render/layout.js';
import { createRails } from './render/rails.js';
import { mountGlossary } from './render/glossary.js';
import { mountRail } from './render/rail.js';
import { mountSession } from './render/session.js';
import { mountSettings, applyPreferences } from './render/settings.js';
import { mountSyllabus } from './render/syllabus.js';
import { mountToday } from './render/today.js';
import { mountTransfer } from './render/transfer.js';
import { mountUnit } from './render/unit.js';

const mount = document.querySelector('[data-route-mount]');
const nav = document.querySelector('[data-site-nav]');
const status = document.querySelector('[data-route-status]');
const shellGrid = document.querySelector('[data-hylo-shell]');
const railLeft = document.querySelector('[data-rail="left"] [data-rail-inner]');
const railRight = document.querySelector('[data-rail="right"] [data-rail-inner]');

/* Before anything paints, so a chosen mode does not flash the other one. */
applyPreferences(store.read());

/* A content failure is loud in the console with the offending file and key,
 * per BUILD.md section 4, and plain on screen. It is a broken install rather
 * than anything the learner did, so the copy says what happened and stops. */
function reportFailure(error) {
  console.error(`hylo: the course content could not be read. ${error.message}`);
  if (!mount) return;
  if (nav) nav.hidden = true;
  /* The rails are painted from the same content that just failed to read, so
   * the shell stands down with the nav rather than framing the message with
   * two empty columns. */
  if (shellGrid) shellGrid.dataset.rails = 'off';
  const panel = el('section', 'panel');
  panel.append(
    el('p', 'eyebrow', SITE_NAME),
    el('h1', 'panel__title', 'The course content did not load'),
    el('p', 'prose', 'The console names the file and the key. Nothing has been written and no progress is lost.'),
  );
  mount.replaceChildren(panel);
}

/* A hash nobody wrote a screen for. It says what was asked for rather than
 * bouncing to Today, because a silent redirect hides a broken link. */
function notFound({ params }) {
  const head = el('div', 'stack');
  head.dataset.viewHead = '';
  head.tabIndex = -1;
  head.dataset.testid = 'not-found';
  head.append(el('h1', 'transfer-title', 'That screen does not exist'));
  head.append(el(
    'p',
    'prose',
    params.path ? `Nothing in the course answers to "${params.path}".` : 'Nothing in the course answers to that address.',
  ));
  head.append(link('Back to today', toHash('today'), { className: 'link' }));
  mount.replaceChildren(head);
}

function start(content) {
  const layout = createLayout({ shell: shellGrid, store });
  const rails = createRails({ left: railLeft, right: railRight, content, store });
  const shell = createShell({ nav, mount, status, layout, rails });

  const screens = {
    today: { enter: ({ go }) => mountToday({ mount, content, store, go }) },
    session: { enter: ({ go }) => mountSession({ mount, content, store, go, status }) },
    rail: { enter: () => mountRail({ mount, content, store }) },
    unit: { enter: ({ params }) => mountUnit({ mount, content, store, params }) },
    syllabus: { enter: () => mountSyllabus({ mount, content }) },
    glossary: { enter: () => mountGlossary({ mount, content }) },
    transfer: { enter: () => mountTransfer({ mount, store }) },
    settings: { enter: ({ go }) => mountSettings({ mount, content, store, go }) },
    'not-found': { enter: notFound },
  };

  createRouter({
    screens,
    onBeforeEnter: (route) => shell.before(route),
    onAfterEnter: (route) => shell.after(route),
  }).start();
}

if (mount) {
  loadContent().then(start).catch(reportFailure);
}
