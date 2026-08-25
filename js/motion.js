/* Whether motion is unwanted.
 *
 * There are two sources for that answer and both have to be read. The device
 * setting arrives through a media query, which `css/base.css` already honours
 * on its own. The learner's own choice lives in the state and reaches the
 * document as `data-motion="reduced"` on the root element, set by
 * `js/render/settings.js`; a media query cannot see it, and `css/components.css`
 * carries the attribute rule that answers it in CSS.
 *
 * Script driven motion needs the same two answers in one place, which is this
 * function. BUILD.md section 10: reduced motion means an instant state change,
 * not a shortened animation, so every caller uses this to decide whether to
 * step straight to the end value rather than to pick a smaller duration.
 */

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

/** True when either the device or the learner has asked for less movement. */
export function prefersReducedMotion() {
  if (typeof document !== 'undefined' && document.documentElement?.dataset.motion === 'reduced') return true;
  return typeof matchMedia === 'function' && matchMedia(REDUCED_MOTION).matches;
}
