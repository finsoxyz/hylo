// Tests for the five interactive explorations.
//
// Two halves, following the two patterns already in this directory. The pure
// arithmetic of each module runs in Node inside the Playwright runner, the way
// tests/estimator.spec.js does, because none of it touches the DOM. The screen
// itself is walked in a page.
//
// What is being pinned down is the product rules rather than the drawing:
//   1. all five are reachable from a unit page (BUILD.md 14)
//   2. an exploration is closed until it is asked for, and announces that
//   3. every control is operable by keyboard alone (BUILD.md 14)
//   4. the sandbox writes nothing, ever (BUILD.md 6: no effect on scheduling)
//   5. no imperial figure appears in a core tier exploration (BUILD.md 3)
//   6. reduced motion is an instant state change, not a quicker one (BUILD.md 10)
//
// Dev only. Never referenced by the site.

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { findImperialTokens } from '../tools/patterns.mjs';

import { EXPLORER_IDS, EXPLORERS } from '../js/explore/index.js';
import {
  HIGH_POWER,
  LOW_POWER,
  STEPS,
  frameSpanFor,
  metresToPosition,
  positionToMetres,
  readScale,
  visibleObjects,
} from '../js/explore/scale-traveller.js';
import { HIGH, LOW, bandFor, fractionFor } from '../js/explore/temperature-scrubber.js';
import { RUNGS, exampleFor, ladderRows, plain } from '../js/explore/prefix-ladder.js';
import { chunk, conclusion, copiesNeeded } from '../js/explore/chunking-demonstrator.js';
import { nextQuestion } from '../js/explore/sandbox.js';
import { STATE_KEY } from '../js/store.js';

const INDEX = fileURLToPath(new URL('../index.html', import.meta.url));

const SEL = {
  panel: '[data-testid="unit-explorations"]',
  exploration: '[data-testid="exploration"]',
  open: '[data-testid="exploration-open"]',
  scale: '[data-testid="explore-scale-traveller"]',
  scaleSlider: '[data-testid="scale-slider"]',
  scaleObjects: '[data-testid="scale-objects"]',
  scrubber: '[data-testid="explore-temperature-scrubber"]',
  temperatureSlider: '[data-testid="temperature-slider"]',
  temperatureDetail: '[data-testid="temperature-detail"]',
  ladder: '[data-testid="explore-prefix-ladder"]',
  ladderRows: '[data-testid="ladder-rows"]',
  ladderExample: '[data-testid="ladder-example"]',
  ladderPrefix: '[data-testid="ladder-prefix"]',
  chunking: '[data-testid="explore-chunking-demonstrator"]',
  chunkLay: '[data-testid="chunk-lay"]',
  chunkAll: '[data-testid="chunk-all"]',
  chunkReset: '[data-testid="chunk-reset"]',
  chunkRunning: '[data-testid="chunking-running"]',
  chunkClose: '[data-testid="chunking-close"]',
  sandbox: '[data-testid="explore-sandbox"]',
  sandboxQuestion: '[data-testid="sandbox-question"]',
  sandboxSubmit: '[data-testid="sandbox-submit"]',
  sandboxNext: '[data-testid="sandbox-next"]',
  sandboxFeedback: '[data-testid="sandbox-feedback"]',
  rangeChip: '[data-testid="range-chip"]',
  valueDial: '[data-testid="value-dial"]',
  navToday: '[data-testid="nav-today"]',
};

/* ------------------------------------------------------------------------ */
/* The arithmetic, in Node                                                   */
/* ------------------------------------------------------------------------ */

test.describe('the registry', () => {
  test('holds the five BUILD.md section 6 names and nothing else', () => {
    expect(EXPLORER_IDS).toEqual([
      'scale-traveller',
      'temperature-scrubber',
      'prefix-ladder',
      'chunking-demonstrator',
      'sandbox',
    ]);
    for (const id of EXPLORER_IDS) {
      expect(typeof EXPLORERS[id].build).toBe('function');
    }
  });
});

