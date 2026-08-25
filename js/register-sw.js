/* Service worker registration.
 *
 * Kept out of js/main.js on purpose: nothing about offline support should sit
 * in front of loadContent(). If registration fails, the course still runs, it
 * just needs the network.
 *
 * BUILD.md section 4: the path is relative, so scope resolves to whatever
 * subpath the site is served from. An absolute path would register at the
 * domain root, silently fail on a project site, and offline would never work.
 */

const supported = 'serviceWorker' in navigator && location.protocol !== 'file:';

/* Opening index.html from disk is a supported way to run this course, and
 * there is no service worker on file://. Say nothing and carry on. */
if (supported) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((error) => {
      /* A warning, not an error. Offline support is missing, the course is not
       * broken, and the smoke tests read a console error as a failure. */
      console.warn(`gradation: offline support is unavailable. ${error.message}`);
    });
  });
}
