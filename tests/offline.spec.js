// Offline tests.
//
// BUILD.md section 1 calls the course offline capable and section 4 puts a
// cache-first service worker at the repository root, registered relatively so
// its scope matches the GitHub Pages subpath. These tests walk that from the
// outside: the worker takes control, the precache holds the shipped files, the
// course loads with the network switched off, and the hash routes still work
// once it has, which is the part a careless navigation fallback breaks.
//
// The suite runs against tools/serve.mjs at /gradation/, so scope is exercised
// under the subpath rather than at a domain root.
//
// Playwright gives each test its own browser context, so a registration made
// in one test does not leak into the next.
//
// Dev only. Never referenced by the site.

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const SW = fileURLToPath(new URL('../sw.js', import.meta.url));
const REGISTER = fileURLToPath(new URL('../js/register-sw.js', import.meta.url));

// Kept in step with the two names in sw.js. If those change, this changes.
const CACHE_PREFIX = 'gradation-assets-';
const CACHE = 'gradation-assets-v1';

const SEL = {
  main: 'main',
  heading: 'h1',
  navRail: '[data-testid="nav-rail"]',
  mapUnitLink: '[data-testid="map-unit-link"]',
};

function readiness() {
  if (!existsSync(SW)) return { ready: false, reason: 'sw.js does not exist yet' };
  if (!existsSync(REGISTER)) return { ready: false, reason: 'js/register-sw.js does not exist yet' };
  return { ready: true, reason: '' };
}

const site = readiness();

