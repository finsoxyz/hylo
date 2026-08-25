/* The scheduler.
 *
 * BUILD.md section 8. SM-2, modified in three places for a course that grades
 * on a continuous error rather than on a button press.
 *
 * Like `estimator.js` this module is pure. It imports nothing, reads no
 * storage, and touches no DOM. It takes an anchor record and a grade and hands
 * back a new anchor record; the session flow decides what to write.
 *
 * Three things live here.
 *
 *   1. `gradeFor`, the log ratio error mapped onto the 0 to 5 quality grade.
 *   2. `reviewAnchor`, the SM-2 update with the interval ladder this course
 *      uses instead of the canonical one.
 *   3. `buildBlock`, which assembles a drill block: due review first, new
 *      material capped, interleaved across units.
 */

/* ------------------------------------------------------------------------ */
/* Grading                                                                   */
/* ------------------------------------------------------------------------ */

/* BUILD.md section 8: q = clamp(5 - err * 12, 0, 5). The coefficient is
 * load-bearing.
 *
 * At 12 the lapse boundary, q < 3, sits at an error of 2/12, which is a miss
 * of about 18%. A learner who is reliably within 15% therefore keeps their
 * schedule. At 18 the boundary would fall at 0.111, a miss of under 12%, and
 * the same learner would be reset to a one day interval forever and never
 * advance. That was a real bug in an earlier draft of the spec. Do not
 * raise it. */
export const GRADE_COEFFICIENT = 12;

/* Below this the answer counts as a lapse. Standard SM-2. */
export const LAPSE_GRADE = 3;

/* SM-2's floor. An anchor that keeps being missed still comes back on a
 * schedule rather than every single session forever. */
export const MIN_EASE = 1.3;

/* The ease an anchor starts at, before any answer has moved it. */
export const START_EASE = 2.5;

/* What a lapse takes off the ease factor. */
export const LAPSE_EASE_DROP = 0.2;

/* The interval ladder, in days. BUILD.md section 8: 1, 3, then interval times
 * ease. Canonical SM-2 uses 1, 6. Estimation calibration behaves more like a
 * motor skill than like recall of a fact, and six days is too long a first gap
 * for an anchor the learner has physically measured once. */
export const FIRST_INTERVALS = [1, 3];

const DAY_MS = 24 * 60 * 60 * 1000;

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

function isRealNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * The 0 to 5 quality grade for one drill error.
 * `err` is the log ratio error from `estimator.js`, on the same axis for the
 * interval scale units, so temperature needs no special case here.
 */
export function gradeFor(err) {
  if (!isRealNumber(err)) throw new Error('a grade needs a numeric error');
  return clamp(5 - err * GRADE_COEFFICIENT, 0, 5);
}

/** Whether a grade counts as a lapse. */
export function isLapse(grade) {
  return grade < LAPSE_GRADE;
}

/* ------------------------------------------------------------------------ */
/* The anchor record                                                         */
/* ------------------------------------------------------------------------ */

/** A fresh anchor record, for the first time an anchor is seen. */
export function newAnchorState(now = new Date()) {
  return {
    introducedAt: now.toISOString(),
    ease: START_EASE,
    intervalDays: 0,
    dueAt: now.toISOString(),
    reps: 0,
    lapses: 0,
    imperialShown: false,
  };
}

/* Standard SM-2 ease update. The grade runs 0 to 5 and the shape of the curve
 * is unchanged from the original; only the input is continuous rather than a
 * button press. */
function nextEase(ease, grade) {
  const miss = 5 - grade;
  return Math.max(MIN_EASE, ease + (0.1 - miss * (0.08 + miss * 0.02)));
}

function nextInterval(reps, intervalDays, ease) {
  if (reps < FIRST_INTERVALS.length) return FIRST_INTERVALS[reps];
  return Math.max(1, Math.round(intervalDays * ease));
}