test.describe('scale traveller', () => {
  test('the ends of the travel are a millimetre and a hundred kilometres', () => {
    expect(positionToMetres(0)).toBeCloseTo(10 ** LOW_POWER, 10);
    expect(positionToMetres(STEPS)).toBeCloseTo(10 ** HIGH_POWER, 5);
    expect(10 ** LOW_POWER).toBe(0.001);
    expect(10 ** HIGH_POWER).toBe(100000);
  });

  test('a position off either end is held at the end rather than extrapolated', () => {
    expect(positionToMetres(-50)).toBe(positionToMetres(0));
    expect(positionToMetres(STEPS + 50)).toBe(positionToMetres(STEPS));
    expect(metresToPosition(0)).toBe(0);
    expect(metresToPosition(-3)).toBe(0);
  });

  test('a size and its position are the same fact read two ways', () => {
    // The track has whole steps, so the round trip lands within half a step,
    // which is about 1.2% of the size rather than a fixed number of decimals.
    for (const metres of [0.001, 0.05, 1, 4.69, 400, 42195, 100000]) {
      const back = positionToMetres(metresToPosition(metres));
      expect(Math.abs(Math.log(back / metres))).toBeLessThan(0.012);
    }
  });

  test('only what fits in the frame is drawn, and the largest comes first', () => {
    const objects = [
      { label: 'pencil lead', metres: 0.0007 },
      { label: 'card', metres: 0.086 },
      { label: 'ceiling', metres: 2.4 },
      { label: 'sedan', metres: 4.69 },
      { label: 'field', metres: 91.44 },
    ];
    // The frame is three times the size being looked at, so at a sedan it runs
    // to about 14 m. The field is wider than that and off the sides; the
    // pencil lead is under a two hundredth of it and too thin to draw.
    expect(frameSpanFor(4.69)).toBeCloseTo(14.07, 6);
    const shown = visibleObjects(4.69, objects);
    expect(shown.map((object) => object.label)).toEqual(['sedan', 'ceiling', 'card']);
  });

  test('a size is written on the rung of the ladder a person would use', () => {
    expect(readScale(0.004)).toEqual({ number: '4', unit: 'mm' });
    expect(readScale(0.5)).toEqual({ number: '50', unit: 'cm' });
    expect(readScale(4.69)).toEqual({ number: '4.69', unit: 'm' });
    expect(readScale(42195)).toEqual({ number: '42.2', unit: 'km' });
  });
});

test.describe('temperature scrubber', () => {
  const bands = [
    { from: -10, to: 0, label: 'below freezing' },
    { from: 0, to: 10, label: 'cold' },
    { from: 10, to: 17, label: 'jacket' },
    { from: 17, to: 24, label: 'comfortable' },
  ];

  test('the travel covers the range BUILD.md section 6 names', () => {
    expect(LOW).toBe(-10);
    expect(HIGH).toBe(45);
  });

  test('a band holds its lower edge and gives up its upper one', () => {
    expect(bandFor(0, bands).label).toBe('cold');
    expect(bandFor(9.9, bands).label).toBe('cold');
    expect(bandFor(10, bands).label).toBe('jacket');
  });

  test('a value past either end lands in the end band rather than nowhere', () => {
    expect(bandFor(-40, bands).label).toBe('below freezing');
    expect(bandFor(200, bands).label).toBe('comfortable');
    expect(bandFor(20, [])).toBe(null);
  });

  test('the ends of the track are the ends of the range', () => {
    expect(fractionFor(-10)).toBe(0);
    expect(fractionFor(45)).toBe(1);
    expect(fractionFor(17.5)).toBeCloseTo(0.5, 6);
  });
});

