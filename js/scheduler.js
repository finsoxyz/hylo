/* The scheduler.
 *
 * BUILD.md section 8. SM-2, modified for continuous rather than binary
 * grading, because the estimator upstream does not produce a right or wrong.
 * It produces a log ratio error, and an answer 8% out and an answer 80% out
 * are both "wrong" to canonical SM-2 while being nothing alike to a learner.
 *
 * Four things live here and nothing else does.
 *
 *   1. `gradeForError`, the log ratio error mapped onto the 0 to 5 grade.
 *   2. `reviewAnchor`, one anchor's SM-2 position moved by one answer.
 *   3. Due selection, which anchors have come round again.
 *   4. `buildSession`, the day's queue: due review first, new material capped,
 *      interleaved across units.
 *
 * This module is pure. It imports nothing, reads no storage, and touches no
 * DOM, so the session flow at build step 6 owns every write and the tests can
 * drive it in Node. It deliberately does not import `estimator.js`: the error
 * arrives as a number and the two modules share no state, which keeps either
 * one testable without the other.
 */

/* ------------------------------------------------------------------------ */
/* Constants                                                                 */
/* ------------------------------------------------------------------------ */

/* BUILD.md section 8, and the coefficient is load-bearing. At 12 the lapse
 * boundary, q < 3, falls at a log ratio error of 1/6, which is about 18% and
 * sits outside the `close` band that ends at 0.22. Raising it to 18 would put
 * the boundary at 0.111, inside `close`, and a learner reliably within 15%
 * would be reset to a one day interval forever and never advance. That was a
 * real bug in an earlier draft of the specification, which is why the test
 * asserts the boundary against the band rather than asserting the number 12.
 */
export const GRADE_COEFFICIENT = 12;
export const GRADE_MAX = 5;

/* A grade under 3 is a lapse. Strict, so a grade of exactly 3 passes. */
export const LAPSE_GRADE = 3;

/* Standard SM-2, floored at 1.3 so that an anchor the learner keeps missing
 * still climbs back out rather than sticking to a one day interval. */
export const EASE_FLOOR = 1.3;
export const EASE_START = 2.5;

/* Days. The first two are fixed, everything after is interval times ease.
 *
 * Canonical SM-2 uses 1 then 6. Section 8 deviates on purpose: estimation
 * calibration is a motor-like skill rather than recall of a fact, and benefits
 * from an extra early repetition. Six days is too long a first gap for an
 * anchor the learner has physically measured once. */
export const FIRST_INTERVAL = 1;
export const SECOND_INTERVAL = 3;

/* What a lapse costs. Section 8 names this figure, so a lapse takes it flat
 * rather than taking the SM-2 polynomial, which would cost 0.54 at a grade of
 * zero. See NOTES.md, step 5. */
export const LAPSE_EASE_DROP = 0.2;

/* No more than 60% of a session is new material; the rest is due review. */
export const NEW_MATERIAL_MAX = 0.6;

const DAY_MS = 24 * 60 * 60 * 1000;

/* ------------------------------------------------------------------------ */
/* Small shared helpers                                                      */
/* ------------------------------------------------------------------------ */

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

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

/* A date from a Date, an ISO string, or a number of milliseconds. Anything
 * unreadable comes back null rather than as an Invalid Date, which compares
 * false against everything and would silently make an anchor never due. */
function toDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string' && value !== '') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (isRealNumber(value)) return new Date(value);
  return null;
}

function requireDate(value, label) {
  const date = toDate(value);
  if (date === null) throw new Error(`${label} must be a date, found ${describe(value)}`);
  return date;
}

function addDays(date, days) {
  return new Date(date.getTime() + days * DAY_MS);
}

/* ------------------------------------------------------------------------ */
/* Grading                                                                   */
/* ------------------------------------------------------------------------ */

/**
 * The 0 to 5 quality grade for a log ratio error. BUILD.md section 8:
 * `q = clamp(5 - err * 12, 0, 5)`.
 *
 * The grade stays continuous rather than being rounded to a whole number.
 * Canonical SM-2 takes an integer because a human presses one of six buttons;
 * here the estimator has already measured the miss to far better than a sixth
 * of the scale, and rounding would throw that away. The SM-2 ease polynomial
 * is well defined on a real grade, so nothing downstream needs the integer.
 */
export function gradeForError(err) {
  if (!isRealNumber(err)) throw new Error(`a log ratio error must be a number, found ${describe(err)}`);
  if (err < 0) throw new Error(`a log ratio error cannot be negative, found ${err}`);
  return clamp(GRADE_MAX - err * GRADE_COEFFICIENT, 0, GRADE_MAX);
}

