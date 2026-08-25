// Unit tests for the estimation engine.
//
// js/estimator.js is pure: no DOM, no storage, no imports. So these run in
// Node inside the Playwright runner rather than in a page, which keeps them in
// the same `npm run check` step as the browser specs with no second runner and
// no change to package.json.
//
// What is being pinned down here is the product rules, not the arithmetic:
// where the three score tiers begin and end, what happens to input that cannot
// be scored, and the four conditions that decide whether a diagnostic is
// queued at all (BUILD.md section 7, steps 3 to 5).
//
// Dev only. Never referenced by the site.

import { expect, test } from '@playwright/test';
import { findImperialTokens } from '../tools/patterns.mjs';
import {
  CLOSE_MAX,
  DONE_MEAN_MAX,
  DONE_MIN_SESSIONS,
  ON_TARGET_MAX,
  ROLLING_WINDOW,
  TIER,
  tierForError,
  createDrillBlock,
  formatValue,
  intervalRuleFor,
  isUnitDone,
  recordDrillScore,
  scoreEstimate,
} from '../js/estimator.js';

/** A guess that lands exactly `err` away from `actual` on the log axis. */
function guessAtError(actual, err, direction = 'over') {
  return actual * Math.exp(direction === 'over' ? err : -err);
}

function score(guess, actual, extra = {}) {
  return scoreEstimate({ guess, actual, unit: 'm', ...extra });
}

test.describe('scoreEstimate, the log ratio bounds', () => {
  test('the thresholds are the ones BUILD.md section 7 states', () => {
    expect(ON_TARGET_MAX).toBe(0.10);
    expect(CLOSE_MAX).toBe(0.22);
  });

  test('an exact answer scores zero, not float noise', () => {
    const result = score(4.8, 4.8);
    expect(result.valid).toBe(true);
    expect(result.err).toBe(0);
    expect(Object.is(result.err, -0)).toBe(false);
    expect(result.tier).toBe(TIER.onTarget);
    expect(result.direction).toBe('exact');
    expect(result.percentOff).toBe(0);
    expect(result.magnitudeOut).toBe(0);
  });

  test('a value reached by a division that does not land exactly still scores zero', () => {
    // 0.1 + 0.2 is the classic case: 0.30000000000000004 against 0.3.
    const result = score(0.1 + 0.2, 0.3);
    expect(result.err).toBe(0);
    expect(result.tier).toBe(TIER.onTarget);
  });

  test('the threshold itself belongs to the harder tier', () => {
    // Read against the error directly, because no guess can be constructed
    // that round trips through exp and log to land on 0.22 exactly.
    expect(tierForError(0)).toBe(TIER.onTarget);
    expect(tierForError(ON_TARGET_MAX - Number.EPSILON)).toBe(TIER.onTarget);
    expect(tierForError(ON_TARGET_MAX)).toBe(TIER.close);
    expect(tierForError(CLOSE_MAX - Number.EPSILON)).toBe(TIER.close);
    expect(tierForError(CLOSE_MAX)).toBe(TIER.off);
    expect(tierForError(12)).toBe(TIER.off);
  });

  test('a scored answer lands in the tier its error says, either side of both bounds', () => {
    const actual = 4;
    const cases = [
      { err: 0.0999, tier: TIER.onTarget },
      { err: ON_TARGET_MAX - 1e-6, tier: TIER.onTarget },
      { err: ON_TARGET_MAX + 1e-6, tier: TIER.close },
      { err: 0.2199, tier: TIER.close },
      { err: CLOSE_MAX - 1e-6, tier: TIER.close },
      { err: CLOSE_MAX + 1e-6, tier: TIER.off },
      { err: 2.3, tier: TIER.off },
    ];

    for (const { err, tier } of cases) {
      for (const direction of ['over', 'under']) {
        const result = score(guessAtError(actual, err, direction), actual);
        expect(result.err, `err ${err} ${direction}`).toBeCloseTo(err, 9);
        expect(result.tier, `err ${err} ${direction} should be ${tier}`).toBe(tier);
      }
    }
  });

  test('the close band reaches about a quarter out, which is what section 7 says it is', () => {
    // A guess 25% high sits just inside `off`, and one 10% high sits just
    // inside `on target`. These two are the bands stated in prose, and they
    // are the reason the bounds are 0.10 and 0.22 rather than round numbers.
    expect(score(1.25, 1).tier).toBe(TIER.off);
    expect(score(1.24, 1).tier).toBe(TIER.close);
    expect(score(1.1, 1).tier).toBe(TIER.onTarget);
    expect(score(1.11, 1).tier).toBe(TIER.close);
  });

  test('double and half score the same, which is the whole reason for log ratio', () => {
    const high = score(9.6, 4.8);
    const low = score(2.4, 4.8);
    expect(high.err).toBeCloseTo(low.err, 12);
    expect(high.tier).toBe(low.tier);
    expect(high.direction).toBe('over');
    expect(low.direction).toBe('under');
    // The percentage is where the asymmetry shows, and it is reported as the
    // plain fraction rather than derived from the log.
    expect(high.percentOff).toBe(100);
    expect(low.percentOff).toBe(50);
  });

  test('the percentage matches the worked case in BUILD.md section 7', () => {
    const result = score(3, 4.8);
    expect(result.percentOff).toBe(38);
    expect(result.direction).toBe('under');
    expect(result.tier).toBe(TIER.off);
  });

  test('the percentage rounds to a whole number in both directions', () => {
    expect(score(1.006, 1).percentOff).toBe(1);
    expect(score(1.004, 1).percentOff).toBe(0);
    expect(score(0.994, 1).percentOff).toBe(1);
    expect(score(1.6, 1).percentOff).toBe(60);
  });

  test('the same ratio scores the same at either end of the course', () => {
    // A centimetre and a dozen kilometres are six decades apart, and the same
    // proportional miss has to score the same at both.
    const tiny = score(0.0011, 0.001);
    const huge = score(11000, 10000);
    expect(tiny.err).toBeCloseTo(huge.err, 12);
    expect(tiny.tier).toBe(huge.tier);
    expect(tiny.tier).toBe(TIER.onTarget);
  });
});