test.describe('prefix ladder', () => {
  test('the quantity does not change as it moves down the ladder', () => {
    const rows = ladderRows({ base: 'm', prefix: 'k' });
    const bySymbol = Object.fromEntries(rows.map((row) => [row.symbol, row.value]));
    expect(bySymbol.km).toBe(1);
    expect(bySymbol.m).toBe(1000);
    expect(bySymbol.cm).toBeCloseTo(100000, 6);
    expect(bySymbol.mm).toBeCloseTo(1000000, 6);
    expect(rows.filter((row) => row.current)).toHaveLength(1);
  });

  test('the plain unit is a rung like any other', () => {
    const rows = ladderRows({ base: 'L', prefix: '' });
    expect(rows.find((row) => row.symbol === 'L').value).toBe(1);
    expect(rows.find((row) => row.symbol === 'mL').value).toBeCloseTo(1000, 6);
    expect(rows.find((row) => row.symbol === 'L').current).toBe(true);
  });

  test('an unknown prefix falls back to the plain unit rather than throwing', () => {
    const rows = ladderRows({ base: 'm', prefix: 'Q' });
    expect(rows.find((row) => row.symbol === 'm').current).toBe(true);
  });

  test('figures are written out in full, with no exponent', () => {
    expect(plain(1000000)).toBe('1000000');
    expect(plain(0.001)).toBe('0.001');
    expect(plain(1)).toBe('1');
    expect(plain(0)).toBe('0');
    expect(plain(0.000001)).not.toContain('e');
  });

  test('the rungs run from milli to kilo, the span the course uses', () => {
    expect(RUNGS.map((rung) => rung.symbol)).toEqual(['m', 'c', 'd', '', 'da', 'h', 'k']);
  });

  test('an example is found by its symbol, and a missing one is null', () => {
    const examples = [{ unit: 'km', text: 'a walk' }];
    expect(exampleFor('km', examples).text).toBe('a walk');
    expect(exampleFor('dam', examples)).toBe(null);
  });
});

test.describe('chunking demonstrator', () => {
  test('counting a ceiling along a field gives the count and what it is worth', () => {
    const maths = chunk(91.44, 2.4);
    expect(maths.whole).toBe(38);
    expect(maths.ratio).toBeCloseTo(38.1, 1);
    expect(copiesNeeded(91.44, 2.4)).toBe(39);
    expect(maths.approx).toBeCloseTo(91.2, 1);
  });

  test('an exact fit needs no extra copy', () => {
    expect(copiesNeeded(9.6, 2.4)).toBe(4);
    expect(chunk(9.6, 2.4).remainder).toBeCloseTo(0, 10);
  });

  test('a zero or missing anchor is answered rather than divided by', () => {
    expect(chunk(10, 0)).toEqual({ ratio: 0, whole: 0, remainder: 0, approx: 0 });
    expect(copiesNeeded(0, 2.4)).toBe(0);
  });

  test('the closing sentence names the anchor and the total, and no imperial', () => {
    const line = conclusion({
      count: 2,
      anchorLabel: 'ceiling',
      anchorValue: 2.4,
      unit: 'm',
      targetLabel: 'The room',
    });
    expect(line).toContain('2 of them');
    expect(line).toContain('4.8 m');
    expect(findImperialTokens(line)).toEqual([]);
  });
});

test.describe('sandbox', () => {
  test('a question is drawn, and the one just answered is not drawn twice', () => {
    const drills = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    for (let run = 0; run < 40; run += 1) {
      expect(nextQuestion(drills, 'b').id).not.toBe('b');
    }
    expect(nextQuestion([], null)).toBe(null);
    // A unit with one question repeats it rather than running out.
    expect(nextQuestion([{ id: 'only' }], 'only').id).toBe('only');
  });
});

/* ------------------------------------------------------------------------ */
/* The screen                                                                */
/* ------------------------------------------------------------------------ */

