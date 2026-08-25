/* The estimation engine.
 *
 * BUILD.md section 7. Scoring is on log ratio rather than percentage error,
 * because magnitude intuition is multiplicative: guessing double and guessing
 * half are the same size of mistake, and a percentage says they are not.
 *
 * Three things live here and nothing else does.
 *
 *   1. `scoreEstimate`, one answer against one true value.
 *   2. `createDrillBlock`, which holds the diagnostic back until the block
 *      ends. BUILD.md section 7 steps 3 to 5: metric only on submit, the
 *      correction panel at the close, once per anchor, never after a unit is
 *      marked done. The deferral is structural here rather than a discipline
 *      in the interface, because a diagnostic cannot be read from the block
 *      until `close` is called.
 *   3. The rolling window that decides when a unit is done.
 *
 * This module is pure. It imports nothing, reads no storage, and touches no
 * DOM, so the session flow at build step 6 owns every write and the tests can
 * drive it in Node. The SM-2 grade mapping is deliberately absent: BUILD.md
 * puts it in section 8, which is build step 5.
 */

/* ------------------------------------------------------------------------ */
/* Bounds                                                                    */
/* ------------------------------------------------------------------------ */

/* BUILD.md section 7, verbatim. Both comparisons are strict, so an error of
 * exactly 0.10 is `close` and exactly 0.22 is `off`. */
export const ON_TARGET_MAX = 0.10;
export const CLOSE_MAX = 0.22;

export const TIER = Object.freeze({
  onTarget: 'on-target',
  close: 'close',
  off: 'off',
});

/* BUILD.md section 7, the standard for marking a unit done: the rolling mean
 * of the last 12 drill scores under 0.12, across at least three sessions. */
export const ROLLING_WINDOW = 12;
export const DONE_MEAN_MAX = 0.12;
export const DONE_MIN_SESSIONS = 3;

/* What a floating point division can produce that is not a real miss. An
 * answer typed as the true value must score zero rather than 1.1e-16, and the
 * ratio 1 must not come back through the log as a negative zero. */
const RATIO_EPSILON = 1e-12;

/* Units measured on an interval scale rather than a ratio scale. Log ratio is
 * undefined at zero and below, and a temperature of 0 degrees is an ordinary
 * answer rather than an error, so these score on the difference instead. The
 * tolerances are a derivation, not a figure from BUILD.md; see NOTES.md,
 * step 4, for why kelvin was rejected.
 *
 * The error is scaled onto the same axis as the log ratio error so that one
 * number feeds the scheduler at step 5: the on target edge sits at
 * ON_TARGET_MAX, the close edge at CLOSE_MAX, and the line continues at the
 * same slope past it. */
const INTERVAL_UNITS = Object.freeze({
  '°C': { onTarget: 2, close: 4 },
});

/* ------------------------------------------------------------------------ */
/* Scoring                                                                   */
/* ------------------------------------------------------------------------ */

/**
 * The tier holding a given error. Both comparisons are strict, so a threshold
 * value itself belongs to the harder tier. Exported because the feedback
 * screen needs the same verdict from a stored score without rescoring the
 * answer.
 */
export function tierForError(err) {
  if (err < ON_TARGET_MAX) return TIER.onTarget;
  if (err < CLOSE_MAX) return TIER.close;
  return TIER.off;
}

function invalid(reason) {
  return Object.freeze({ valid: false, reason, tier: null, err: null });
}

/* A number that arrived from an input, a JSON file, or a test. Strings are
 * refused rather than coerced: an empty string coerces to zero, which would
 * score a blank answer as an estimate of nothing. BUILD.md section 7 step 6
 * wants blank input blocked, not scored. */
function isRealNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function describe(value) {
  if (typeof value === 'number') return Number.isNaN(value) ? 'NaN' : String(value);
  if (value === null) return 'null';
  if (value === undefined) return 'nothing';
  if (typeof value === 'string') return value === '' ? 'an empty value' : `the text "${value}"`;
  return typeof value;
}

/** The interval scale rule for a unit, or null when the unit is ratio scale. */
export function intervalRuleFor(unit) {
  return Object.prototype.hasOwnProperty.call(INTERVAL_UNITS, unit) ? INTERVAL_UNITS[unit] : null;
}

/** Error on the shared axis for a miss of `diff` against an interval rule. */
function intervalError(diff, rule) {
  if (diff <= 0) return 0;
  if (diff <= rule.onTarget) return (diff / rule.onTarget) * ON_TARGET_MAX;
  const slope = (CLOSE_MAX - ON_TARGET_MAX) / (rule.close - rule.onTarget);
  return ON_TARGET_MAX + (diff - rule.onTarget) * slope;
}