test.describe('scoreEstimate, input it cannot use', () => {
  const rejected = [
    ['zero', 0],
    ['a negative value', -3],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['minus Infinity', Number.NEGATIVE_INFINITY],
    ['null', null],
    ['undefined', undefined],
    ['an empty string', ''],
    ['a numeric string', '4'],
    ['a boolean', true],
    ['an object', {}],
  ];

  for (const [label, value] of rejected) {
    test(`an estimate of ${label} is refused with a reason`, () => {
      const result = score(value, 4.8);
      expect(result.valid).toBe(false);
      expect(result.err).toBeNull();
      expect(result.tier).toBeNull();
      expect(typeof result.reason).toBe('string');
      expect(result.reason.length).toBeGreaterThan(0);
    });

    test(`a true value of ${label} is refused with a reason`, () => {
      const result = score(4.8, value);
      expect(result.valid).toBe(false);
      expect(typeof result.reason).toBe('string');
    });
  }

  test('no arguments at all is refused rather than thrown', () => {
    const result = scoreEstimate();
    expect(result.valid).toBe(false);
    expect(result.reason).toContain('not a number');
  });

  test('a unit mismatch is refused', () => {
    const result = scoreEstimate({ guess: 3, actual: 4.8, unit: 'm', guessUnit: 'km' });
    expect(result.valid).toBe(false);
    expect(result.reason).toContain('km');
  });

  test('a matching unit passes the check', () => {
    const result = scoreEstimate({ guess: 4.8, actual: 4.8, unit: 'm', guessUnit: 'm' });
    expect(result.valid).toBe(true);
  });

  test('a scored result cannot be edited after the fact', () => {
    const result = score(3, 4.8);
    expect(Object.isFrozen(result)).toBe(true);
  });
});

test.describe('scoreEstimate, range against value', () => {
  test('the right range with a wrong value is not a factor of ten miss', () => {
    const result = score(3, 4.8, { rangeId: 'm-small', expectedRangeId: 'm-small' });
    expect(result.rangeCorrect).toBe(true);
    expect(result.magnitudeOut).toBe(0);
  });

  test('a factor of ten out is reported as one whole factor', () => {
    const high = score(48, 4.8, { rangeId: 'm-large', expectedRangeId: 'm-small' });
    expect(high.rangeCorrect).toBe(false);
    expect(high.magnitudeOut).toBe(1);

    const low = score(0.48, 4.8, { rangeId: 'cm', expectedRangeId: 'm-small' });
    expect(low.magnitudeOut).toBe(-1);
  });

  test('the range verdict is empty when the caller does not supply both ranges', () => {
    expect(score(3, 4.8).rangeCorrect).toBeNull();
    expect(score(3, 4.8, { rangeId: 'm-small' }).rangeCorrect).toBeNull();
  });
});

