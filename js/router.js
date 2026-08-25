/* The router.
 *
 * BUILD.md section 11 names six screens. This module decides which one is on
 * screen and nothing else: it holds no markup, reads no content, and touches
 * the state only through the screens it hands control to.
 *
 * Routes live in the hash, `#/today`, `#/unit/length`. That is a constraint
 * rather than a preference. BUILD.md section 4 requires the site to run from a
 * GitHub Pages project subpath and from a file opened off disk, with no server
 * rewrite rules available in either case. A path route such as
 * `/gradation/rail` answers a refresh with a 404 on Pages and cannot exist at
 * all on a local file, while a hash route works in both and gives back and
 * forward for free, because the browser records every hash change in its own
 * history and tells us about it through one event.
 *
 * Two properties are structural here rather than remembered.
 *
 *   1. The outgoing screen is always torn down before the incoming one is
 *      built. A screen holding work in progress gets its chance to write
 *      before anything else runs, so leaving a route cannot lose an answer.
 *   2. A link is never a hand written string. `toHash` builds every one of
 *      them from the same table the parser reads, so a route cannot be spelled
 *      one way in a link and another way in the parser.
 */

/** Where a bare or unreadable hash lands. */
export const HOME = 'today';

/* The whole route table. A segment starting with a colon is a parameter and
 * its name is the key it lands under. Order matters only in that the first
 * match wins, and no two patterns here overlap. */
const ROUTES = [
  { name: 'today', segments: ['today'] },
  { name: 'session', segments: ['session'] },
  { name: 'rail', segments: ['rail'] },
  { name: 'unit', segments: ['unit', ':unitId'] },
  { name: 'syllabus', segments: ['syllabus'] },
  { name: 'glossary', segments: ['glossary'] },
  { name: 'transfer', segments: ['transfer'] },
  { name: 'settings', segments: ['settings'] },
];

const BY_NAME = new Map(ROUTES.map((route) => [route.name, route]));

/** Every route name a screen may be registered under, plus the fallback. */
export const ROUTE_NAMES = [...ROUTES.map((route) => route.name), 'not-found'];

function splitHash(hash) {
  const text = String(hash ?? '');
  const withoutHash = text.startsWith('#') ? text.slice(1) : text;
  /* A query string on a hash route is not used anywhere in this product, and
   * carrying one through would give two hashes that mean the same screen. */
  const withoutQuery = withoutHash.split('?')[0];
  return withoutQuery
    .split('/')
    .filter((segment) => segment !== '')
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        /* A stray percent sign in a hand typed URL. Keep it as written and let
         * it fail to match, rather than throwing out of a parse. */
        return segment;
      }
    });
}

/**
 * Read a hash into a route.
 *
 * An empty hash is the home screen, which is what a first visit and a bare
 * `index.html` both produce. Anything unreadable is `not-found` carrying the
 * path it could not read, so the screen can say what was asked for.
 */
export function parseRoute(hash) {
  const segments = splitHash(hash);
  if (segments.length === 0) return { name: HOME, params: {} };

  for (const route of ROUTES) {
    if (route.segments.length !== segments.length) continue;
    const params = {};
    let matched = true;
    for (let i = 0; i < route.segments.length; i += 1) {
      const pattern = route.segments[i];
      if (pattern.startsWith(':')) {
        params[pattern.slice(1)] = segments[i];
        continue;
      }
      if (pattern !== segments[i]) {
        matched = false;
        break;
      }
    }
    if (matched) return { name: route.name, params };
  }

  return { name: 'not-found', params: { path: segments.join('/') } };
}

/**
 * Build the hash for a route. Every link in the product goes through here.
 * Throws on an unknown route name or a missing parameter, which turns a typo
 * into a loud failure at the point of the mistake rather than a dead link.
 */
