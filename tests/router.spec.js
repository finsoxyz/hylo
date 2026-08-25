// Unit tests for the router.
//
// js/router.js touches nothing but `location` and one event, so like the
// estimator and scheduler tests these run in Node inside the Playwright runner
// rather than in a page. Same reasoning: one `npm run check` step, no second
// runner, no change to package.json.
//
// The fake window below fires `hashchange` on a later task rather than during
// the assignment that caused it, because that is what a browser does and the
// difference is load bearing: the router normalises the first hash by calling
// `location.replace`, and if the resulting event arrived synchronously the
// first screen would be built twice.
//
// Dev only. Never referenced by the site.

import { expect, test } from '@playwright/test';
import { createRouter, parseRoute, sameRoute, toHash } from '../js/router.js';

/* ------------------------------------------------------------------------ */
/* A window that behaves enough like the real one                            */
/* ------------------------------------------------------------------------ */

const ORIGIN = 'http://localhost:4173/gradation/';

function fakeWindow(hash = '') {
  const listeners = new Map();
  const entries = [`${ORIGIN}${hash}`];
  let pending = [];

  const fire = () => {
    for (const listener of listeners.get('hashchange') ?? []) pending.push(listener);
  };

  const location = {
    get href() {
      return entries.at(-1);
    },
    get hash() {
      const at = entries.at(-1).indexOf('#');
      return at === -1 ? '' : entries.at(-1).slice(at);
    },
    set hash(value) {
      const next = `${ORIGIN}${String(value).startsWith('#') ? value : `#${value}`}`;
      if (next === entries.at(-1)) return;
      entries.push(next);
      fire();
    },
    replace(url) {
      const next = String(url);
      if (next === entries.at(-1)) return;
      entries[entries.length - 1] = next;
      fire();
    },
  };

  return {
    location,
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(listener);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },

    /* Test helpers, not part of the window API. */
    entries,
    /** Run whatever the browser would have queued. */
    settle() {
      const queued = pending;
      pending = [];
      for (const listener of queued) listener();
    },
    /** The back button: drop the newest entry and tell the page. */
    back() {
      if (entries.length < 2) return;
      entries.pop();
      fire();
    },
  };
}

/** A screen that records what happened to it. */
function recorder(log, name) {
  return {
    enter(context) {
      log.push(`enter:${name}${context.params.unitId ? `:${context.params.unitId}` : ''}`);
      return () => log.push(`leave:${name}`);
    },
  };
}

function screenSet(log) {
  const names = ['today', 'session', 'rail', 'unit', 'transfer', 'settings', 'not-found'];
  return Object.fromEntries(names.map((name) => [name, recorder(log, name)]));
}

/* ------------------------------------------------------------------------ */
/* Reading a hash                                                            */
/* ------------------------------------------------------------------------ */

test.describe('parseRoute', () => {
  test('an empty hash is the home screen', () => {
    // A first visit, and a link to index.html with nothing after it.
    for (const hash of ['', '#', '#/', '#//']) {
      expect(parseRoute(hash), `"${hash}" should be the home screen`).toEqual({ name: 'today', params: {} });
    }
  });

  test('each named screen has a hash', () => {
    expect(parseRoute('#/today').name).toBe('today');
    expect(parseRoute('#/session').name).toBe('session');
    expect(parseRoute('#/rail').name).toBe('rail');
    expect(parseRoute('#/transfer').name).toBe('transfer');
    expect(parseRoute('#/settings').name).toBe('settings');
  });

  test('a unit route carries its unit id', () => {
    expect(parseRoute('#/unit/length')).toEqual({ name: 'unit', params: { unitId: 'length' } });
    expect(parseRoute('#/unit/human-scale').params.unitId).toBe('human-scale');
    expect(parseRoute('#/unit/mass%2Dbalance').params.unitId).toBe('mass-balance');
  });

  test('a hash written without the slash still reads', () => {
    // Some browsers and some hand typed links drop it.
    expect(parseRoute('#rail').name).toBe('rail');
  });

  test('a query string on a hash route is ignored', () => {
    expect(parseRoute('#/rail?from=today').name).toBe('rail');
  });

  test('anything else is not found, and says what was asked for', () => {
    expect(parseRoute('#/nowhere')).toEqual({ name: 'not-found', params: { path: 'nowhere' } });
    // The right name with the wrong number of segments is still wrong.
    expect(parseRoute('#/unit').name).toBe('not-found');
    expect(parseRoute('#/unit/length/anchors').name).toBe('not-found');
    expect(parseRoute('#/today/extra').name).toBe('not-found');
  });

  test('a broken escape does not throw out of the parse', () => {
    expect(parseRoute('#/unit/%').name).toBe('unit');
  });
});

/* ------------------------------------------------------------------------ */
/* Writing a hash                                                            */
/* ------------------------------------------------------------------------ */