test.describe('scoreEstimate on an interval scale', () => {
  test('temperature is the interval scale unit and metres are not', () => {
    expect(intervalRuleFor('°C')).not.toBeNull();
    expect(intervalRuleFor('m')).toBeNull();
  });

  test('zero and negative values score rather than failing', () => {
    for (const [guess, actual] of [[0, 1], [1, 0], [-5, -4], [0, 0], [-10, 2]]) {
      const result = scoreEstimate({ guess, actual, unit: '°C' });
      expect(result.valid, `${guess} against ${actual}`).toBe(true);
      expect(Number.isFinite(result.err)).toBe(true);
    }
  });

  test('the degree tolerances land on the right tier at their edges', () => {
    const actual = 28;
    const cases = [
      [0, TIER.onTarget],
      [1.99, TIER.onTarget],
      [2, TIER.close],
      [2.01, TIER.close],
      [3.99, TIER.close],
      [4, TIER.off],
      [12, TIER.off],
    ];

    for (const [diff, tier] of cases) {
      for (const sign of [1, -1]) {
        const result = scoreEstimate({ guess: actual + diff * sign, actual, unit: '°C' });
        expect(result.tier, `${diff} degrees out`).toBe(tier);
      }
    }
  });

  test('the error is on the same axis as the log ratio error', () => {
    const at2 = scoreEstimate({ guess: 30, actual: 28, unit: '°C' });
    const at4 = scoreEstimate({ guess: 32, actual: 28, unit: '°C' });
    expect(at2.err).toBeCloseTo(ON_TARGET_MAX, 12);
    expect(at4.err).toBeCloseTo(CLOSE_MAX, 12);

    // The step 5 scheduler grade, q = clamp(5 - err * 12, 0, 5). A 2 degree
    // miss must sit well above the lapse boundary and a 4 degree miss just
    // below the close edge, the same as their log ratio counterparts.
    const grade = (err) => Math.min(5, Math.max(0, 5 - err * 12));
    expect(grade(at2.err)).toBeGreaterThan(3);
    expect(grade(at4.err)).toBeGreaterThan(2);
    expect(grade(at4.err)).toBeLessThan(3);
  });

  test('an exact temperature scores zero and reports no percentage', () => {
    const result = scoreEstimate({ guess: 0, actual: 0, unit: '°C' });
    expect(result.err).toBe(0);
    expect(result.direction).toBe('exact');
    expect(result.percentOff).toBeNull();
    expect(result.magnitudeOut).toBeNull();
  });

  test('direction still reads over and under', () => {
    expect(scoreEstimate({ guess: 20, actual: 15, unit: '°C' }).direction).toBe('over');
    expect(scoreEstimate({ guess: -4, actual: 2, unit: '°C' }).direction).toBe('under');
  });
});

test.describe('formatValue', () => {
  test('decimals shrink as the value grows and trailing zeros go', () => {
    expect(formatValue(4.8, 'm')).toBe('4.8 m');
    expect(formatValue(4, 'm')).toBe('4 m');
    expect(formatValue(0.813, 'm')).toBe('0.81 m');
    expect(formatValue(42.195, 'km')).toBe('42.2 km');
    expect(formatValue(400, 'm')).toBe('400 m');
    expect(formatValue(-4, '°C')).toBe('-4 °C');
    expect(formatValue(2.4)).toBe('2.4');
  });
});

/* ------------------------------------------------------------------------ */
/* The drill block                                                           */
/* ------------------------------------------------------------------------ */

const ITEM = {
  drillId: 'length.d1',
  anchorId: 'length.ceiling',
  question: 'The longest wall of an ordinary bedroom, corner to corner.',
  references: [
    { label: 'ceiling', value: 2.4 },
    { label: 'sedan', value: 4.7 },
  ],
};

function offResult(overrides = {}) {
  return scoreEstimate({ guess: 3, actual: 4.8, unit: 'm', ...overrides });
}