/** The log ratio error at which a given grade is reached. The tests read this. */
export function errorForGrade(grade) {
  return (GRADE_MAX - grade) / GRADE_COEFFICIENT;
}

/** Whether a grade counts as a lapse. Strict, so exactly 3 is not one. */
export function isLapse(grade) {
  return grade < LAPSE_GRADE;
}

/**
 * The standard SM-2 ease update, floored at 1.3.
 *
 * `EF' = EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))`
 *
 * At a grade of 5 the ease rises by 0.1, at 4 it holds, and below 4 it falls.
 * This is applied on a pass only. A lapse takes the flat drop in section 8
 * instead, which `reviewAnchor` handles.
 */
export function updateEase(ease, grade) {
  const miss = GRADE_MAX - grade;
  return Math.max(EASE_FLOOR, ease + (0.1 - miss * (0.08 + miss * 0.02)));
}

/* ------------------------------------------------------------------------ */
/* One anchor's position                                                     */
/* ------------------------------------------------------------------------ */

/* The SM-2 fields of an anchor record, with the defaults a first encounter
 * gets. Section 5 of BUILD.md sketches the record; `lastReviewedAt` is added
 * beside those fields rather than changing any of them, because section 8's
 * fallback queue needs to know which done anchors were tested longest ago and
 * the sketch carries nowhere to record it. Additive, so no migration is owed
 * under CLAUDE.md rule 6, and `store.js` is untouched: it does not police the
 * inside of an anchor record. See NOTES.md, step 5. */
function positionOf(anchorState = {}) {
  return {
    ease: isRealNumber(anchorState.ease) ? Math.max(EASE_FLOOR, anchorState.ease) : EASE_START,
    intervalDays: isRealNumber(anchorState.intervalDays) ? anchorState.intervalDays : 0,
    reps: isRealNumber(anchorState.reps) ? anchorState.reps : 0,
    lapses: isRealNumber(anchorState.lapses) ? anchorState.lapses : 0,
  };
}

/**
 * The interval in days for a passing repetition.
 *
 * `reps` is the count after this repetition, so the first pass is 1. Section 8:
 * 1, 3, then interval times ease. The multiplication uses the ease this answer
 * just produced, as canonical SM-2 does, and rounds to a whole day because a
 * due time of 3.7 days would drift the session away from the hour the learner
 * practises at.
 */
function intervalForPass(reps, previousInterval, ease) {
  if (reps <= 1) return FIRST_INTERVAL;
  if (reps === 2) return SECOND_INTERVAL;
  return Math.max(1, Math.round(previousInterval * ease));
}

/**
 * Move one anchor by one answer.
 *
 * Takes the anchor's current record and either the log ratio error from the
 * estimator or a grade directly. Returns `{ anchor, report }`:
 *
 *   `anchor`  the new record, a new object. The one handed in is not touched.
 *   `report`  what happened and why, for the unit screen and for the tests.
 *
 * `now` is required rather than defaulted to the wall clock, so that a session
 * writing several anchors stamps them all with one time and so that the tests
 * are not timing dependent.
 */
export function reviewAnchor(anchorState = {}, { err, grade, now } = {}) {
  if (err === undefined && grade === undefined) {
    throw new Error('a review needs either a log ratio error or a grade');
  }
  if (err !== undefined && grade !== undefined) {
    throw new Error('a review takes a log ratio error or a grade, not both');
  }

  const when = requireDate(now, 'the time of a review');
  const quality = grade === undefined ? gradeForError(err) : grade;

  if (!isRealNumber(quality)) throw new Error(`a grade must be a number, found ${describe(grade)}`);
  if (quality < 0 || quality > GRADE_MAX) throw new Error(`a grade must be between 0 and ${GRADE_MAX}, found ${quality}`);

  const before = positionOf(anchorState);
  const lapsed = isLapse(quality);

  /* A lapse resets the interval to one day and the repetition count with it,
   * so the anchor climbs 1, 3 again rather than resuming where it left off.
   * The ease carries across, minus the flat drop: the learner has not lost
   * everything they knew about this anchor, only the schedule that assumed
   * they had it. */
  const ease = lapsed
    ? Math.max(EASE_FLOOR, before.ease - LAPSE_EASE_DROP)
    : updateEase(before.ease, quality);

  const reps = lapsed ? 0 : before.reps + 1;
  const intervalDays = lapsed ? FIRST_INTERVAL : intervalForPass(reps, before.intervalDays, ease);
  const lapses = lapsed ? before.lapses + 1 : before.lapses;

  const anchor = {
    ...anchorState,
    ease,
    intervalDays,
    reps,
    lapses,
    dueAt: addDays(when, intervalDays).toISOString(),
    lastReviewedAt: when.toISOString(),
  };

  /* An anchor met for the first time records when, so the unit screen can say
   * how long it has been carried. Never overwritten on a later review. */
  if (!anchor.introducedAt) anchor.introducedAt = when.toISOString();

  return {
    anchor,
    report: Object.freeze({
      grade: quality,
      lapsed,
      easeBefore: before.ease,
      easeAfter: ease,
      intervalBefore: before.intervalDays,
      intervalAfter: intervalDays,
      repsBefore: before.reps,
      repsAfter: reps,
      reason: lapsed
        ? `the grade was ${quality.toFixed(2)}, under ${LAPSE_GRADE}, so the interval goes back to one day`
        : `the grade was ${quality.toFixed(2)}, so the next gap is ${intervalDays} day${intervalDays === 1 ? '' : 's'}`,
    }),
  };
}