test.describe('toHash', () => {
  test('every route round trips through the parser', () => {
    const cases = [
      ['today', {}],
      ['session', {}],
      ['rail', {}],
      ['transfer', {}],
      ['settings', {}],
      ['unit', { unitId: 'pressure-atmos' }],
    ];
    for (const [name, params] of cases) {
      const hash = toHash(name, params);
      expect(parseRoute(hash), `${hash} did not read back as ${name}`).toEqual({ name, params });
    }
  });

  test('a hash is relative and carries no leading slash of its own', () => {
    // CLAUDE.md rule 5. A leading slash breaks the Pages subpath deploy, and a
    // hash that started with one would be a path, not a hash.
    for (const name of ['today', 'rail', 'transfer', 'settings', 'session']) {
      expect(toHash(name).startsWith('#/')).toBe(true);
    }
  });

  test('a typo is loud rather than a dead link', () => {
    expect(() => toHash('nowhere')).toThrow(/no route named/);
    expect(() => toHash('unit')).toThrow(/needs a unitId/);
    expect(() => toHash('unit', { unitId: '' })).toThrow(/needs a unitId/);
  });

  test('a unit id is escaped', () => {
    expect(toHash('unit', { unitId: 'a b' })).toBe('#/unit/a%20b');
    expect(parseRoute(toHash('unit', { unitId: 'a b' })).params.unitId).toBe('a b');
  });
});

test('sameRoute compares the parameters as well as the name', () => {
  expect(sameRoute(parseRoute('#/rail'), parseRoute('#/rail'))).toBe(true);
  expect(sameRoute(parseRoute('#/unit/length'), parseRoute('#/unit/length'))).toBe(true);
  expect(sameRoute(parseRoute('#/unit/length'), parseRoute('#/unit/mass'))).toBe(false);
  expect(sameRoute(parseRoute('#/rail'), parseRoute('#/today'))).toBe(false);
  expect(sameRoute(null, parseRoute('#/today'))).toBe(false);
});

/* ------------------------------------------------------------------------ */
/* The lifecycle                                                             */
/* ------------------------------------------------------------------------ */

test.describe('the router', () => {
  test('a bare address becomes the home screen without a second history entry', () => {
    const target = fakeWindow('');
    const log = [];
    createRouter({ screens: screenSet(log), target }).start();
    target.settle();

    expect(target.location.hash, 'the address was left without a route on it').toBe('#/today');
    expect(target.entries.length, 'normalising the first hash left a step behind the back button').toBe(1);
    // The queued hashchange from the replace must not build the screen twice.
    expect(log).toEqual(['enter:today']);
  });

  test('the outgoing screen is torn down before the incoming one is built', () => {
    const target = fakeWindow('#/today');
    const log = [];
    const router = createRouter({ screens: screenSet(log), target });
    router.start();
    target.settle();

    router.go('rail');
    target.settle();

    expect(log).toEqual(['enter:today', 'leave:today', 'enter:rail']);
  });

  test('back and forward move between screens', () => {
    const target = fakeWindow('#/today');
    const log = [];
    const router = createRouter({ screens: screenSet(log), target });
    router.start();
    target.settle();

    router.go('rail');
    target.settle();
    router.go('unit', { unitId: 'length' });
    target.settle();

    expect(router.current()).toEqual({ name: 'unit', params: { unitId: 'length' } });

    target.back();
    target.settle();
    expect(router.current().name).toBe('rail');

    target.back();
    target.settle();
    expect(router.current().name).toBe('today');

    expect(log).toEqual([
      'enter:today',
      'leave:today',
      'enter:rail',
      'leave:rail',
      'enter:unit:length',
      'leave:unit',
      'enter:rail',
      'leave:rail',
      'enter:today',
    ]);
  });

  test('going to the screen already on does nothing', () => {
    const target = fakeWindow('#/rail');
    const log = [];
    const router = createRouter({ screens: screenSet(log), target });
    router.start();
    target.settle();

    router.go('rail');
    target.settle();

    expect(log, 'the same route repainted itself').toEqual(['enter:rail']);
  });

  test('an unreadable address gets the not found screen and is left as typed', () => {
    const target = fakeWindow('#/nowhere');
    const log = [];
    const router = createRouter({ screens: screenSet(log), target });
    router.start();
    target.settle();

    expect(log).toEqual(['enter:not-found']);
    expect(target.location.hash, 'a broken link was quietly rewritten').toBe('#/nowhere');
  });

  test('a screen that throws on the way out does not strand the learner', () => {
    const target = fakeWindow('#/today');
    const log = [];
    const screens = screenSet(log);
    screens.today = {
      enter() {
        log.push('enter:today');
        return () => {
          throw new Error('deliberate');
        };
      },
    };

    const router = createRouter({ screens, target });
    router.start();
    target.settle();
    router.go('rail');
    target.settle();

    expect(router.current().name).toBe('rail');
    expect(log).toEqual(['enter:today', 'enter:rail']);
  });

  test('stopping tears down the screen and stops listening', () => {
    const target = fakeWindow('#/today');
    const log = [];
    const router = createRouter({ screens: screenSet(log), target });
    router.start();
    target.settle();

    router.stop();
    expect(log).toEqual(['enter:today', 'leave:today']);

    target.location.hash = '#/rail';
    target.settle();
    expect(log, 'a stopped router still answered a hash change').toEqual(['enter:today', 'leave:today']);
  });

  test('the hooks run either side of the screen, in the right places', () => {
    const target = fakeWindow('#/today');
    const log = [];
    const screens = screenSet(log);
    const router = createRouter({
      screens,
      target,
      onBeforeEnter: (route) => log.push(`before:${route.name}`),
      onAfterEnter: (route) => log.push(`after:${route.name}`),
    });
    router.start();
    target.settle();
    router.go('settings');
    target.settle();

    expect(log).toEqual([
      'before:today',
      'enter:today',
      'after:today',
      'leave:today',
      'before:settings',
      'enter:settings',
      'after:settings',
    ]);
  });
});
