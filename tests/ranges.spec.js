// Tests for the chip set the estimate control dials on.
//
// `js/ranges.js` builds a chip set per unit from the span of its drill answers.
// Until the core tier was written, only three units had drills and two of them
// were lengths, so the decade chip path was barely exercised. Mass, volume,
// speed and area all take it, and both defects below were found by writing
// those units rather than by reading the module.
//
// What is pinned down here:
//
//   1. a chip is labelled on the rung of the ladder that keeps its own numbers
//      readable, so a mass unit offers "10 to 100 kg" and not "10000 to
//      100000 g"
//   2. `toBase` still returns base units after that relabelling, which is what
//      the scoring in js/estimator.js divides against
//   3. a span wider than the chip budget keeps its top rather than its bottom,
//      so the largest answer in a unit is always reachable
//   4. a symbol that is not on the decimal ladder is left alone, because
//      prefixing a squared symbol scales by the square and "km/h" is one token
//      rather than a prefix on an hour
//
// The first half runs in Node inside the Playwright runner, the way
// tests/estimator.spec.js does, because none of it touches the DOM. The second
// half walks a real mass drill in a page, because the arithmetic being right
// and the control being usable are two different claims.
//
// Dev only. Never referenced by the site.

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

import { parseUnit, rangesFor, toBaseUnit } from '../js/ranges.js';
import { STATE_KEY } from '../js/store.js';

const INDEX = fileURLToPath(new URL('../index.html', import.meta.url));

/** The span a unit's drills produce, in base units, as js/content.js works it out. */
function spanOf(answers) {
  const bases = answers.map(({ value, unit }) => toBaseUnit(value, unit));
  return {
    unitSymbol: parseUnit(answers[0].unit).base,
    low: Math.min(...bases),
    high: Math.max(...bases),
  };
}

test.describe('chip sets', () => {
  test('a mass span is labelled in grams and kilograms, not in grams throughout', () => {
    const chips = rangesFor(spanOf([
      { value: 190, unit: 'g' },
      { value: 120, unit: 'kg' },
    ]));

    const labels = chips.map((chip) => chip.label);
    expect(labels).toContain('1 to 10 kg');
    expect(labels).toContain('10 to 100 kg');
    // The failure this replaced: every chip written on the base symbol.
    expect(labels).not.toContain('10000 to 100000 g');
  });

  test('relabelling a chip does not move the value it reports', () => {
    const chips = rangesFor(spanOf([
      { value: 190, unit: 'g' },
      { value: 120, unit: 'kg' },
    ]));

    // Whatever symbol a chip is written in, toBase answers in the family's base
    // unit, which is what js/render/session.js divides by answerFactor. Each
    // chip covers one decade, so its own span in base units is a factor of ten
    // however it happens to be labelled.
    for (const chip of chips) {
      expect(chip.toBase(chip.max) / chip.toBase(chip.min)).toBeCloseTo(10);
    }

    const kilos = chips.find((chip) => chip.label === '1 to 10 kg');
    expect(kilos.unit).toBe('kg');
    expect(kilos.toBase(1)).toBe(1000);
    expect(kilos.toBase(10)).toBe(10000);

    const grams = chips.find((chip) => chip.unit === 'g');
    expect(grams.toBase(500)).toBe(500);
  });

  test('a volume span lands on millilitres and litres', () => {
    const chips = rangesFor(spanOf([
      { value: 250, unit: 'mL' },
      { value: 50, unit: 'L' },
    ]));

    const labels = chips.map((chip) => chip.label);
    expect(labels).toContain('100 to 1000 mL');
    expect(labels).toContain('10 to 100 L');

    const millilitres = chips.find((chip) => chip.unit === 'mL');
    expect(millilitres.toBase(500)).toBeCloseTo(0.5);
  });

  test('a span wider than the chip budget keeps its top, so the largest answer is reachable', () => {
    // An area unit running from a mattress to a supermarket floor. The bug this
    // replaced trimmed from the top: the highest chip reached 1000 and a
    // 4000 m² answer could not be dialled at all.
    const chips = rangesFor({ unitSymbol: 'm²', low: 1.9, high: 4000 });
    const highest = chips.at(-1);

    expect(highest.max).toBeGreaterThanOrEqual(4000);
    expect(chips.length).toBeLessThanOrEqual(4);

    // And the smallest answer still has a chip that contains it.
    const lowest = chips[0];
    expect(lowest.min).toBeLessThanOrEqual(1.9);
  });

  test('every answer in a span has a chip that contains it', () => {
    const cases = [
      { answers: [{ value: 190, unit: 'g' }, { value: 1.6, unit: 'kg' }, { value: 120, unit: 'kg' }] },
      { answers: [{ value: 250, unit: 'mL' }, { value: 5, unit: 'L' }, { value: 50, unit: 'L' }] },
      { answers: [{ value: 9, unit: 'km/h' }, { value: 120, unit: 'km/h' }, { value: 300, unit: 'km/h' }] },
    ];

    for (const { answers } of cases) {
      const chips = rangesFor(spanOf(answers));
      for (const answer of answers) {
        const base = toBaseUnit(answer.value, answer.unit);
        const found = chips.some((chip) => chip.toBase(chip.min) <= base && base <= chip.toBase(chip.max));
        expect(found, `${answer.value} ${answer.unit} has no chip`).toBe(true);
      }
    }
  });

  test('a symbol off the decimal ladder keeps its own name', () => {
    // Prefixing a squared symbol would scale by the square, and "km/h" is one
    // token rather than a prefix on an hour. Both stay as written.
    for (const chip of rangesFor({ unitSymbol: 'm²', low: 10, high: 10000 })) {
      expect(chip.unit).toBe('m²');
      expect(chip.toBase(chip.min)).toBe(chip.min);
    }
    for (const chip of rangesFor({ unitSymbol: 'km/h', low: 9, high: 300 })) {
      expect(chip.unit).toBe('km/h');
      expect(chip.toBase(chip.min)).toBe(chip.min);
    }
  });

  test('the named length chips are untouched', () => {
    const chips = rangesFor({ unitSymbol: 'm', low: 2.44, high: 5000 });
    expect(chips.map((chip) => chip.label)).toEqual(['cm', '1 to 10 m', '10 to 100 m', 'km']);
  });
});

test.describe('a mass drill in a page', () => {
  test.skip(!existsSync(INDEX), 'index.html does not exist yet');

  test('the mass sandbox dials in kilograms and scores against the written answer', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.addInitScript((key) => window.localStorage.removeItem(key), STATE_KEY);
    await page.goto('./#/unit/mass');

    const block = page.locator('[data-testid="exploration"][data-explorer="sandbox"]');
    await block.locator('[data-testid="exploration-open"]').click();
    await expect(block.locator('[data-testid="sandbox-question"]')).toContainText(/\w/);

    // The chips are written on the rung that keeps the numbers readable.
    const chips = block.locator('[data-testid="range-chip"]');
    await expect(chips.filter({ hasText: 'kg' }).first()).toBeVisible();

    await chips.first().click();
    const dial = block.locator('[data-testid="value-dial"]');
    await dial.focus();
    await page.keyboard.press('ArrowRight');

    await block.locator('[data-testid="sandbox-submit"]').click();

    // The feedback names the learner's value and the true one, in metric, with
    // a symbol from the mass family rather than from whatever the chip said.
    const feedback = block.locator('[data-testid="sandbox-feedback"]');
    await expect(feedback).toBeVisible();
    await expect(feedback).toContainText('You said');
    await expect(feedback).toContainText(/\d\s?(g|kg)\b/);

    expect(errors).toEqual([]);
  });
});