/* ------------------------------------------------------------------------ */
/* What is due                                                               */
/* ------------------------------------------------------------------------ */

/**
 * Whether an anchor has come round again.
 *
 * An anchor with no `dueAt` is due: it has been introduced and never answered,
 * and treating a missing date as not due would strand it forever. An anchor
 * whose `dueAt` cannot be read is also due, which is the safe direction to
 * fail, since the cost is one extra question rather than a lost anchor.
 */
export function isDue(anchorState = {}, now) {
  const when = requireDate(now, 'the current time');
  if (anchorState.dueAt === undefined || anchorState.dueAt === null) return true;
  const due = toDate(anchorState.dueAt);
  if (due === null) return true;
  return due.getTime() <= when.getTime();
}

/** How overdue an anchor is, in days. Negative for one not yet due. */
export function daysOverdue(anchorState = {}, now) {
  const when = requireDate(now, 'the current time');
  const due = toDate(anchorState.dueAt);
  if (due === null) return Infinity;
  return (when.getTime() - due.getTime()) / DAY_MS;
}

/**
 * The due anchors, most overdue first.
 *
 * `anchors` is the state's anchor branch, an object keyed by anchor id.
 * Returns ids, not records, because the caller holds the state and the
 * scheduler should not hand back a copy of it that can drift.
 *
 * Ties break on the anchor id so that two anchors due at the same moment come
 * back in the same sequence on every call. Without it the queue reshuffles
 * between renders of the same screen.
 */
export function selectDue(anchors = {}, { now, limit = Infinity } = {}) {
  const when = requireDate(now, 'the current time');
  return Object.entries(anchors)
    .filter(([, record]) => isDue(record, when))
    .sort((a, b) => {
      const left = daysOverdue(a[1], when);
      const right = daysOverdue(b[1], when);
      /* Equality first, because an anchor with no due date scores Infinity and
       * two of them would subtract to NaN, which makes the comparison
       * inconsistent and the queue sequence undefined. */
      if (left === right) return a[0].localeCompare(b[0]);
      return right - left;
    })
    .slice(0, limit)
    .map(([id]) => id);
}

/**
 * Anchors already answered at least once, least recently tested first.
 *
 * Section 8's fallback: when the due queue is empty, fill with these rather
 * than rushing new content. `unitStatusOf` decides which anchors qualify, and
 * defaults to accepting every answered anchor so that a caller without unit
 * statuses to hand still gets a sensible queue.
 */
export function selectLeastRecentlyTested(anchors = {}, { unitStatusOf = () => 'done', limit = Infinity, exclude = [] } = {}) {
  const skip = new Set(exclude);
  return Object.entries(anchors)
    .filter(([id, record]) => !skip.has(id) && isRealNumber(record?.reps) && record.reps > 0)
    .filter(([id]) => unitStatusOf(id) === 'done')
    .sort((a, b) => {
      const left = toDate(a[1].lastReviewedAt);
      const right = toDate(b[1].lastReviewedAt);
      /* An anchor with no recorded review date has waited longest by
       * definition: it was answered before this field existed. */
      const leftTime = left === null ? -Infinity : left.getTime();
      const rightTime = right === null ? -Infinity : right.getTime();
      if (leftTime !== rightTime) return leftTime - rightTime;
      return a[0].localeCompare(b[0]);
    })
    .slice(0, limit)
    .map(([id]) => id);
}

/* ------------------------------------------------------------------------ */
/* The day's queue                                                           */
/* ------------------------------------------------------------------------ */

