/* The service worker.
 *
 * BUILD.md section 4: cache-first, offline capable, registered as './sw.js' so
 * its scope matches the GitHub Pages subpath. Every path below is relative and
 * resolves against this file's own location, which is what makes the same
 * worker correct at a domain root and under /gradation/ without a build step.
 *
 * A plain script, not a module. Nothing here imports anything.
 *
 * The cache name carries its own version, separate from the localStorage key
 * in js/store.js. Bumping the suffix invalidates every asset at once: the new
 * worker precaches the full set under the new name and deletes the old one on
 * activate. Learner progress lives in localStorage and is untouched by that.
 */

const CACHE = 'hylo-assets-v2';
const PREFIX = 'hylo-assets-';

/* Names this worker used before the rename. Activate sweeps these as well as
 * the current prefix, because a device that ran the old worker holds a cache
 * the new prefix no longer matches, and nothing else would ever delete it. */
const LEGACY_PREFIXES = ['gradation-assets-'];

/* Everything the course needs to run with no network. Hand maintained, and
 * checked against the files on disk by tools/validate-offline.mjs, which reads
 * the array between the two markers below. Keep it as plain string literals so
 * that script can parse it without executing this file.
 *
 * './' is the entry point as the browser asks for it. index.html is the same
 * bytes under the name the navigation fallback looks up.
 */
/* precache:begin */
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/hylo.svg',
  './icons/hylo-maskable.svg',
  './icons/hylo-wordmark.svg',
  './css/tokens.css',
  './css/base.css',
  './css/components.css',
  './fonts/newsreader-latin-variable.woff2',
  './fonts/martian-mono-latin-variable.woff2',
  './js/main.js',
  './js/register-sw.js',
  './js/content.js',
  './js/estimator.js',
  './js/motion.js',
  './js/progress.js',
  './js/ranges.js',
  './js/router.js',
  './js/scheduler.js',
  './js/session.js',
  './js/store.js',
  './js/text.js',
  './js/transfer.js',
  './js/components/estimate-control.js',
  './js/components/progress-bar.js',
  './js/explore/chunking-demonstrator.js',
  './js/explore/index.js',
  './js/explore/parts.js',
  './js/explore/prefix-ladder.js',
  './js/explore/sandbox.js',
  './js/explore/scale-traveller.js',
  './js/explore/temperature-scrubber.js',
  './js/render/diagnostic.js',
  './js/render/dom.js',
  './js/render/chips.js',
  './js/render/glossary.js',
  './js/render/glyphs.js',
  './js/render/layout.js',
  './js/render/rails.js',
  './js/render/rail.js',
  './js/render/session.js',
  './js/render/settings.js',
  './js/render/shell.js',
  './js/render/syllabus.js',
  './js/render/today.js',
  './js/render/transfer.js',
  './js/render/unit.js',
  './js/visuals/copy.js',
  './js/visuals/index.js',
  './js/visuals/quantity.js',
  './js/visuals/registry.js',
  './js/visuals/svg.js',
  './js/visuals/families/bars.js',
  './js/visuals/families/common.js',
  './js/visuals/families/flow.js',
  './js/visuals/families/instrument.js',
  './js/visuals/families/ladder.js',
  './js/visuals/families/nesting.js',
  './js/visuals/families/panels.js',
  './js/visuals/families/plot.js',
  './js/visuals/families/scale.js',
  './js/visuals/families/timeline.js',
  './content/manifest.json',
  './content/foundation/base-units.json',
  './content/foundation/prefixes.json',
  './content/foundation/no-conversion.json',
  './content/foundation/how-this-works.json',
  './content/core/length.json',
  './content/core/mass.json',
  './content/core/volume.json',
  './content/core/temperature.json',
  './content/core/speed.json',
  './content/core/area.json',
  './content/core/human-scale.json',
  './content/aviation/altitude.json',
  './content/aviation/airspeed.json',
  './content/aviation/pressure-atmos.json',
  './content/aviation/visibility.json',
  './content/aviation/wind.json',
  './content/aviation/mass-balance.json',
  './content/aviation/metar.json',
  './content/extended/energy.json',
  './content/extended/power.json',
  './content/extended/pressure-general.json',
  './content/extended/force.json',
  './content/extended/density.json',
  './content/extended/scale-extremes.json'
];
/* precache:end */

/* addAll is atomic. A precache that fails part way through rejects, this
 * worker never reaches activate, and the previous one keeps serving. A half
 * cached course is worse than an uncached one. */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

/* Take over straight away and drop every earlier version of the cache. The
 * course is a single set of files that move together, so there is nothing to
 * keep from a previous version, including the ones stored under the old name. */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(
        names
          .filter((name) => name !== CACHE)
          .filter((name) => name.startsWith(PREFIX) || LEGACY_PREFIXES.some((old) => name.startsWith(old)))
          .map((name) => caches.delete(name)),
      ))
      .then(() => self.clients.claim()),
  );
});

/* A response worth keeping: same origin, a real 200, and not a range reply. */
function isCacheable(response) {
  return Boolean(response) && response.status === 200 && response.type === 'basic';
}

/* Cache first, then the network. A fresh same origin response is added to the
 * cache on the way back, so a unit file added by hand after a deploy is
 * available offline on the next load without a version bump. */
async function cacheFirst(request) {
  const cached = await caches.match(request, { ignoreSearch: true });
  if (cached) return cached;

  const response = await fetch(request);
  if (isCacheable(response)) {
    const cache = await caches.open(CACHE);
    cache.put(request, response.clone());
  }
  return response;
}

/* The learner asked for a page. There is one page in this course, and the
 * screens are hash routes the browser resolves without a request, so the
 * cached entry point answers every address the site has. */
async function pageRequest(request) {
  const cached = await caches.match('./index.html');
  if (cached) return cached;
  try {
    return await fetch(request);
  } catch (error) {
    const fallback = await caches.match('./');
    if (fallback) return fallback;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(pageRequest(request));
    return;
  }

  event.respondWith(cacheFirst(request));
});