function watchErrors(page) {
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

/**
 * Load the entry point and wait until the worker is not just registered but
 * actually in control of the page. A first visit registers the worker after
 * the page has already loaded from the network, so it takes one reload before
 * `controller` is set, and until it is, an offline reload has nothing serving
 * it.
 */
async function loadControlled(page) {
  await page.goto('./', { waitUntil: 'networkidle' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  if (!(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))) {
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  }
}

/** Cache names carrying the course prefix, whatever else the browser holds. */
function courseCaches(page) {
  return page.evaluate(
    async (prefix) => (await caches.keys()).filter((name) => name.startsWith(prefix)),
    CACHE_PREFIX,
  );
}

test.describe('offline support', () => {
  test.skip(!site.ready, `offline support is not built yet: ${site.reason}`);

  test('the worker registers under the subpath the site is served from', async ({ page, baseURL }) => {
    const errors = watchErrors(page);
    await page.goto('./', { waitUntil: 'networkidle' });

    const details = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      const worker = registration.active ?? registration.waiting ?? registration.installing;
      return { scope: registration.scope, script: worker ? worker.scriptURL : '' };
    });

    // The registration is relative, so scope is the directory the site sits
    // in. An absolute './sw.js' would have scoped to the domain root and gone
    // quietly unused on a project site. BUILD.md section 4.
    expect(details.scope, 'the worker is not scoped to the served subpath').toBe(new URL('./', baseURL).href);
    expect(details.script, 'the worker was registered from the wrong path').toBe(new URL('./sw.js', baseURL).href);
    expect(errors, `registering the worker logged errors:\n${errors.join('\n')}`).toEqual([]);
  });

  test('the precache holds the shipped course', async ({ page }) => {
    await loadControlled(page);

    const names = await courseCaches(page);
    expect(names, 'exactly one version of the course cache should exist').toEqual([CACHE]);

    // One file of each kind that the course cannot run without.
    const wanted = [
      './index.html',
      './css/tokens.css',
      './js/main.js',
      './js/render/session.js',
      './content/manifest.json',
      './content/core/length.json',
      './manifest.webmanifest',
    ];

    const missing = await page.evaluate(async ({ cacheName, paths }) => {
      const cache = await caches.open(cacheName);
      const absent = [];
      for (const path of paths) {
        const hit = await cache.match(new URL(path, location.href).href);
        if (!hit) absent.push(path);
      }
      return absent;
    }, { cacheName: CACHE, paths: wanted });

    expect(missing, `these shipped files are not in the cache: ${missing.join(', ')}`).toEqual([]);
  });

  test('the course loads with the network switched off', async ({ page, context }) => {
    const errors = watchErrors(page);
    await loadControlled(page);

    await context.setOffline(true);
    try {
      await page.reload({ waitUntil: 'load' });

      await expect(page.locator(SEL.main)).toBeVisible();
      const heading = page.locator(SEL.heading).first();
      await expect(heading).toBeVisible();
      expect((await heading.innerText()).trim().length, 'the entry screen painted no heading offline').toBeGreaterThan(0);

      // Content is fetched as JSON at runtime, so an empty screen here would
      // mean the precache covered the code and not the course.
      expect(errors, `the course logged errors with no network:\n${errors.join('\n')}`).toEqual([]);
    } finally {
      await context.setOffline(false);
    }
  });

  test('the hash routes still work with the network switched off', async ({ page, context }) => {
    const errors = watchErrors(page);
    await loadControlled(page);

    await context.setOffline(true);
    try {
      await page.reload({ waitUntil: 'load' });

      await page.locator(SEL.navRail).click();
      await expect(page.locator(SEL.heading).first()).toBeVisible();
      expect(page.url(), 'the course map is not on its own hash route').toContain('#/');

      const unit = page.locator(SEL.mapUnitLink).first();
      await expect(unit).toBeVisible();
      await unit.click();
      await expect(page.locator(SEL.heading).first()).toBeVisible();

      // A reload deep in the course is the case the navigation fallback exists
      // for: the browser asks for the document, the hash never leaves it.
      await page.reload({ waitUntil: 'load' });
      await expect(page.locator(SEL.main)).toBeVisible();
      await expect(page.locator(SEL.heading).first()).toBeVisible();

      expect(errors, `navigating offline logged errors:\n${errors.join('\n')}`).toEqual([]);
    } finally {
      await context.setOffline(false);
    }
  });

  test('an earlier version of the cache is deleted', async ({ page }) => {
    await loadControlled(page);

    // Stand in for what a previous deploy would have left behind.
    await page.evaluate(async (name) => {
      const cache = await caches.open(name);
      await cache.put(new Request('./stale-entry'), new Response('stale'));
    }, `${CACHE_PREFIX}v0`);

    expect(await courseCaches(page)).toContain(`${CACHE_PREFIX}v0`);

    // What is being tested is the activate handler, so the test has to make a
    // real install and activate happen. Two things that look like they would
    // do it, do not: update() finds sw.js byte identical and correctly
    // installs nothing, and unregistering then registering the same URL while
    // the page is still controlled revives the registration that is already
    // active. A distinct script URL is a registration the browser has not seen,
    // so it runs the full lifecycle against the same code. Cache storage
    // belongs to the origin rather than to a registration, so the seeded v0
    // cache is in front of it exactly as a previous version would be.
    await page.evaluate(async () => {
      const existing = await navigator.serviceWorker.getRegistration();
      if (existing) await existing.unregister();
      await navigator.serviceWorker.register('./sw.js?lifecycle-test');
      await navigator.serviceWorker.ready;
    });

    await expect
      .poll(async () => courseCaches(page), { message: 'the stale cache was not deleted on activate' })
      .toEqual([CACHE]);
  });

  test('the web app manifest is linked and every path in it is relative', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });

    const href = await page.getAttribute('link[rel="manifest"]', 'href');
    expect(href, 'index.html does not link the web app manifest').toBe('./manifest.webmanifest');

    const manifest = await page.evaluate(async () => {
      const response = await fetch('./manifest.webmanifest');
      return response.json();
    });

    expect(manifest.name).toBeTruthy();
    for (const value of [manifest.start_url, manifest.scope, manifest.id]) {
      if (typeof value === 'string') {
        expect(value.startsWith('/'), `"${value}" must be relative, a leading slash breaks the subpath deploy`).toBe(false);
      }
    }

    expect(Array.isArray(manifest.icons) && manifest.icons.length > 0, 'the manifest declares no icon').toBe(true);
    for (const icon of manifest.icons) {
      expect(icon.src.startsWith('/'), `icon src "${icon.src}" must be relative`).toBe(false);
      const status = await page.evaluate(async (src) => (await fetch(src)).status, icon.src);
      expect(status, `icon "${icon.src}" did not load`).toBe(200);
    }
  });
});