/**
 * Apply one answer to one anchor.
 *
 * Returns a new record and never mutates the one it is given, so the caller
 * hands the result straight to `store.update`. `lastTestedAt` sits beside the
 * section 5 sketch rather than inside it: the empty due queue has to fall back
 * to the least recently tested anchors, and nothing else in the record can
 * answer that question once an interval has been recomputed.
 */
export function reviewAnchor(anchorState, grade, now = new Date()) {
  if (!isRealNumber(grade)) throw new Error('reviewing an anchor needs a numeric grade');

  const current = anchorState ?? newAnchorState(now);
  const ease = isRealNumber(current.ease) ? current.ease : START_EASE;
  const reps = isRealNumber(current.reps) ? current.reps : 0;
  const lapses = isRealNumber(current.lapses) ? current.lapses : 0;
  const intervalDays = isRealNumber(current.intervalDays) ? current.intervalDays : 0;

  const lapsed = isLapse(grade);

  /* A lapse resets the interval to one day and drops the ease. BUILD.md
   * section 8. The repetition count goes back to the start of the ladder with
   * it, so the next success climbs 1 then 3 again rather than jumping straight
   * back to where the anchor was before it was missed. */
  const updatedEase = lapsed ? Math.max(MIN_EASE, ease - LAPSE_EASE_DROP) : nextEase(ease, grade);
  const updatedReps = lapsed ? 1 : reps + 1;
  const updatedInterval = lapsed ? FIRST_INTERVALS[0] : nextInterval(reps, intervalDays, updatedEase);

  return {
    ...current,
    introducedAt: current.introducedAt ?? now.toISOString(),
    ease: updatedEase,
    intervalDays: updatedInterval,
    dueAt: new Date(now.getTime() + updatedInterval * DAY_MS).toISOString(),
    reps: updatedReps,
    lapses: lapsed ? lapses + 1 : lapses,
    lastTestedAt: now.toISOString(),
    imperialShown: current.imperialShown === true,
  };
}

/* ------------------------------------------------------------------------ */
/* Reading the queue                                                         */
/* ------------------------------------------------------------------------ */

function timeOf(value, fallback) {
  const parsed = Date.parse(value ?? '');
  return Number.isNaN(parsed) ? fallback : parsed;
}

/**
 * Every anchor whose `dueAt` has passed, soonest first.
 * `anchors` is the state's anchor branch, keyed by fully qualified anchor id.
 */
export function dueAnchorIds(anchors = {}, now = new Date()) {
  const at = now.getTime();
  return Object.entries(anchors)
    .filter(([, record]) => timeOf(record?.dueAt, Infinity) <= at)
    .sort((a, b) => timeOf(a[1]?.dueAt, 0) - timeOf(b[1]?.dueAt, 0))
    .map(([id]) => id);
}

/**
 * Anchors already seen, least recently tested first.
 * This is the fallback when the due queue is empty: BUILD.md section 8 says
 * fill with the least recently tested rather than rushing new content.
 */
export function staleAnchorIds(anchors = {}) {
  return Object.entries(anchors)
    .sort((a, b) => timeOf(a[1]?.lastTestedAt, 0) - timeOf(b[1]?.lastTestedAt, 0))
    .map(([id]) => id);
}

/* ------------------------------------------------------------------------ */
/* Assembling a block                                                        */
/* ------------------------------------------------------------------------ */

/* BUILD.md section 8. No more than 60% of a session is new material. */
export const NEW_MATERIAL_CAP = 0.6;

/* BUILD.md section 9. The drill block runs 8 to 12 items. */
export const BLOCK_MIN = 8;
export const BLOCK_MAX = 12;

/* Round robin by unit, so no two neighbours come from the same unit while any
 * other unit still has something to give. BUILD.md section 8 is explicit that
 * blocking by unit defeats the point: mixed retrieval is the skill. */
function interleave(items) {
  const byUnit = new Map();
  for (const item of items) {
    const key = item.unitId ?? '';
    if (!byUnit.has(key)) byUnit.set(key, []);
    byUnit.get(key).push(item);
  }

  const lanes = [...byUnit.values()];
  const out = [];
  let placed = true;
  while (placed) {
    placed = false;
    for (const lane of lanes) {
      const next = lane.shift();
      if (next === undefined) continue;
      out.push(next);
      placed = true;
    }
  }
  return out;
}

