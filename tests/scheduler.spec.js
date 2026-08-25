// Unit tests for the scheduler.
//
// js/scheduler.js is pure, so like the estimator tests these run in Node
// inside the Playwright runner rather than in a page. Same reasoning: one
// `npm run check` step, no second runner, no change to package.json.
//
// What is pinned down here is BUILD.md section 8: where the lapse boundary
// falls, the interval ladder this course uses instead of the canonical one,
// the ease floor, the 60% cap on new material, and the rule that a block is
// interleaved across units rather than blocked by unit.
//
// Dev only. Never referenced by the site.

import { expect, test } from '@playwright/test';
import {
  BLOCK_MAX,
  FIRST_INTERVALS,
  GRADE_COEFFICIENT,
  LAPSE_GRADE,
  MIN_EASE,
  NEW_MATERIAL_CAP,
  START_EASE,
  buildBlock,
  buildWarmUp,
  dueAnchorIds,
  gradeFor,
  isLapse,
  newAnchorState,
  reviewAnchor,
  staleAnchorIds,
} from '../js/scheduler.js';

const NOW = new Date('2026-08-25T09:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;

function daysBetween(from, to) {
  return (Date.parse(to) - from.getTime()) / DAY_MS;
}

function at(days) {
  return new Date(NOW.getTime() + days * DAY_MS).toISOString();
}

test.describe('gradeFor, the error to grade mapping', () => {
  test('the coefficient is the one BUILD.md section 8 states', () => {
    expect(GRADE_COEFFICIENT).toBe(12);
  });

  test('a perfect answer grades 5 and a hopeless one grades 0 rather than going negative', () => {
    expect(gradeFor(0)).toBe(5);
    expect(gradeFor(3)).toBe(0);
  });

  test('the lapse boundary falls at a miss of about 18%, not inside the close band', () => {
    const boundary = (5 - LAPSE_GRADE) / GRADE_COEFFICIENT;
    expect(boundary).toBeCloseTo(0.1667, 4);

    // A learner reliably within 15% keeps their schedule. This is the property
    // the coefficient exists to protect.
    const fifteenPercent = Math.abs(Math.log(1.15));
    expect(isLapse(gradeFor(fifteenPercent))).toBe(false);

    // At 18 the boundary would land at 0.111 and the same learner would lapse.
    expect(5 - fifteenPercent * 18).toBeLessThan(LAPSE_GRADE);
  });

  test('an error either side of the boundary lands either side of the lapse', () => {
    expect(isLapse(gradeFor(0.16))).toBe(false);
    expect(isLapse(gradeFor(0.18))).toBe(true);
  });

  test('a grade needs a real number', () => {
    expect(() => gradeFor(Number.NaN)).toThrow();
    expect(() => gradeFor('0.1')).toThrow();
  });
});

test.describe('reviewAnchor, the SM-2 update', () => {
  test('a fresh anchor starts due, unpractised, and with no reveal used', () => {
    const anchor = newAnchorState(NOW);
    expect(anchor.ease).toBe(START_EASE);
    expect(anchor.reps).toBe(0);
    expect(anchor.lapses).toBe(0);
    expect(anchor.imperialShown).toBe(false);
    expect(dueAnchorIds({ 'length.ceiling': anchor }, NOW)).toEqual(['length.ceiling']);
  });

  test('the interval ladder is 1, then 3, then interval times ease', () => {
    expect(FIRST_INTERVALS).toEqual([1, 3]);

    const first = reviewAnchor(newAnchorState(NOW), 5, NOW);
    expect(first.intervalDays).toBe(1);
    expect(daysBetween(NOW, first.dueAt)).toBe(1);

    const second = reviewAnchor(first, 5, NOW);
    expect(second.intervalDays).toBe(3);

    const third = reviewAnchor(second, 5, NOW);
    expect(third.intervalDays).toBe(Math.round(3 * third.ease));
    expect(third.intervalDays).toBeGreaterThan(3);
  });

  test('a good answer raises the ease and a mediocre one lowers it', () => {
    const rising = reviewAnchor(newAnchorState(NOW), 5, NOW);
    expect(rising.ease).toBeGreaterThan(START_EASE);

    const falling = reviewAnchor(newAnchorState(NOW), 3, NOW);
    expect(falling.ease).toBeLessThan(START_EASE);
  });

  test('the ease never falls below the floor, however many times it is missed', () => {
    let anchor = newAnchorState(NOW);
    for (let round = 0; round < 40; round += 1) {
      anchor = reviewAnchor(anchor, 0, NOW);
    }
    expect(anchor.ease).toBe(MIN_EASE);
    expect(anchor.lapses).toBe(40);
  });

  test('a lapse resets the interval to one day and drops the ease by 0.2', () => {
    const practised = reviewAnchor(reviewAnchor(reviewAnchor(newAnchorState(NOW), 5, NOW), 5, NOW), 5, NOW);
    expect(practised.intervalDays).toBeGreaterThan(3);

    const lapsed = reviewAnchor(practised, 2, NOW);
    expect(lapsed.intervalDays).toBe(1);
    expect(lapsed.ease).toBeCloseTo(practised.ease - 0.2, 10);
    expect(lapsed.lapses).toBe(1);

    // The ladder starts again rather than jumping back to where it was.
    const recovering = reviewAnchor(lapsed, 5, NOW);
    expect(recovering.intervalDays).toBe(3);
  });

  test('the record handed in is never mutated', () => {
    const anchor = newAnchorState(NOW);
    const snapshot = JSON.stringify(anchor);
    reviewAnchor(anchor, 5, NOW);
    expect(JSON.stringify(anchor)).toBe(snapshot);
  });

  test('a reveal already used stays used', () => {
    const shown = { ...newAnchorState(NOW), imperialShown: true };
    expect(reviewAnchor(shown, 5, NOW).imperialShown).toBe(true);
  });
});

test.describe('reading the queue', () => {
  const anchors = {
    'length.ceiling': { dueAt: at(-2), lastTestedAt: at(-9) },
    'length.sedan': { dueAt: at(-1), lastTestedAt: at(-3) },
    'temperature.fridge': { dueAt: at(4), lastTestedAt: at(-1) },
  };

  test('due anchors come back soonest first, and nothing in the future comes back', () => {
    expect(dueAnchorIds(anchors, NOW)).toEqual(['length.ceiling', 'length.sedan']);
  });

  test('the stale list runs least recently tested first', () => {
    expect(staleAnchorIds(anchors)).toEqual(['length.ceiling', 'length.sedan', 'temperature.fridge']);
  });
});

// A small pool: three units, four drills each, one anchor per drill.
function pool() {
  const out = [];
  for (const unitId of ['length', 'temperature', 'altitude']) {
    for (let n = 1; n <= 4; n += 1) {
      out.push({ id: `${unitId}.d${n}`, unitId, anchorId: `${unitId}.a${n}` });
    }
  }
  return out;
}

test.describe('buildBlock', () => {
  test('a first run fills the block even though everything in it is new', () => {
    const block = buildBlock({ drills: pool(), anchors: {}, now: NOW, size: BLOCK_MAX });
    expect(block).toHaveLength(BLOCK_MAX);
    expect(new Set(block.map((item) => item.id)).size).toBe(BLOCK_MAX);
  });

  test('new material is capped once there is review to do', () => {
    const anchors = {};
    for (const unitId of ['length', 'temperature', 'altitude']) {
      for (let n = 1; n <= 3; n += 1) {
        anchors[`${unitId}.a${n}`] = { dueAt: at(-1), lastTestedAt: at(-5) };
      }
    }

    const size = 10;
    const block = buildBlock({ drills: pool(), anchors, now: NOW, size });
    const fresh = block.filter((item) => !(item.anchorId in anchors));

    expect(block).toHaveLength(size);
    expect(fresh.length).toBeLessThanOrEqual(Math.floor(size * NEW_MATERIAL_CAP));
  });

  test('due review is taken before anything else', () => {
    const anchors = { 'altitude.a4': { dueAt: at(-3), lastTestedAt: at(-10) } };
    const block = buildBlock({ drills: pool(), anchors, now: NOW, size: 4 });
    expect(block.map((item) => item.id)).toContain('altitude.d4');
  });

  test('an empty due queue falls back to the least recently tested rather than to new content', () => {
    const anchors = {};
    for (const unitId of ['length', 'temperature', 'altitude']) {
      for (let n = 1; n <= 4; n += 1) {
        // Nothing is due. The oldest test is length.a4.
        anchors[`${unitId}.a${n}`] = { dueAt: at(10), lastTestedAt: at(unitId === 'length' && n === 4 ? -30 : -2) };
      }
    }

    const block = buildBlock({ drills: pool(), anchors, now: NOW, size: 3 });
    expect(block.map((item) => item.id)).toContain('length.d4');
  });

  test('the block is interleaved across units, not blocked by unit', () => {
    const block = buildBlock({ drills: pool(), anchors: {}, now: NOW, size: 9 });
    const units = block.map((item) => item.unitId);

    let repeats = 0;
    for (let i = 1; i < units.length; i += 1) {
      if (units[i] === units[i - 1]) repeats += 1;
    }
    expect(repeats).toBe(0);
    expect(new Set(units).size).toBe(3);
  });

  test('a block never runs longer than the pool it draws from', () => {
    const block = buildBlock({ drills: pool().slice(0, 5), anchors: {}, now: NOW, size: BLOCK_MAX });
    expect(block).toHaveLength(5);
  });
});

test.describe('buildWarmUp', () => {
  test('the warm up carries due anchors only and stops at three', () => {
    const anchors = {
      'length.a1': { dueAt: at(-1) },
      'length.a2': { dueAt: at(-1) },
      'temperature.a1': { dueAt: at(-1) },
      'temperature.a2': { dueAt: at(-1) },
      'altitude.a1': { dueAt: at(5) },
    };

    const warmUp = buildWarmUp({ drills: pool(), anchors, now: NOW, size: 3 });
    expect(warmUp).toHaveLength(3);
    for (const item of warmUp) {
      expect(Object.keys(anchors)).toContain(item.anchorId);
      expect(item.anchorId).not.toBe('altitude.a1');
    }
  });

  test('a first run has nothing due, so there is no warm up', () => {
    expect(buildWarmUp({ drills: pool(), anchors: {}, now: NOW })).toEqual([]);
  });
});