export function toHash(name, params = {}) {
  const route = BY_NAME.get(name);
  if (!route) throw new Error(`there is no route named "${name}"`);

  const parts = route.segments.map((segment) => {
    if (!segment.startsWith(':')) return segment;
    const key = segment.slice(1);
    const value = params[key];
    if (value === undefined || value === null || value === '') {
      throw new Error(`the route "${name}" needs a ${key}`);
    }
    return encodeURIComponent(String(value));
  });

  return `#/${parts.join('/')}`;
}

/** Whether two routes name the same screen with the same parameters. */
export function sameRoute(a, b) {
  if (!a || !b || a.name !== b.name) return false;
  const keys = new Set([...Object.keys(a.params ?? {}), ...Object.keys(b.params ?? {})]);
  for (const key of keys) {
    if (a.params?.[key] !== b.params?.[key]) return false;
  }
  return true;
}

/* ------------------------------------------------------------------------ */
/* The router                                                                */
/* ------------------------------------------------------------------------ */

/**
 * Build a router over a set of screens.
 *
 * `screens` maps a route name to `{ title, enter(context) }`, where `enter`
 * may return a teardown function. `context` carries the route, its parameters,
 * and `go`, so a screen never has to reach for `location` itself.
 *
 * `target` is the window. It is a parameter so the whole lifecycle can be
 * driven in Node against a small fake, which is what tests/router.spec.js does.
 */
export function createRouter({ screens = {}, target = globalThis, onBeforeEnter, onAfterEnter } = {}) {
  let route = null;
  let teardown = null;
  let started = false;

  function go(name, params) {
    target.location.hash = toHash(name, params);
  }

  /* Change the screen without leaving a step behind the back button. Used for
   * normalising a bare hash on the first paint, so that pressing back from the
   * home screen leaves the site rather than cycling on itself. */
  function replace(name, params) {
    const hash = toHash(name, params);
    if (typeof target.location.replace === 'function') {
      const url = new URL(target.location.href);
      url.hash = hash;
      target.location.replace(url.toString());
      return;
    }
    target.location.hash = hash;
  }

  function leave() {
    if (!teardown) return;
    const run = teardown;
    teardown = null;
    try {
      run();
    } catch (error) {
      /* A screen that throws on the way out must not strand the learner on it.
       * Say so in the console and carry on to the next one. */
      console.error(`gradation: the ${route?.name} screen threw while leaving. ${error.message}`);
    }
  }

  function paint(next) {
    /* Rule 1 at the top of this file: out before in, always. */
    leave();
    route = next;

    const screen = screens[next.name] ?? screens['not-found'];
    onBeforeEnter?.({ ...next, screen });

    if (!screen) {
      console.error(`gradation: no screen is registered for the route "${next.name}"`);
      teardown = null;
    } else {
      teardown = screen.enter({ name: next.name, params: next.params, go, replace }) ?? null;
    }

    onAfterEnter?.({ ...next, screen });
  }

  function onHashChange() {
    const next = parseRoute(target.location.hash);
    if (sameRoute(next, route)) return;
    paint(next);
  }

  return {
    /** Paint the current hash and start listening. */
    start() {
      if (started) return;
      started = true;
      target.addEventListener('hashchange', onHashChange);

      const first = parseRoute(target.location.hash);
      /* A bare `index.html` and `#/today` are the same screen, and leaving the
       * first one in the address bar means a shared link loses the route. Only
       * a route that can be written is canonicalised; `not-found` is left
       * exactly as the learner typed it. */
      if (first.name !== 'not-found' && toHash(first.name, first.params) !== target.location.hash) {
        replace(first.name, first.params);
      }
      paint(first);
    },

    /** The route on screen. */
    current() {
      return route === null ? null : { name: route.name, params: { ...route.params } };
    },

    go,
    replace,

    /** Tear down the screen on screen and stop listening. */
    stop() {
      if (!started) return;
      started = false;
      target.removeEventListener('hashchange', onHashChange);
      leave();
      route = null;
    },
  };
}