test.describe('the deferred diagnostic queue', () => {
  test('an off answer queues one diagnostic, and it is not readable before the close', () => {
    const block = createDrillBlock({ unitId: 'length' });
    const outcome = block.record(ITEM, offResult());

    expect(outcome.queued).toBe(true);
    expect(outcome.withheld).toBeNull();
    // The record call hands back a verdict, never the panel content.
    expect(Object.keys(outcome).sort()).toEqual(['queued', 'withheld']);
    expect(block.count()).toBe(1);

    const closed = block.close();
    expect(closed.diagnostics).toHaveLength(1);
    expect(closed.anchorsToMark).toEqual(['length.ceiling']);
  });

  test('an on target or close answer never queues anything', () => {
    const block = createDrillBlock({ unitId: 'length' });
    block.record(ITEM, scoreEstimate({ guess: 4.8, actual: 4.8, unit: 'm' }));
    block.record(ITEM, scoreEstimate({ guess: guessAtError(4.8, 0.15), actual: 4.8, unit: 'm' }));

    const closed = block.close();
    expect(closed.diagnostics).toEqual([]);
    expect(closed.anchorsToMark).toEqual([]);
    expect(closed.scores).toHaveLength(2);
  });

  test('a second miss on the same anchor in one block does not queue twice', () => {
    const block = createDrillBlock({ unitId: 'length' });
    expect(block.record(ITEM, offResult()).queued).toBe(true);
    const second = block.record(ITEM, offResult({ guess: 12 }));

    expect(second.queued).toBe(false);
    expect(second.withheld).toContain('already has a diagnostic');
    expect(block.close().diagnostics).toHaveLength(1);
  });

  test('an anchor that has already had its reveal never queues again', () => {
    const block = createDrillBlock({
      unitId: 'length',
      anchors: { 'length.ceiling': { imperialShown: true } },
    });
    const outcome = block.record(ITEM, offResult());

    expect(outcome.queued).toBe(false);
    expect(outcome.withheld).toContain('already had its one reveal');
    expect(block.close().diagnostics).toEqual([]);
  });

  test('a unit marked done never queues, whatever the answer', () => {
    const block = createDrillBlock({ unitId: 'length', unitStatus: 'done' });
    for (const guess of [3, 0.3, 48, 120]) {
      const outcome = block.record(ITEM, offResult({ guess }));
      expect(outcome.queued).toBe(false);
      expect(outcome.withheld).toContain('switched off');
    }
    expect(block.close().diagnostics).toEqual([]);
    expect(block.close().anchorsToMark).toEqual([]);
  });

  test('an item with no anchor is scored but has nothing to mark', () => {
    const block = createDrillBlock({ unitId: 'length' });
    const outcome = block.record({ ...ITEM, anchorId: undefined }, offResult());
    expect(outcome.queued).toBe(false);
    expect(outcome.withheld).toContain('names no anchor');
    expect(block.count()).toBe(1);
  });

  test('two different anchors each get their own diagnostic', () => {
    const block = createDrillBlock({ unitId: 'length' });
    block.record(ITEM, offResult());
    block.record({ ...ITEM, drillId: 'length.d2', anchorId: 'length.sedan' }, offResult({ guess: 0.4 }));

    const closed = block.close();
    expect(closed.diagnostics).toHaveLength(2);
    expect(closed.anchorsToMark).toEqual(['length.ceiling', 'length.sedan']);
  });

  test('an unscored estimate cannot be recorded', () => {
    const block = createDrillBlock({ unitId: 'length' });
    expect(() => block.record(ITEM, scoreEstimate({ guess: 0, actual: 4.8, unit: 'm' }))).toThrow(/unscored/);
    expect(block.count()).toBe(0);
  });

  test('a closed block refuses another item', () => {
    const block = createDrillBlock({ unitId: 'length' });
    block.close();
    expect(() => block.record(ITEM, offResult())).toThrow(/closed/);
  });

  test('an empty block closes cleanly', () => {
    const closed = createDrillBlock({ unitId: 'length' }).close();
    expect(closed.scores).toEqual([]);
    expect(closed.meanErr).toBeNull();
    expect(closed.diagnostics).toEqual([]);
  });

  test('the mean error is the mean of the scores in the block', () => {
    const block = createDrillBlock({ unitId: 'length' });
    block.record(ITEM, scoreEstimate({ guess: guessAtError(4.8, 0.05), actual: 4.8, unit: 'm' }));
    block.record(ITEM, scoreEstimate({ guess: guessAtError(4.8, 0.15), actual: 4.8, unit: 'm' }));

    expect(block.close().meanErr).toBeCloseTo(0.10, 9);
  });
});

