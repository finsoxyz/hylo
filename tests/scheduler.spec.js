// Unit tests for the scheduler.
//
// js/scheduler.js is pure: no DOM, no storage, no imports. So these run in
// Node inside the Playwright runner rather than in a page, which keeps them in
// the same `npm run check` step as the browser specs with no second runner and
// no change to package.json. Same arrangement as tests/estimator.spec.js.
//
// What is being pinned down here is BUILD.md section 8, and above all the two
// places it warns about: the grade coefficient, whose lapse boundary has to
// fall outside the `close` band, and the deviation from canonical SM-2 that
// makes the second interval 3 days rather than 6.
//
// Every test passes an explicit `now`. Nothing here reads the wall clock.
//
// Dev only. Never referenced by the site.

import { expect, test } from '@playwright/test';
import { CLOSE_MAX, ON_TARGET_MAX } from '../js/estimator.js';
import {
  EASE_FLOOR,
  EASE_START,
  FIRST_INTERVAL,
  GRADE_COEFFICIENT,
  GRADE_MAX,
  LAPSE_EASE_DROP,
  LAPSE_GRADE,
  NEW_MATERIAL_MAX,
  SECOND_INTERVAL,
  buildSession,
  daysOverdue,
  errorForGrade,
  gradeForError,
  isDue,
  isLapse,
  reviewAnchor,
  selectDue,
  selectLeastRecentlyTested,
  updateEase,
} from '../js/scheduler.js';

const NOW = new Date('2026-08-25T09:00:00.000Z');