/**
 * Lay a set of items out so that consecutive ones come from different units.
 *
 * Section 8: interleave across units, do not block by unit, mixed retrieval is
 * the point. Round-robin over the unit buckets, taking each time from the
 * bucket with the most left. That keeps a unit with six items from clumping at
 * the end once the smaller units have run dry, which a plain rotation does.
 *
 * The result is not shuffled. Two adjacent items share a unit only when no
 * other unit has anything left to give.
 */
function interleaveByUnit(items, unitOf) {
  const buckets = new Map();
  for (const item of items) {
    const unit = unitOf(item) ?? '';
    if (!buckets.has(unit)) buckets.set(unit, []);
    buckets.get(unit).push(item);
  }

  const out = [];
  let previousUnit = null;

  while (out.length < items.length) {
    const candidates = [...buckets.entries()].filter(([, list]) => list.length > 0);
    if (candidates.length === 0) break;

    /* Prefer the fullest bucket that is not the one just used. Ties break on
     * the unit name so the sequence is the same on every call. */
    const sorted = candidates.sort((a, b) => (b[1].length - a[1].length) || a[0].localeCompare(b[0]));
    const pick = sorted.find(([unit]) => unit !== previousUnit) ?? sorted[0];

    out.push(pick[1].shift());
    previousUnit = pick[0];
  }

  return out;
}

/**
 * Assemble one session's queue.
 *
 *   `anchors`         the state's anchor branch.
 *   `newCandidates`   anchor ids not yet introduced, in the sequence the
 *                     content wants them taught.
 *   `size`            how many items the session wants.
 *   `now`             the session's time.
 *   `unitOf`          anchor id to unit id. Anchor ids read `unit.anchor`, so
 *                     the default splits on the first full stop.
 *   `unitStatusOf`    anchor id to that unit's status, for the fallback queue.
 *
 * Returns a frozen `{ items, dueCount, newCount, fillerCount }`. Each item is
 * `{ anchorId, unitId, source }` where source is `due`, `new`, or `filler`, so
 * the session screen can show the split without recounting and the deferred
 * diagnostic knows which anchors were review rather than first contact.
 */
export function buildSession({
  anchors = {},
  newCandidates = [],
  size = 10,
  now,
  unitOf = (anchorId) => String(anchorId).split('.')[0],
  unitStatusOf = () => 'done',
} = {}) {
  const when = requireDate(now, 'the session time');
  if (!isRealNumber(size) || size < 0) throw new Error(`a session size must be a number of items, found ${describe(size)}`);

  const wanted = Math.floor(size);
  if (wanted === 0) {
    return Object.freeze({ items: Object.freeze([]), dueCount: 0, newCount: 0, fillerCount: 0 });
  }

  /* Section 8: cap any single session at 60% new material. The floor means a
   * three item session takes one new anchor rather than two, which is the
   * right side to round on: the cap is a ceiling on new content, not a target
   * to hit. */
  const newAllowance = Math.floor(wanted * NEW_MATERIAL_MAX);

  const due = selectDue(anchors, { now: when, limit: wanted });
  const introduced = new Set(Object.keys(anchors));

  /* Due review takes as much of the session as it can, and new material takes
   * what is left up to its own cap. A learner returning after a fortnight sees
   * review, not fresh anchors on top of a backlog. */
  const newRoom = Math.max(0, Math.min(newAllowance, wanted - due.length));
  const fresh = newCandidates.filter((id) => !introduced.has(id)).slice(0, newRoom);

  /* Whatever is still short comes from anchors already marked done, least
   * recently tested first. Section 8 is explicit that an empty due queue is
   * filled this way rather than by rushing new content, which is why this runs
   * after the new material cap has already been applied. */
  const shortfall = Math.max(0, wanted - due.length - fresh.length);
  const filler = shortfall === 0 ? [] : selectLeastRecentlyTested(anchors, {
    unitStatusOf,
    limit: shortfall,
    exclude: [...due, ...fresh],
  });

  const tagged = [
    ...due.map((anchorId) => ({ anchorId, source: 'due' })),
    ...fresh.map((anchorId) => ({ anchorId, source: 'new' })),
    ...filler.map((anchorId) => ({ anchorId, source: 'filler' })),
  ].map((item) => ({ ...item, unitId: unitOf(item.anchorId) ?? '' }));

  const items = interleaveByUnit(tagged, (item) => item.unitId).map((item) => Object.freeze(item));

  return Object.freeze({
    items: Object.freeze(items),
    dueCount: due.length,
    newCount: fresh.length,
    fillerCount: filler.length,
  });
}