test.describe('the diagnostic itself', () => {
  test('it names the reasoning error, points at a strategy, and states no imperial figure', () => {
    const block = createDrillBlock({ unitId: 'length' });
    block.record(ITEM, offResult());
    const [diagnostic] = block.close().diagnostics;

    expect(diagnostic.kind).toBe('value');
    expect(diagnostic.strategy).toBe('chunking');
    expect(diagnostic.body).toContain('4.8 m');
    // The ceiling, not the sedan: a reference within a whisker of the answer
    // gives "about one of them", which teaches nothing.
    expect(diagnostic.body).toContain('ceiling');
    expect(diagnostic.body).toContain('about 2 of them');

    const text = `${diagnostic.title} ${diagnostic.body}`;
    const imperial = findImperialTokens(text);
    expect(imperial, `the panel must state no imperial figure, found: ${imperial.join(', ')}`).toEqual([]);
  });

  test('a factor of ten miss is diagnosed as a range mistake, not a value one', () => {
    const block = createDrillBlock({ unitId: 'length' });
    block.record(ITEM, offResult({ guess: 48, rangeId: 'm-large', expectedRangeId: 'm-small' }));
    const [diagnostic] = block.close().diagnostics;

    expect(diagnostic.kind).toBe('range');
    expect(diagnostic.strategy).toBe('bracketing');
    expect(findImperialTokens(`${diagnostic.title} ${diagnostic.body}`)).toEqual([]);
  });

  test('an item with no usable reference below the answer still says what to do', () => {
    const block = createDrillBlock({ unitId: 'length' });
    block.record({ ...ITEM, references: [{ label: 'sedan', value: 4.7 }] }, offResult({ guess: 1.2, actual: 2 }));
    const [diagnostic] = block.close().diagnostics;

    expect(diagnostic.body).toContain('reference nearest below');
    expect(findImperialTokens(diagnostic.body)).toEqual([]);
  });

  test('every diagnostic in a mixed block is imperial free', () => {
    const block = createDrillBlock({ unitId: 'temperature' });
    block.record(
      { drillId: 'temperature.d1', anchorId: 'temperature.pool', references: [{ label: 'room', value: 20 }] },
      scoreEstimate({ guess: 12, actual: 28, unit: '°C' }),
    );
    block.record(ITEM, offResult({ guess: 0.3 }));

    for (const diagnostic of block.close().diagnostics) {
      expect(findImperialTokens(`${diagnostic.title} ${diagnostic.body}`)).toEqual([]);
    }
  });
});

test.describe('immediate feedback', () => {
  test('it carries both values, the direction and the size, and no imperial', () => {
    const block = createDrillBlock({ unitId: 'length' });
    const feedback = block.immediateFeedback(offResult());

    expect(feedback.line).toBe('You said 3 m. It is 4.8 m. You were 38% under.');
    expect(feedback.tier).toBe(TIER.off);
    expect(findImperialTokens(feedback.line)).toEqual([]);
  });

  test('the segment is local to the two values only', () => {
    const block = createDrillBlock({ unitId: 'length' });
    const { segment } = block.immediateFeedback(offResult());

    expect(segment).toEqual({ guess: 3, actual: 4.8, unit: 'm', low: 3, high: 4.8 });
  });

  test('an exact answer says so rather than reporting nothing', () => {
    const block = createDrillBlock({ unitId: 'length' });
    const feedback = block.immediateFeedback(scoreEstimate({ guess: 4.8, actual: 4.8, unit: 'm' }));
    expect(feedback.line).toContain('That is the value.');
  });

  test('a temperature miss reports degrees rather than a percentage', () => {
    const block = createDrillBlock({ unitId: 'temperature' });
    const feedback = block.immediateFeedback(scoreEstimate({ guess: 22, actual: 28, unit: '°C' }));
    expect(feedback.line).toBe('You said 22 °C. It is 28 °C. You were 6 °C under.');
  });

  test('an unscored estimate has nothing to show', () => {
    const block = createDrillBlock({ unitId: 'length' });
    expect(() => block.immediateFeedback(scoreEstimate({ guess: -1, actual: 4.8, unit: 'm' }))).toThrow();
  });
});

/* ------------------------------------------------------------------------ */
/* The rolling window                                                        */
/* ------------------------------------------------------------------------ */

/** A unit state carrying `count` scores of `err`, spread over `sessions` days. */
function unitWith(count, err, sessions) {
  const rollingAccuracy = [];
  const rollingSessions = [];
  for (let i = 0; i < count; i += 1) {
    rollingAccuracy.push(err);
    rollingSessions.push(`2026-09-${String(1 + (sessions === 0 ? 0 : i % sessions)).padStart(2, '0')}`);
  }
  return { rollingAccuracy, rollingSessions };
}

