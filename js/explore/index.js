/* The registry of interactive explorations.
 *
 * BUILD.md section 6 names five, and this is the list. A unit claims one by
 * carrying an `explore` lesson whose `explorer` field is a key here, which is
 * how the content stays data rather than code: the copy, the objects, the
 * bands and the targets are all written in the unit's JSON file and none of
 * them live in a module.
 *
 * `tools/validate-content.mjs` holds the same five names and fails the check
 * if a unit names an explorer that does not exist here, or if one of the five
 * is claimed by no unit at all. That second check is the acceptance criterion
 * in BUILD.md section 14, that all five are built and reachable from their
 * unit pages, turned into something a script decides.
 *
 * Every `build` takes `{ lesson, unit, content }` and returns
 * `{ element, destroy }`. None of them receives the store, which is what makes
 * "unscored, and no effect on scheduling" a property of the wiring rather than
 * a rule somebody has to keep remembering.
 */

import * as scaleTraveller from './scale-traveller.js';
import * as temperatureScrubber from './temperature-scrubber.js';
import * as prefixLadder from './prefix-ladder.js';
import * as chunkingDemonstrator from './chunking-demonstrator.js';
import * as sandbox from './sandbox.js';

export const EXPLORERS = Object.freeze({
  'scale-traveller': { label: 'Scale traveller', build: scaleTraveller.build },
  'temperature-scrubber': { label: 'Temperature scrubber', build: temperatureScrubber.build },
  'prefix-ladder': { label: 'Prefix ladder', build: prefixLadder.build },
  'chunking-demonstrator': { label: 'Chunking demonstrator', build: chunkingDemonstrator.build },
  sandbox: { label: 'Sandbox', build: sandbox.build },
});

/** Every explorer id, in the sequence BUILD.md section 6 lists them. */
export const EXPLORER_IDS = Object.freeze(Object.keys(EXPLORERS));

/**
 * Build the exploration a lesson names.
 *
 * An unknown name is a content mistake rather than a crash: it says so in the
 * console with the lesson that caused it, the same way `js/content.js` reports
 * a bad file, and the panel says plainly that it could not be built.
 */
export function buildExploration({ lesson, unit, content }) {
  const explorer = EXPLORERS[lesson?.explorer];
  if (!explorer) {
    console.error(`gradation: ${lesson?.id ?? 'a lesson'} names the exploration "${lesson?.explorer}", which does not exist`);
    return null;
  }
  return explorer.build({ lesson, unit, content });
}