function anchorIdsOf(drill) {
  return Array.isArray(drill?.anchorIds) ? drill.anchorIds : [drill?.anchorId].filter(Boolean);
}

/**
 * Assemble one drill block.
 *
 * `drills` is the flat list of every available drill item, each carrying at
 * least `{ id, unitId, anchorId }`. `anchors` is the state's anchor branch.
 *
 * Due review comes first and new material is capped, so a learner returning
 * after a gap gets their backlog rather than a pile of new anchors on top of
 * it. Everything is interleaved across units at the end.
 */
export function buildBlock({ drills = [], anchors = {}, now = new Date(), size = BLOCK_MAX } = {}) {
  const target = clamp(Math.round(size), 1, Math.max(1, drills.length));
  const due = new Set(dueAnchorIds(anchors, now));
  const seen = new Set(Object.keys(anchors));

  const isNew = (drill) => anchorIdsOf(drill).every((id) => !seen.has(id));
  const isDue = (drill) => anchorIdsOf(drill).some((id) => due.has(id));

  /* The candidate pools are interleaved before anything is taken from them,
   * not only afterwards. Taking the first seven new items in file order would
   * empty one unit before touching the next, and the mixing at the end can
   * only shuffle what it was given. */
  const dueDrills = interleave(drills.filter((drill) => isDue(drill)));
  const newDrills = interleave(drills.filter((drill) => isNew(drill)));
  const restDrills = drills.filter((drill) => !isDue(drill) && !isNew(drill));

  /* The cap is on new material, so it is read against the block being built
   * rather than against what happens to be available. */
  const newAllowance = Math.floor(target * NEW_MATERIAL_CAP);

  const chosen = [];
  const taken = new Set();

  /* Due review first, then new material up to its allowance, then the least
   * recently tested of what is left. */
  for (const drill of dueDrills) {
    if (chosen.length >= target) break;
    if (taken.has(drill.id)) continue;
    taken.add(drill.id);
    chosen.push(drill);
  }

  let newTaken = 0;
  for (const drill of newDrills) {
    if (chosen.length >= target || newTaken >= newAllowance) break;
    if (taken.has(drill.id)) continue;
    taken.add(drill.id);
    chosen.push(drill);
    newTaken += 1;
  }

  if (chosen.length < target) {
    const staleFirst = staleAnchorIds(anchors);
    const rank = new Map(staleFirst.map((id, index) => [id, index]));
    const rankOf = (drill) => Math.min(...anchorIdsOf(drill).map((id) => rank.get(id) ?? Infinity), Infinity);
    const remainder = [...restDrills].sort((a, b) => rankOf(a) - rankOf(b));
    for (const drill of remainder) {
      if (chosen.length >= target) break;
      if (taken.has(drill.id)) continue;
      taken.add(drill.id);
      chosen.push(drill);
    }
  }

  /* Still short, which happens on a first run where the new allowance is
   * smaller than the block and there is nothing else to draw on. Fill from the
   * new material rather than hand back a block of four. The cap is a shape
   * rule for a course in progress, not a reason to run an empty session. */
  if (chosen.length < target) {
    for (const drill of newDrills) {
      if (chosen.length >= target) break;
      if (taken.has(drill.id)) continue;
      taken.add(drill.id);
      chosen.push(drill);
    }
  }

  return interleave(chosen);
}

/**
 * The warm up: due anchors only, no new material. BUILD.md section 9 puts
 * three of them at the top of the session.
 */
export function buildWarmUp({ drills = [], anchors = {}, now = new Date(), size = 3 } = {}) {
  const due = new Set(dueAnchorIds(anchors, now));
  const items = drills.filter((drill) => anchorIdsOf(drill).some((id) => due.has(id)));
  return interleave(items).slice(0, Math.max(0, size));
}
