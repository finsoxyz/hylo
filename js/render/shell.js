/* The shell around the screens.
 *
 * BUILD.md section 11 gives the session screen minimal chrome and no
 * navigation, and gives every other screen a way to reach the rest of the
 * course. This module owns that chrome: the nav, where focus goes on a route
 * change, what a screen reader hears, and the one transition between screens.
 *
 * It paints no screen content. `js/router.js` decides which screen runs and
 * the screen modules paint it; this sits either side of that and does the
 * three things a screen would otherwise each have to remember.
 */

import { toHash } from '../router.js';
import { el } from './dom.js';

/* The nav, in reading rather than importance order. The session is absent on
 * purpose: it is entered from Today and left through its own close. */
const NAV = [
  { name: 'today', label: 'Today' },
  { name: 'rail', label: 'Course map' },
  { name: 'transfer', label: 'Transfer' },
  { name: 'settings', label: 'Settings' },
];

/* Which nav link reads as current for a route that is not itself in the nav.
 * A unit page is reached from the map and belongs to it. */
const NAV_PARENT = { unit: 'rail', syllabus: 'rail', glossary: 'rail' };

/* Fallback titles, used for the announcement when a screen paints no heading.
 * A screen that has one is announced by its own words instead. */
const TITLES = {
  today: 'Today',
  session: 'Session',
  rail: 'Course map',
  unit: 'Unit',
  syllabus: 'Syllabus',
  glossary: 'Glossary',
  transfer: 'Transfer',
  settings: 'Settings',
  'not-found': 'That screen does not exist',
};

const SITE_NAME = 'Gradation';

/**
 * Build the chrome and hand back the two hooks the router calls.
 *
 * `nav`, `mount` and `status` are the three elements in `index.html`.
 */
export function createShell({ nav, mount, status, doc = document } = {}) {
  /* Focus does not move on the first paint. The learner may already be
   * somewhere on the page by the time the modules finish loading, and taking
   * focus off them is worse than leaving it where it is. */
  let painted = false;

  const links = new Map();
  if (nav) {
    const list = el('ul', 'site-nav__list');
    for (const item of NAV) {
      const link = el('a', 'site-nav__link', item.label);
      link.href = toHash(item.name);
      link.dataset.testid = `nav-${item.name}`;
      const cell = el('li');
      cell.append(link);
      list.append(cell);
      links.set(item.name, link);
    }
    nav.replaceChildren(list);
  }

  function markCurrent(name) {
    const current = NAV_PARENT[name] ?? name;
    for (const [routeName, link] of links) {
      if (routeName === current) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  return {
    /** Called with the incoming route, before the screen paints. */
    before(route) {
      markCurrent(route.name);
      /* BUILD.md section 11: the session carries no navigation. The attribute
       * takes it out of the tab stop as well as off the screen. */
      if (nav) nav.hidden = route.name === 'session';
    },

    /** Called once the screen has painted. */
    after(route) {
      if (!mount) return;

      /* One transition, restarted by hand because the same element is reused
       * for every screen and an animation does not replay on its own. Under
       * reduced motion the duration is zeroed in css/base.css, which makes
       * this an instant state change rather than a quicker one. */
      mount.classList.remove('is-entering');
      void mount.offsetWidth;
      mount.classList.add('is-entering');

      const heading = mount.querySelector('h1');
      const title = heading?.textContent?.trim() || TITLES[route.name] || SITE_NAME;
      doc.title = route.name === 'today' ? SITE_NAME : `${title}, ${SITE_NAME}`;

      /* A route change moves no scroll position on its own, so a learner who
       * was part way down the map arrives part way down the next screen. */
      mount.scrollTop = 0;
      doc.defaultView?.scrollTo?.(0, 0);

      if (status) status.textContent = title;

      if (!painted) {
        painted = true;
        return;
      }
      const head = mount.querySelector('[data-view-head]');
      head?.focus();
    },
  };
}