test.describe('recordDrillScore', () => {
  test('it appends without mutating and trims to the window', () => {
    const unit = { rollingAccuracy: [0.2], rollingSessions: ['2026-09-01'] };
    const next = recordDrillScore(unit, { err: 0.05, sessionDate: '2026-09-02' });

    expect(unit.rollingAccuracy).toEqual([0.2]);
    expect(next.rollingAccuracy).toEqual([0.2, 0.05]);
    expect(next.rollingSessions).toEqual(['2026-09-01', '2026-09-02']);
  });

  test('a unit with no history starts one', () => {
    const next = recordDrillScore({}, { err: 0.05, sessionDate: '2026-09-02' });
    expect(next.rollingAccuracy).toEqual([0.05]);
  });

  test('the window holds the last twelve and no more', () => {
    let unit = {};
    for (let i = 0; i < 20; i += 1) {
      unit = recordDrillScore(unit, { err: i / 100, sessionDate: `2026-09-${String(i + 1).padStart(2, '0')}` });
    }
    expect(unit.rollingAccuracy).toHaveLength(ROLLING_WINDOW);
    expect(unit.rollingAccuracy[0]).toBeCloseTo(0.08, 12);
    expect(unit.rollingAccuracy.at(-1)).toBeCloseTo(0.19, 12);
    expect(unit.rollingSessions).toHaveLength(ROLLING_WINDOW);
  });

  test('a score that is not a number is refused', () => {
    for (const err of [Number.NaN, null, undefined, '0.1', Number.POSITIVE_INFINITY]) {
      expect(() => recordDrillScore({}, { err })).toThrow(/must be a number/);
    }
  });
});

test.describe('isUnitDone', () => {
  test('twelve good scores across three sessions is done', () => {
    const verdict = isUnitDone(unitWith(ROLLING_WINDOW, 0.08, DONE_MIN_SESSIONS));
    expect(verdict.done).toBe(true);
    expect(verdict.count).toBe(ROLLING_WINDOW);
    expect(verdict.sessions).toBe(DONE_MIN_SESSIONS);
  });

  test('the same scores across two sessions is not, because one session is not mastery', () => {
    const verdict = isUnitDone(unitWith(ROLLING_WINDOW, 0.08, 2));
    expect(verdict.done).toBe(false);
    expect(verdict.reason).toContain('separate sessions');
  });

  test('eleven scores is not enough, however good they are', () => {
    const verdict = isUnitDone(unitWith(ROLLING_WINDOW - 1, 0.01, 5));
    expect(verdict.done).toBe(false);
    expect(verdict.reason).toContain(`11 of ${ROLLING_WINDOW}`);
  });

  test('a mean of exactly 0.12 does not pass, the bound is strict', () => {
    const verdict = isUnitDone(unitWith(ROLLING_WINDOW, DONE_MEAN_MAX, 4));
    expect(verdict.mean).toBeCloseTo(DONE_MEAN_MAX, 12);
    expect(verdict.done).toBe(false);
    expect(verdict.reason).toContain('rolling mean');
  });

  test('a mean just under 0.12 passes', () => {
    const verdict = isUnitDone(unitWith(ROLLING_WINDOW, DONE_MEAN_MAX - 0.0001, 4));
    expect(verdict.done).toBe(true);
  });

  test('an untouched unit reports how far along it is rather than failing', () => {
    const verdict = isUnitDone({});
    expect(verdict.done).toBe(false);
    expect(verdict.count).toBe(0);
    expect(verdict.mean).toBeNull();
    expect(verdict.reason).toContain(`0 of ${ROLLING_WINDOW}`);
  });

  test('a history with no session dates cannot be done', () => {
    const verdict = isUnitDone({ rollingAccuracy: new Array(ROLLING_WINDOW).fill(0.05) });
    expect(verdict.done).toBe(false);
    expect(verdict.sessions).toBe(0);
  });

  test('a corrupt entry is ignored rather than poisoning the mean', () => {
    const unit = unitWith(ROLLING_WINDOW, 0.05, 4);
    unit.rollingAccuracy[3] = null;
    const verdict = isUnitDone(unit);
    expect(verdict.count).toBe(ROLLING_WINDOW - 1);
    expect(Number.isFinite(verdict.mean)).toBe(true);
    expect(verdict.done).toBe(false);
  });
});
