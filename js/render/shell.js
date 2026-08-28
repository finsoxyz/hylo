/* The shell around the screens.
 *
 * BUILD.md section 11 gives the session screen minimal chrome and no
 * navigation, and gives every other screen a way to reach the rest of the
 * course. This module owns that chrome: the nav, where focus goes on a route
 * change, what a screen reader hears, and the one transition between screens.
 *
 * From the desktop layout in docs/DESIGN.md section 7 it also carries the two
 * rail toggles in the top bar, and it is what tells the rails to repaint on a
 * route change. It builds neither: `layout` and `rails` are handed in, so the
 * three column grid can be absent altogether and this still runs.
 *
 * It paints no screen content. `js/router.js` decides which screen runs and
 * the screen modules paint it; this sits either side of that and does the
 * three things a screen would otherwise each have to remember.
 */

import { toHash } from '../router.js';
import { el } from './dom.js';

/* The nav, in reading rather than importance order. The session is absent on
 * purpose: it is entered from Today and left through its own close.
 *
 * `short` is the label used on the narrowest phones, where the full set does
 * not fit on one line and a wrapped nav splits the current-page underline
 * across two rows. Only the entry that needs one carries one. */
const NAV = [
  { name: 'today', label: 'Today' },
  { name: 'rail', label: 'Course map', short: 'Map' },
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

export const SITE_NAME = 'Hylo';

/* The wordmark, drawn rather than set.
 *
 * The same four paths as icons/hylo-wordmark.svg, inlined because an SVG
 * behind an img tag cannot see data-theme on this document. The app has three
 * theme states and only two of them are prefers-color-scheme, so a linked file
 * would theme wrongly the moment a learner overrides their device. Filled with
 * currentColor instead, which css/components.css points at --brand-mark.
 *
 * Geometry lives in docs/DESIGN.md and in the asset's own comment. Change one,
 * change the other.
 */
const WORDMARK = [
  'M0 0H96V296H408V0H504V700H408V384H96V700H0Z',
  'M550 190L648 190L771 498L894 190L992 190L716 880L618 880L722 620Z',
  'M1026 0H1122V700H1026Z',
  'M1170 445A260 265 0 1 0 1690 445A260 265 0 1 0 1170 445ZM1266 445A164 181 0 1 1 1594 445A164 181 0 1 1 1266 445Z',
];

const SVG_NS = 'http://www.w3.org/2000/svg';

function wordmark(doc) {
  const node = doc.createElementNS(SVG_NS, 'svg');
  node.setAttribute('class', 'site-nav__wordmark');
  node.setAttribute('viewBox', '0 0 1690 880');
  /* The anchor around it is already labelled, so the drawing itself is
   * decoration as far as a screen reader is concerned. */
  node.setAttribute('aria-hidden', 'true');
  node.setAttribute('focusable', 'false');
  for (const d of WORDMARK) {
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill-rule', 'evenodd');
    node.append(path);
  }
  return node;
}

/**
 * Build the chrome and hand back the two hooks the router calls.
 *
 * `nav`, `mount` and `status` are the three elements in `index.html`.
 */
export function createShell({ nav, mount, status, layout, rails, doc = document } = {}) {
  /* Focus does not move on the first paint. The learner may already be
   * somewhere on the page by the time the modules finish loading, and taking
   * focus off them is worse than leaving it where it is. */
  let painted = false;

  const links = new Map();
  if (nav) {
    /* The brand sits in the chrome rather than at the top of each screen. It
     * was repeated as an eyebrow on seven screens before this, which is one
     * wordmark written seven times and a top bar with nothing holding its left
     * edge. Here it does both jobs at once. */
    const brand = el('a', 'site-nav__brand');
    brand.href = toHash('today');
    /* The logotype is a graphic, so the anchor has to carry the name itself.
     * Without this the only way out of the header is an unlabelled link. */
    brand.setAttribute('aria-label', SITE_NAME);
    brand.append(wordmark(doc));

    const list = el('ul', 'site-nav__list');
    for (const item of NAV) {
      const link = el('a', 'site-nav__link');
      link.href = toHash(item.name);
      link.dataset.testid = `nav-${item.name}`;
      /* Two spans, one shown at a time by width. The hidden one is display
       * none rather than merely invisible, which keeps it out of the
       * accessible name as well as off the screen. */
      if (item.short) {
        link.append(
          el('span', 'site-nav__label site-nav__label--long', item.label),
          el('span', 'site-nav__label site-nav__label--short', item.short),
        );
      } else {
        link.append(el('span', 'site-nav__label', item.label));
      }
      const cell = el('li');
      cell.append(link);
      list.append(cell);
      links.set(item.name, link);
    }

    const inner = el('div', 'site-nav__inner');
    inner.append(brand, list);
    /* The rail toggles sit at the end of the bar, over the deck on the right
     * rather than over the wordmark. They are out of the bar entirely below
     * the width their rails appear at, which css/components.css decides. */
    if (layout) inner.append(layout.controls());
    nav.replaceChildren(inner);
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
      /* No navigation means no rails either, so the grid stands down and the
       * session gets the single column it has always had. */
      layout?.setActive(route.name !== 'session');
      if (route.name !== 'session') rails?.paint(route);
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