/**
 * Score one estimate.
 *
 * `guess` and `actual` are plain numbers in the same unit. Turning the dial
 * reading into the answer's unit is the caller's job, and the estimate control
 * already reports its value in a base unit for that reason.
 *
 * `rangeId` and `expectedRangeId` are optional. When both are given the result
 * separates a wrong range from a wrong value inside the right one, which
 * BUILD.md section 7 asks the engine to report as different failures.
 *
 * Returns a frozen result. An unusable input returns `{ valid: false, reason }`
 * rather than a NaN score, so the caller blocks submission and prints the
 * reason inline.
 */
export function scoreEstimate({
  guess,
  actual,
  unit = '',
  guessUnit,
  rangeId = null,
  expectedRangeId = null,
} = {}) {
  if (!isRealNumber(guess)) return invalid(`the estimate is not a number, found ${describe(guess)}`);
  if (!isRealNumber(actual)) return invalid(`the true value is not a number, found ${describe(actual)}`);
  if (guessUnit !== undefined && guessUnit !== unit) {
    return invalid(`the estimate is in ${guessUnit || 'no unit'} and the answer is in ${unit || 'no unit'}`);
  }

  const rule = intervalRuleFor(unit);
  const rangeCorrect = rangeId === null || expectedRangeId === null ? null : rangeId === expectedRangeId;

  if (rule) {
    const difference = guess - actual;
    const size = Math.abs(difference);
    const err = intervalError(size, rule);
    return Object.freeze({
      valid: true,
      reason: null,
      scale: 'interval',
      unit,
      guess,
      actual,
      err,
      tier: tierForError(err),
      direction: size === 0 ? 'exact' : difference > 0 ? 'over' : 'under',
      difference,
      /* A percentage of a temperature is not a quantity anyone can use, so the
       * interval case reports degrees and leaves the percentage empty. */
      percentOff: null,
      magnitudeOut: null,
      rangeCorrect,
    });
  }

  if (guess <= 0) return invalid(`an estimate of ${guess} cannot be scored on a scale that starts above zero`);
  if (actual <= 0) return invalid(`a true value of ${actual} cannot be scored on a scale that starts above zero`);

  const ratio = guess / actual;
  const raw = Math.abs(Math.log(ratio));
  const err = raw < RATIO_EPSILON ? 0 : raw;
  const fraction = (guess - actual) / actual;
  const magnitudeOut = err === 0 ? 0 : Math.round(Math.log10(ratio));

  return Object.freeze({
    valid: true,
    reason: null,
    scale: 'ratio',
    unit,
    guess,
    actual,
    err,
    tier: tierForError(err),
    direction: err === 0 ? 'exact' : fraction > 0 ? 'over' : 'under',
    difference: guess - actual,
    /* Rounded from the plain fraction, not from the log, because this figure
     * is read in the feedback line beside the two values and has to agree with
     * what they say. */
    percentOff: Math.round(Math.abs(fraction) * 100),
    /* Whole factors of ten missed. Zero for anything inside a factor of about
     * three, which is where a value mistake ends and a range mistake begins.
     * The zero is normalised, because Math.round of a small negative gives -0
     * and a caller comparing against 0 with Object.is would be told they
     * differ. */
    magnitudeOut: magnitudeOut === 0 ? 0 : magnitudeOut,
    rangeCorrect,
  });
}

/* ------------------------------------------------------------------------ */
/* Reading a value back out                                                  */
/* ------------------------------------------------------------------------ */

/* Feedback prints the two values next to each other, so they have to agree on
 * how many decimals they carry. Large values read whole, small ones keep
 * enough to stay distinguishable, and trailing zeros are dropped. */
export function formatValue(value, unit = '') {
  const size = Math.abs(value);
  const decimals = size >= 100 ? 0 : size >= 10 ? 1 : 2;
  const text = String(Number(value.toFixed(decimals)));
  return unit ? `${text} ${unit}` : text;
}

/* ------------------------------------------------------------------------ */
/* The drill block                                                           */
/* ------------------------------------------------------------------------ */

/* Why a diagnostic was withheld. Returned by `record` so the session flow and
 * the tests can check the rule directly rather than by the absence of a panel
 * several screens later. */
const WITHHELD = Object.freeze({
  scored: 'the estimate was not off',
  unitDone: 'the unit is done and the reveal is switched off for it permanently',
  alreadyShown: 'this anchor has already had its one reveal',
  alreadyQueued: 'this anchor already has a diagnostic waiting in this block',
  noAnchor: 'the item names no anchor, so there is nothing to mark',
});