/** A date `days` from NOW, as the ISO string an anchor record holds. */
function fromNow(days) {
  return new Date(NOW.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}

/** Drive one anchor through a run of answers, all at the same grade. */
function repeat(anchor, grade, times, now = NOW) {
  let current = anchor;
  const reports = [];
  for (let i = 0; i < times; i += 1) {
    const result = reviewAnchor(current, { grade, now });
    current = result.anchor;
    reports.push(result.report);
  }
  return { anchor: current, reports };
}

test.describe('gradeForError, the mapping in BUILD.md section 8', () => {
  test('a perfect answer grades 5 and the clamp holds at both ends', () => {
    expect(gradeForError(0)).toBe(GRADE_MAX);
    expect(gradeForError(errorForGrade(0))).toBe(0);
    // Far past the bottom of the scale. The clamp, not a negative grade.
    expect(gradeForError(4)).toBe(0);
  });

  test('the grade falls linearly at the stated coefficient', () => {
    expect(gradeForError(0.1)).toBeCloseTo(5 - 0.1 * GRADE_COEFFICIENT, 12);
    expect(gradeForError(0.25)).toBeCloseTo(5 - 0.25 * GRADE_COEFFICIENT, 12);
    expect(GRADE_COEFFICIENT).toBe(12);
  });

  test('the grade stays continuous rather than rounding to a whole number', () => {
    // The estimator measures the miss far more finely than a sixth of the
    // scale, and rounding here would throw that away.
    const grade = gradeForError(0.05);
    expect(Number.isInteger(grade)).toBe(false);
    expect(grade).toBeCloseTo(4.4, 12);
  });

  test('an unusable error is refused rather than scored', () => {
    expect(() => gradeForError(-0.1)).toThrow(/cannot be negative/);
    expect(() => gradeForError(Number.NaN)).toThrow(/must be a number/);
    expect(() => gradeForError('0.1')).toThrow(/must be a number/);
    expect(() => gradeForError(undefined)).toThrow(/must be a number/);
  });
});

test.describe('the lapse boundary, which section 8 records as a real bug', () => {
  test('the boundary falls outside the close band, which is the whole point of 12', () => {
    // At a coefficient of 12 the q = 3 boundary sits at an error of 1/6. At 18
    // it would sit at 0.111, inside `close`, and a learner reliably within 15%
    // would be reset to a one day interval forever. Assert the relationship,
    // not the bare number: the number is only correct because of this.
    const boundary = errorForGrade(LAPSE_GRADE);
    expect(boundary).toBeCloseTo(1 / 6, 12);
    expect(boundary).toBeGreaterThan(CLOSE_MAX * 0.7);
    expect(boundary).toBeGreaterThan(ON_TARGET_MAX);
    expect(boundary).toBeLessThan(CLOSE_MAX);

    // The bad coefficient, shown failing the same test.
    expect((GRADE_MAX - LAPSE_GRADE) / 18).toBeLessThan(CLOSE_MAX * 0.7);
  });

  test('a learner reliably inside the close band never lapses', () => {
    // The failure section 8 describes: 15% out, over and over, must not reset.
    const err = Math.log(1.15);
    expect(err).toBeLessThan(CLOSE_MAX);
    expect(isLapse(gradeForError(err))).toBe(false);
  });

  test('a grade of exactly 3 passes, and a hair under it lapses', () => {
    expect(isLapse(LAPSE_GRADE)).toBe(false);
    // Not Number.EPSILON: that is the gap at 1, and subtracting it from 3
    // rounds straight back to 3. This is a real step below the boundary.
    expect(isLapse(LAPSE_GRADE - 1e-12)).toBe(true);
    expect(gradeForError(errorForGrade(LAPSE_GRADE))).toBeCloseTo(LAPSE_GRADE, 12);
  });

  test('the boundary holds through reviewAnchor, not just through the grade', () => {
    const atBoundary = reviewAnchor({}, { grade: LAPSE_GRADE, now: NOW });
    expect(atBoundary.report.lapsed).toBe(false);

    const under = reviewAnchor({}, { grade: LAPSE_GRADE - 0.01, now: NOW });
    expect(under.report.lapsed).toBe(true);
  });
});

test.describe('updateEase, the standard SM-2 update', () => {
  test('the polynomial is the SM-2 one', () => {
    expect(updateEase(2.5, 5)).toBeCloseTo(2.6, 12);
    expect(updateEase(2.5, 4)).toBeCloseTo(2.5, 12);
    expect(updateEase(2.5, 3)).toBeCloseTo(2.36, 12);
  });

  test('the floor is 1.3 and nothing gets under it', () => {
    expect(updateEase(1.3, 3)).toBe(EASE_FLOOR);
    expect(updateEase(1.31, 0)).toBe(EASE_FLOOR);
  });
});

test.describe('reviewAnchor, one anchor moved by one answer', () => {
  test('a first encounter starts at the opening ease and a one day gap', () => {
    const { anchor, report } = reviewAnchor({}, { grade: 5, now: NOW });
    expect(report.easeBefore).toBe(EASE_START);
    expect(anchor.reps).toBe(1);
    expect(anchor.lapses).toBe(0);
    expect(anchor.intervalDays).toBe(FIRST_INTERVAL);
    expect(anchor.dueAt).toBe(fromNow(1));
    expect(anchor.lastReviewedAt).toBe(NOW.toISOString());
    expect(anchor.introducedAt).toBe(NOW.toISOString());
  });

  test('the interval climbs 1, 3, then interval times ease', () => {
    // Section 8 deviates from canonical SM-2 here: 1, 3, not 1, 6.
    const first = reviewAnchor({}, { grade: 5, now: NOW });
    expect(first.anchor.intervalDays).toBe(1);

    const second = reviewAnchor(first.anchor, { grade: 5, now: NOW });
    expect(second.anchor.intervalDays).toBe(SECOND_INTERVAL);
    expect(second.anchor.intervalDays).toBe(3);
    expect(second.anchor.intervalDays).not.toBe(6);

    // Ease after two perfect answers is 2.7, so 3 * 2.7 rounds to 8.
    const third = reviewAnchor(second.anchor, { grade: 5, now: NOW });
    expect(third.anchor.ease).toBeCloseTo(2.8, 12);
    expect(third.anchor.intervalDays).toBe(8);

    // Then 8 * 2.9 rounds to 23.
    const fourth = reviewAnchor(third.anchor, { grade: 5, now: NOW });
    expect(fourth.anchor.intervalDays).toBe(23);
  });

  test('the multiplication uses the ease this answer just produced', () => {
    const settled = { ease: 2.0, intervalDays: 10, reps: 4, lapses: 0 };
    const { anchor } = reviewAnchor(settled, { grade: 4, now: NOW });
    // A grade of 4 holds the ease at 2.0, so the next gap is 20 days.
    expect(anchor.ease).toBeCloseTo(2.0, 12);
    expect(anchor.intervalDays).toBe(20);
  });

  test('an interval never rounds down to nothing', () => {
    const brittle = { ease: EASE_FLOOR, intervalDays: 1, reps: 3, lapses: 4 };
    const { anchor } = reviewAnchor(brittle, { grade: 3, now: NOW });
    expect(anchor.intervalDays).toBeGreaterThanOrEqual(1);
  });

  test('the due date is the interval out from the time given', () => {
    const { anchor } = reviewAnchor({ ease: 2.5, intervalDays: 3, reps: 2 }, { grade: 5, now: NOW });
    expect(anchor.intervalDays).toBe(8);
    expect(anchor.dueAt).toBe(fromNow(8));
  });

  test('an error can be handed in instead of a grade', () => {
    const fromErr = reviewAnchor({}, { err: 0.05, now: NOW });
    const fromGrade = reviewAnchor({}, { grade: gradeForError(0.05), now: NOW });
    expect(fromErr.anchor).toEqual(fromGrade.anchor);
  });

  test('unusable input is refused', () => {
    expect(() => reviewAnchor({}, { now: NOW })).toThrow(/either a log ratio error or a grade/);
    expect(() => reviewAnchor({}, { err: 0.1, grade: 4, now: NOW })).toThrow(/not both/);
    expect(() => reviewAnchor({}, { grade: 4 })).toThrow(/must be a date/);
    expect(() => reviewAnchor({}, { grade: 9, now: NOW })).toThrow(/between 0 and 5/);
    expect(() => reviewAnchor({}, { grade: -1, now: NOW })).toThrow(/between 0 and 5/);
  });

  test('the record handed in is not mutated', () => {
    const before = { ease: 2.5, intervalDays: 6, reps: 3, lapses: 0, imperialShown: true };
    const snapshot = JSON.stringify(before);
    reviewAnchor(before, { grade: 5, now: NOW });
    expect(JSON.stringify(before)).toBe(snapshot);
  });

  test('fields the scheduler does not own are carried across untouched', () => {
    // imperialShown is sticky and belongs to the estimator's rule. Losing it
    // here would hand an anchor a second reveal, which section 3 rule 2 forbids.
    const { anchor } = reviewAnchor({ imperialShown: true }, { grade: 5, now: NOW });
    expect(anchor.imperialShown).toBe(true);
  });
});

test.describe('the reset on a lapse', () => {
  test('a lapse puts the interval back to one day and the count back to zero', () => {
    const settled = { ease: 2.5, intervalDays: 30, reps: 6, lapses: 1 };
    const { anchor, report } = reviewAnchor(settled, { grade: 1, now: NOW });

    expect(report.lapsed).toBe(true);
    expect(anchor.intervalDays).toBe(FIRST_INTERVAL);
    expect(anchor.reps).toBe(0);
    expect(anchor.lapses).toBe(2);
    expect(anchor.dueAt).toBe(fromNow(1));
  });

  test('a lapse costs exactly the drop section 8 names, not the SM-2 polynomial', () => {
    const { anchor } = reviewAnchor({ ease: 2.5, intervalDays: 30, reps: 6 }, { grade: 0, now: NOW });
    expect(anchor.ease).toBeCloseTo(2.5 - LAPSE_EASE_DROP, 12);
    // Canonical SM-2 would take 0.54 at a grade of zero. It does not apply here.
    expect(anchor.ease).not.toBeCloseTo(2.5 - 0.54, 6);
  });

  test('the ease floor holds however many times an anchor is missed', () => {
    const { anchor } = repeat({}, 0, 20);
    expect(anchor.ease).toBe(EASE_FLOOR);
    expect(anchor.lapses).toBe(20);
    expect(anchor.intervalDays).toBe(FIRST_INTERVAL);
  });

  test('after a lapse the anchor climbs 1, 3 again rather than resuming', () => {
    const settled = { ease: 2.5, intervalDays: 30, reps: 6, lapses: 0 };
    const lapsed = reviewAnchor(settled, { grade: 2, now: NOW }).anchor;

    const back = repeat(lapsed, 5, 2).anchor;
    expect(back.reps).toBe(2);
    expect(back.intervalDays).toBe(SECOND_INTERVAL);
    expect(back.intervalDays).not.toBe(30);
  });

  test('a lapse keeps the ease it has earned, minus the drop', () => {
    // The learner has not lost everything they knew about the anchor, only the
    // schedule that assumed they had it.
    const strong = repeat({}, 5, 4).anchor;
    expect(strong.ease).toBeGreaterThan(EASE_START);
    const lapsed = reviewAnchor(strong, { grade: 0, now: NOW }).anchor;
    expect(lapsed.ease).toBeCloseTo(strong.ease - LAPSE_EASE_DROP, 12);
  });
});

test.describe('what is due', () => {
  test('an anchor never answered is due, not stranded', () => {
    expect(isDue({}, NOW)).toBe(true);
    expect(isDue({ dueAt: null }, NOW)).toBe(true);
  });

  test('an unreadable due date fails towards asking, which costs one question', () => {
    expect(isDue({ dueAt: 'not a date' }, NOW)).toBe(true);
  });

  test('a due date in the past is due, one in the future is not', () => {
    expect(isDue({ dueAt: fromNow(-1) }, NOW)).toBe(true);
    expect(isDue({ dueAt: NOW.toISOString() }, NOW)).toBe(true);
    expect(isDue({ dueAt: fromNow(1) }, NOW)).toBe(false);
  });

  test('the most overdue anchor comes first, and ties are stable', () => {
    const anchors = {
      'length.sedan': { dueAt: fromNow(-1), reps: 2 },
      'mass.person': { dueAt: fromNow(-9), reps: 2 },
      'volume.can': { dueAt: fromNow(3), reps: 2 },
      'length.ceiling': { dueAt: fromNow(-1), reps: 2 },
    };
    expect(selectDue(anchors, { now: NOW })).toEqual([
      'mass.person',
      'length.ceiling',
      'length.sedan',
    ]);
  });

  test('anchors with no due date sort ahead of overdue ones and tie on id', () => {
    const anchors = {
      'volume.b': {},
      'length.a': { dueAt: fromNow(-40) },
      'mass.a': {},
    };
    expect(selectDue(anchors, { now: NOW })).toEqual(['mass.a', 'volume.b', 'length.a']);
    expect(daysOverdue({}, NOW)).toBe(Infinity);
  });

  test('the limit is respected', () => {
    const anchors = {
      'length.a': { dueAt: fromNow(-1) },
      'length.b': { dueAt: fromNow(-2) },
      'length.c': { dueAt: fromNow(-3) },
    };
    expect(selectDue(anchors, { now: NOW, limit: 2 })).toEqual(['length.c', 'length.b']);
  });
});

test.describe('the least recently tested fallback', () => {
  const anchors = {
    'length.a': { reps: 3, lastReviewedAt: fromNow(-2) },
    'length.b': { reps: 3, lastReviewedAt: fromNow(-30) },
    'mass.a': { reps: 3, lastReviewedAt: fromNow(-9) },
    'mass.new': { reps: 0 },
  };

  test('the anchor waiting longest comes first', () => {
    expect(selectLeastRecentlyTested(anchors, {})).toEqual(['length.b', 'mass.a', 'length.a']);
  });

  test('an anchor never answered is not a review item', () => {
    expect(selectLeastRecentlyTested(anchors, {})).not.toContain('mass.new');
  });

  test('only units marked done qualify', () => {
    const statusOf = (id) => (id.startsWith('length.') ? 'done' : 'learning');
    expect(selectLeastRecentlyTested(anchors, { unitStatusOf: statusOf })).toEqual(['length.b', 'length.a']);
  });

  test('an anchor with no recorded review date has waited longest', () => {
    const withGap = { ...anchors, 'volume.old': { reps: 4 } };
    expect(selectLeastRecentlyTested(withGap, {})[0]).toBe('volume.old');
  });

  test('the exclusions are honoured', () => {
    expect(selectLeastRecentlyTested(anchors, { exclude: ['length.b'] })).toEqual(['mass.a', 'length.a']);
  });
});

test.describe('buildSession', () => {
  /** `count` anchors per unit, every one of them due. */
  function dueAnchors(unit, count, offset = 1) {
    const out = {};
    for (let i = 0; i < count; i += 1) {
      out[`${unit}.a${i}`] = { dueAt: fromNow(-(offset + i)), reps: 2, lastReviewedAt: fromNow(-10) };
    }
    return out;
  }

  test('new material never takes more than 60% of a session', () => {
    const session = buildSession({
      anchors: {},
      newCandidates: ['length.n1', 'mass.n2', 'volume.n3', 'speed.n4', 'area.n5', 'length.n6', 'mass.n7'],
      size: 10,
      now: NOW,
    });
    expect(session.newCount).toBe(Math.floor(10 * NEW_MATERIAL_MAX));
    expect(session.newCount).toBe(6);
    expect(session.newCount / 10).toBeLessThanOrEqual(NEW_MATERIAL_MAX);
  });

  test('the cap rounds down, because it is a ceiling and not a target', () => {
    const session = buildSession({
      anchors: {},
      newCandidates: ['length.n1', 'mass.n2', 'volume.n3'],
      size: 3,
      now: NOW,
    });
    expect(session.newCount).toBe(1);
  });

  test('a backlog of review is not topped with fresh anchors', () => {
    const session = buildSession({
      anchors: dueAnchors('length', 12),
      newCandidates: ['mass.n1', 'volume.n2'],
      size: 8,
      now: NOW,
    });
    expect(session.dueCount).toBe(8);
    expect(session.newCount).toBe(0);
    expect(session.items).toHaveLength(8);
  });

  test('an empty due queue is filled with done anchors, not with more new content', () => {
    const rested = {
      'length.a': { dueAt: fromNow(5), reps: 4, lastReviewedAt: fromNow(-20) },
      'mass.a': { dueAt: fromNow(5), reps: 4, lastReviewedAt: fromNow(-30) },
      'volume.a': { dueAt: fromNow(5), reps: 4, lastReviewedAt: fromNow(-40) },
    };
    const session = buildSession({
      anchors: rested,
      newCandidates: ['speed.n1', 'area.n2', 'speed.n3', 'area.n4'],
      size: 5,
      now: NOW,
    });

    expect(session.dueCount).toBe(0);
    // The cap still binds. Five items allows three new, which is the 60% line
    // exactly, and the remaining two come from the done anchors rather than
    // from the two new candidates still waiting.
    expect(session.newCount).toBe(3);
    expect(session.newCount / 5).toBeLessThanOrEqual(NEW_MATERIAL_MAX);
    expect(session.fillerCount).toBe(2);
    expect(session.items).toHaveLength(5);
    // The oldest two done anchors, not the newest.
    const filler = session.items.filter((item) => item.source === 'filler').map((item) => item.anchorId);
    expect(filler.sort()).toEqual(['mass.a', 'volume.a']);
  });

  test('the split is reported so the session screen does not recount', () => {
    const session = buildSession({
      anchors: dueAnchors('length', 2),
      newCandidates: ['mass.n1', 'volume.n2'],
      size: 6,
      now: NOW,
    });
    const counted = session.items.reduce((tally, item) => {
      tally[item.source] = (tally[item.source] ?? 0) + 1;
      return tally;
    }, {});
    expect(counted.due).toBe(session.dueCount);
    expect(counted.new).toBe(session.newCount);
  });

  test('an anchor already introduced is never offered as new', () => {
    const session = buildSession({
      anchors: { 'length.a0': { dueAt: fromNow(5), reps: 1, lastReviewedAt: fromNow(-1) } },
      newCandidates: ['length.a0', 'mass.n1'],
      size: 4,
      now: NOW,
    });
    const fresh = session.items.filter((item) => item.source === 'new').map((item) => item.anchorId);
    expect(fresh).not.toContain('length.a0');
    expect(fresh).toContain('mass.n1');
  });

  test('the queue is interleaved across units, not blocked by unit', () => {
    const session = buildSession({
      anchors: { ...dueAnchors('length', 3), ...dueAnchors('mass', 2, 20) },
      newCandidates: [],
      size: 5,
      now: NOW,
    });

    expect(session.items).toHaveLength(5);
    const units = session.items.map((item) => item.unitId);
    // Three length and two mass lay out with no two neighbours alike.
    for (let i = 1; i < units.length; i += 1) {
      expect(units[i]).not.toBe(units[i - 1]);
    }
  });

  test('a unit does not clump at the end once the smaller ones run dry', () => {
    const session = buildSession({
      anchors: { ...dueAnchors('length', 6), ...dueAnchors('mass', 2, 30), ...dueAnchors('volume', 2, 40) },
      newCandidates: [],
      size: 10,
      now: NOW,
    });
    const units = session.items.map((item) => item.unitId);
    const tail = units.slice(-4);
    // A plain rotation leaves the last four all length. Taking from the
    // fullest bucket each time spreads them instead.
    expect(new Set(tail).size).toBeGreaterThan(1);
  });

  test('two neighbours share a unit only when nothing else can be given', () => {
    const session = buildSession({
      anchors: dueAnchors('length', 4),
      newCandidates: [],
      size: 4,
      now: NOW,
    });
    expect(session.items.map((item) => item.unitId)).toEqual(['length', 'length', 'length', 'length']);
  });

  test('new material is interleaved with review rather than following it', () => {
    const session = buildSession({
      anchors: dueAnchors('length', 2),
      newCandidates: ['mass.n1', 'mass.n2'],
      size: 4,
      now: NOW,
    });
    const sources = session.items.map((item) => item.source);
    expect(sources.indexOf('new')).toBeLessThan(sources.lastIndexOf('due'));
  });

  test('the unit of an anchor is read from its id by default', () => {
    const session = buildSession({
      anchors: dueAnchors('pressure-atmos', 1),
      newCandidates: [],
      size: 1,
      now: NOW,
    });
    expect(session.items[0].unitId).toBe('pressure-atmos');
    expect(session.items[0].anchorId).toBe('pressure-atmos.a0');
  });

  test('a session with nothing to give degrades rather than throwing', () => {
    const session = buildSession({ anchors: {}, newCandidates: [], size: 8, now: NOW });
    expect(session.items).toEqual([]);
    expect(session.dueCount).toBe(0);
    expect(session.newCount).toBe(0);
    expect(session.fillerCount).toBe(0);
  });

  test('a session of no items is allowed and empty', () => {
    expect(buildSession({ size: 0, now: NOW }).items).toEqual([]);
  });

  test('the result is frozen, so a screen cannot edit the queue underneath itself', () => {
    const session = buildSession({
      anchors: dueAnchors('length', 2),
      newCandidates: [],
      size: 2,
      now: NOW,
    });
    expect(Object.isFrozen(session)).toBe(true);
    expect(Object.isFrozen(session.items)).toBe(true);
    expect(Object.isFrozen(session.items[0])).toBe(true);
  });

  test('an unusable size or time is refused', () => {
    expect(() => buildSession({ size: 10 })).toThrow(/must be a date/);
    expect(() => buildSession({ size: -1, now: NOW })).toThrow(/number of items/);
    expect(() => buildSession({ size: Number.NaN, now: NOW })).toThrow(/number of items/);
  });
});

test.describe('the scheduler and the estimator agree at the seam', () => {
  test('an on target answer never lapses and a badly off one always does', () => {
    // The estimator's own bands, run through the mapping this module owns.
    expect(isLapse(gradeForError(ON_TARGET_MAX - 0.001))).toBe(false);
    expect(isLapse(gradeForError(CLOSE_MAX + 0.001))).toBe(true);
  });

  test('a temperature error works through the same mapping with no special case', () => {
    // The estimator rescales an interval scale miss onto the log ratio axis for
    // exactly this reason, so a degrees miss needs nothing extra here.
    const twoDegrees = ON_TARGET_MAX;
    expect(isLapse(gradeForError(twoDegrees))).toBe(false);
  });
});