test.describe('the explorations on the unit page', () => {
  test.skip(!existsSync(INDEX), 'index.html does not exist yet');

  function watchErrors(page) {
    const errors = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console: ${message.text()}`);
    });
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
    return errors;
  }

  async function openUnit(page, unitId) {
    await page.goto(`./#/unit/${unitId}`);
    await expect(page.locator(SEL.panel)).toBeVisible();
  }

  async function openExploration(page, explorer) {
    const block = page.locator(`${SEL.exploration}[data-explorer="${explorer}"]`);
    await expect(block).toHaveCount(1);
    await block.locator(SEL.open).click();
    return block;
  }

  test('all five are reachable from a unit page', async ({ page }) => {
    const found = new Set();
    // The prefix ladder lives on the foundation sequence rather than on a
    // tier unit, which is its permanent home: the ladder is what the whole
    // foundation is about. BUILD.md 6, unit zero.
    for (const unitId of ['prefixes', 'length', 'temperature', 'altitude']) {
      await openUnit(page, unitId);
      for (const value of await page.locator(SEL.exploration).evaluateAll(
        (nodes) => nodes.map((node) => node.dataset.explorer),
      )) {
        found.add(value);
      }
    }
    expect([...found].sort()).toEqual([
      'chunking-demonstrator',
      'prefix-ladder',
      'sandbox',
      'scale-traveller',
      'temperature-scrubber',
    ]);
  });

  test('an exploration is closed until it is asked for, and says so', async ({ page }) => {
    await openUnit(page, 'length');
    const block = page.locator(`${SEL.exploration}[data-explorer="scale-traveller"]`);
    const open = block.locator(SEL.open);

    await expect(open).toHaveAttribute('aria-expanded', 'false');
    await expect(block.locator(SEL.scale)).toHaveCount(0);

    await open.click();
    await expect(open).toHaveAttribute('aria-expanded', 'true');
    await expect(block.locator(SEL.scale)).toBeVisible();
    // Focus lands inside the exploration rather than staying on the button.
    await expect(block.locator('.exploration__region')).toBeFocused();

    await open.click();
    await expect(open).toHaveAttribute('aria-expanded', 'false');
    await expect(block.locator(SEL.scale)).toBeHidden();
  });

  test('the scale traveller reads a size and names what is in frame', async ({ page }) => {
    const errors = watchErrors(page);
    await openUnit(page, 'length');
    const block = await openExploration(page, 'scale-traveller');

    const slider = block.locator(SEL.scaleSlider);
    await expect(slider).toHaveAttribute('aria-valuetext', /m|cm|mm|km/);

    await slider.focus();
    const before = await slider.getAttribute('aria-valuetext');
    // Shift and an arrow is the coarse step: a whole factor of ten.
    await page.keyboard.press('Shift+ArrowRight');
    const after = await slider.getAttribute('aria-valuetext');
    expect(after).not.toBe(before);

    await expect(block.locator(SEL.scaleObjects)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('the temperature scrubber moves a degree at a time and names the band', async ({ page }) => {
    await openUnit(page, 'temperature');
    const block = await openExploration(page, 'temperature-scrubber');

    const slider = block.locator(SEL.temperatureSlider);
    await slider.focus();
    await expect(slider).toHaveAttribute('aria-valuetext', /20 degrees/);

    await page.keyboard.press('ArrowRight');
    await expect(slider).toHaveAttribute('aria-valuetext', /21 degrees/);

    await page.keyboard.press('Shift+ArrowRight');
    await expect(slider).toHaveAttribute('aria-valuetext', /26 degrees/);

    const detail = block.locator(SEL.temperatureDetail);
    await expect(detail).toContainText(/\w/);
  });

  test('the prefix ladder writes one quantity at every step', async ({ page }) => {
    await openUnit(page, 'prefixes');
    const block = await openExploration(page, 'prefix-ladder');

    const rows = block.locator(`${SEL.ladderRows} li`);
    await expect(rows).toHaveCount(7);
    await expect(block.locator(`${SEL.ladderRows} li.is-current`)).toHaveCount(1);

    // The chips are arrow navigable, like every other chip group in the product.
    await block.locator(SEL.ladderPrefix).first().focus();
    await page.keyboard.press('End');
    await expect(block.locator(`${SEL.ladderRows} li.is-current`)).toContainText('km');
    await expect(block.locator(SEL.ladderExample)).toContainText(/\w/);
  });

  test('the chunking demonstrator counts copies and closes on a sentence', async ({ page }) => {
    await openUnit(page, 'length');
    const block = await openExploration(page, 'chunking-demonstrator');

    await expect(block.locator(SEL.chunkClose)).toHaveText('');
    await block.locator(SEL.chunkLay).click();
    await expect(block.locator(SEL.chunkRunning)).toContainText('one of them');

    await block.locator(SEL.chunkLay).click();
    await expect(block.locator(SEL.chunkRunning)).toContainText('2 of them');

    await block.locator(SEL.chunkReset).click();
    await expect(block.locator(SEL.chunkRunning)).toContainText('count how many');
  });

  test('the sandbox scores an answer and writes nothing at all', async ({ page }) => {
    await openUnit(page, 'length');
    const before = await page.evaluate((key) => localStorage.getItem(key), STATE_KEY);

    const block = await openExploration(page, 'sandbox');
    await expect(block.locator(SEL.sandboxQuestion)).toContainText(/\w/);

    await block.locator(SEL.rangeChip).first().click();
    const dial = block.locator(SEL.valueDial);
    await dial.focus();
    await page.keyboard.press('ArrowRight');
    await block.locator(SEL.sandboxSubmit).click();

    const feedback = block.locator(SEL.sandboxFeedback);
    await expect(feedback).toBeVisible();
    await expect(feedback).toContainText('You said');

    // BUILD.md section 6: unscored, and no effect on the scheduler. The state
    // is compared as written, so a rewrite with identical content would pass
    // and any change at all would not.
    const after = await page.evaluate((key) => localStorage.getItem(key), STATE_KEY);
    expect(after).toBe(before);

    // And no correction panel, because the sandbox never opens the queue.
    await expect(page.locator('[data-testid="diagnostic-panel"]')).toHaveCount(0);
  });

  test('a core tier exploration states no imperial figure anywhere', async ({ page }) => {
    for (const unitId of ['prefixes', 'length', 'temperature']) {
      await openUnit(page, unitId);
      const blocks = page.locator(SEL.exploration);
      const count = await blocks.count();
      for (let index = 0; index < count; index += 1) {
        await blocks.nth(index).locator(SEL.open).click();
      }
      const text = await page.locator(SEL.panel).innerText();
      expect(findImperialTokens(text)).toEqual([]);
    }
  });

  test('with reduced motion nothing counts through its values', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const errors = watchErrors(page);
    await openUnit(page, 'length');
    const block = await openExploration(page, 'chunking-demonstrator');

    // "Lay the rest" arrives at the end immediately rather than stepping.
    await block.locator(SEL.chunkAll).click();
    await expect(block.locator(SEL.chunkClose)).toContainText('measured value', { timeout: 1000 });
    await expect(block.locator(SEL.chunkAll)).toBeDisabled();

    const durations = await page.evaluate(() => [...document.querySelectorAll('.explore *')]
      .map((node) => getComputedStyle(node).transitionDuration)
      .filter((duration) => duration !== '0s'));
    expect(durations).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('leaving the unit closes every exploration without a word', async ({ page }) => {
    const errors = watchErrors(page);
    await openUnit(page, 'length');
    await openExploration(page, 'chunking-demonstrator');
    await page.locator(`${SEL.exploration}[data-explorer="chunking-demonstrator"]`).locator(SEL.chunkAll).click();

    await page.locator(SEL.navToday).click();
    await expect(page.locator(SEL.panel)).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