export const WITHHELD_REASONS = WITHHELD;

/* A reference has to be enough smaller than the answer that counting copies
 * of it is a real operation. Anything within half a step of the answer gives
 * "about one of them", which teaches nothing. */
const USEFUL_REFERENCE_RATIO = 1.5;

function referenceLine(actual, unit, references) {
  /* A reference below the answer is the one worth reaching for, because it is
   * the one that can be copied along the thing being judged. Take the largest
   * that still leaves something to count, and fall back to the largest below
   * the answer when none of them do. */
  const below = references
    .filter((ref) => isRealNumber(ref?.value) && ref.value > 0 && ref.value < actual)
    .sort((a, b) => b.value - a.value);
  if (below.length === 0) return null;

  const chosen = below.find((ref) => actual / ref.value >= USEFUL_REFERENCE_RATIO) ?? below[0];
  const times = Math.round((actual / chosen.value) * 10) / 10;
  const count = times < USEFUL_REFERENCE_RATIO ? 'about one' : `about ${String(times)}`;
  return `Start from the ${chosen.label} next time. It is ${formatValue(chosen.value, unit)}, and this is ${count} of them.`;
}

/**
 * Build the diagnostic for one missed item.
 *
 * CLAUDE.md rule 3 and BUILD.md section 7 step 5: it names the reasoning error
 * and says what to do instead. It never states an imperial figure, and it has
 * none to state, because nothing in this module holds one.
 */
function buildDiagnostic(item, result) {
  const references = Array.isArray(item.references) ? item.references : [];
  const wrongRange = result.rangeCorrect === false || Math.abs(result.magnitudeOut ?? 0) >= 1;

  const title = wrongRange ? 'The range was the problem, not the value' : 'You translated instead of comparing';
  const opening = wrongRange
    ? 'You landed a whole factor of ten away, so the reference you reached for was the wrong size rather than slightly off.'
    : 'You reached for a familiar figure and translated it, which is the habit this course exists to replace.';

  const truth = `The answer is ${formatValue(result.actual, result.unit)}.`;
  const pointer = referenceLine(result.actual, result.unit, references)
    ?? 'Pick the reference nearest below it and count how many of them fit.';

  return Object.freeze({
    anchorId: item.anchorId,
    drillId: item.drillId ?? null,
    question: item.question ?? null,
    kind: wrongRange ? 'range' : 'value',
    strategy: wrongRange ? 'bracketing' : 'chunking',
    title,
    body: `${opening} ${truth} ${pointer}`,
    actual: result.actual,
    unit: result.unit,
  });
}

/**
 * Hold one block of drill items.
 *
 * `unitStatus` is the unit's own status from the state schema: untouched,
 * learning, or done. `anchors` is that state's anchor branch, read for the
 * sticky `imperialShown` flag and nothing else.
 */
export function createDrillBlock({ unitId = null, unitStatus = 'learning', anchors = {} } = {}) {
  const entries = [];
  const queue = [];
  const queued = new Set();
  let closed = false;

  function mayReveal(anchorId) {
    if (unitStatus === 'done') return WITHHELD.unitDone;
    if (!anchorId) return WITHHELD.noAnchor;
    if (anchors?.[anchorId]?.imperialShown === true) return WITHHELD.alreadyShown;
    if (queued.has(anchorId)) return WITHHELD.alreadyQueued;
    return null;
  }

  return {
    unitId,

    /**
     * Keep one answered item. Returns what happened to its diagnostic, never
     * the diagnostic itself: nothing reaches the interface before `close`.
     */
    record(item = {}, result = {}) {
      if (closed) throw new Error('this drill block is closed and cannot take another item');
      if (result.valid !== true) {
        throw new Error(`an unscored estimate cannot be recorded: ${result.reason ?? 'no reason given'}`);
      }

      entries.push({ item, result });

      if (result.tier !== TIER.off) return { queued: false, withheld: WITHHELD.scored };
      const blocked = mayReveal(item.anchorId);
      if (blocked) return { queued: false, withheld: blocked };

      queued.add(item.anchorId);
      queue.push(buildDiagnostic(item, result));
      return { queued: true, withheld: null };
    },

    /** How many items have been answered. Used for the position readout. */
    count() {
      return entries.length;
    },

    /**
     * The metric only lines shown the moment an answer is committed.
     * BUILD.md section 7 steps 3 and 4: the true value, the learner's value,
     * the direction and size of the miss, and a short local segment carrying
     * only those two values.
     */
    immediateFeedback(result) {
      if (result?.valid !== true) throw new Error('there is nothing to show for an unscored estimate');
      const yours = formatValue(result.guess, result.unit);
      const truth = formatValue(result.actual, result.unit);

      let miss;
      if (result.direction === 'exact') {
        miss = 'That is the value.';
      } else if (result.scale === 'interval') {
        miss = `You were ${formatValue(Math.abs(result.difference), result.unit)} ${result.direction}.`;
      } else {
        miss = `You were ${result.percentOff}% ${result.direction}.`;
      }

      return Object.freeze({
        tier: result.tier,
        line: `You said ${yours}. It is ${truth}. ${miss}`,
        /* Local to these two values only. There is no course wide axis, and
         * BUILD.md section 10 is explicit that one is not to be brought back. */
        segment: Object.freeze({
          guess: result.guess,
          actual: result.actual,
          unit: result.unit,
          low: Math.min(result.guess, result.actual),
          high: Math.max(result.guess, result.actual),
        }),
      });
    },

    /**
     * End the block. This is the only way to reach a diagnostic.
     * `anchorsToMark` is the list of anchor ids whose `imperialShown` flag the
     * session flow now sets, which is what makes the reveal one per anchor for
     * the life of the course.
     */
    close() {
      closed = true;
      const scores = entries.map((entry) => entry.result.err);
      const meanErr = scores.length === 0 ? null : scores.reduce((sum, value) => sum + value, 0) / scores.length;
      return Object.freeze({
        unitId,
        scores: Object.freeze(scores),
        meanErr,
        diagnostics: Object.freeze(queue.slice()),
        anchorsToMark: Object.freeze(queue.map((entry) => entry.anchorId)),
      });
    },
  };
}

/* ------------------------------------------------------------------------ */
/* The rolling window                                                        */
/* ------------------------------------------------------------------------ */

/**
 * Append one drill score to a unit's rolling window and trim it to the last
 * twelve. Returns new arrays rather than mutating, so the caller hands the
 * result straight to `store.update`.
 *
 * `rollingSessions` sits alongside `rollingAccuracy` and holds the session
 * date each score came from. BUILD.md section 7 needs three separate sessions
 * represented, and a bare list of numbers cannot answer that question. It is
 * a field added beside the sketch in section 5 rather than a changed one, so
 * no migration is owed.
 */
export function recordDrillScore(unitState = {}, { err, sessionDate } = {}) {
  if (!isRealNumber(err)) throw new Error(`a drill score must be a number, found ${describe(err)}`);
  const accuracy = Array.isArray(unitState.rollingAccuracy) ? unitState.rollingAccuracy : [];
  const sessions = Array.isArray(unitState.rollingSessions) ? unitState.rollingSessions : [];

  return {
    rollingAccuracy: [...accuracy, err].slice(-ROLLING_WINDOW),
    rollingSessions: [...sessions, sessionDate ?? null].slice(-ROLLING_WINDOW),
  };
}

/**
 * Whether a unit has met the standard in BUILD.md section 7: the rolling mean
 * of its last twelve drill scores under 0.12, with at least three separate
 * sessions represented. Single session mastery is not mastery.
 *
 * Returns `{ done, reason, mean, sessions, count }`. The reason is for the
 * unit screen and for the tests, and it is why this returns a small object
 * rather than a boolean.
 */
export function isUnitDone(unitState = {}) {
  const scores = Array.isArray(unitState.rollingAccuracy) ? unitState.rollingAccuracy : [];
  const dates = Array.isArray(unitState.rollingSessions) ? unitState.rollingSessions : [];
  const usable = scores.filter(isRealNumber);
  const sessions = new Set(dates.filter((date) => typeof date === 'string' && date !== '')).size;
  const mean = usable.length === 0 ? null : usable.reduce((sum, value) => sum + value, 0) / usable.length;
  const state = { done: false, reason: '', mean, sessions, count: usable.length };

  if (usable.length < ROLLING_WINDOW) {
    return { ...state, reason: `${usable.length} of ${ROLLING_WINDOW} drills recorded` };
  }
  if (!(mean < DONE_MEAN_MAX)) {
    return { ...state, reason: `the rolling mean is ${mean.toFixed(3)} and it needs to be under ${DONE_MEAN_MAX}` };
  }
  if (sessions < DONE_MIN_SESSIONS) {
    return { ...state, reason: `${sessions} of ${DONE_MIN_SESSIONS} separate sessions represented` };
  }
  return { ...state, done: true, reason: 'the rolling mean and the session spread both hold' };
}
