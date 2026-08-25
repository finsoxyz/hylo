// Smoke tests for Gradation.
//
// These encode five product rules as behaviour rather than as prose:
//   1. the entry screen renders with no console errors
//   2. a drill accepts a wrong answer
//   3. the diagnostic is deferred to the end of the drill block (BUILD.md 7.5)
//   4. the diagnostic panel states no imperial figure (BUILD.md 7.5, CLAUDE.md 3)
//   5. progress survives a reload (BUILD.md 3, rule 7)
//
// The site is built in slices. The whole file skips itself, with the reason
// printed, until the session flow exists and there is a drill to walk.
//
// Dev only. Never referenced by the site.

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { findImperialTokens } from '../tools/patterns.mjs';

const INDEX = fileURLToPath(new URL('../index.html', import.meta.url));
// The flow these tests walk arrives with the session screen at build step 6.
// Until that module exists there is nothing to click, so the file skips itself.
const SESSION = fileURLToPath(new URL('../js/render/session.js', import.meta.url));

// Selector contract. Later build steps are expected to honour these, and this
// list is the place to change them if a name turns out to be wrong.
const SEL = {
  begin: '[data-testid="begin-session"]',
  rangeChip: '[data-testid="range-chip"]',
  valueDial: '[data-testid="value-dial"]',
  submit: '[data-testid="submit-estimate"]',
  feedback: '[data-testid="drill-feedback"]',
  next: '[data-testid="next-item"]',
  finishBlock: '[data-testid="finish-block"]',
  diagnostic: '[data-testid="diagnostic-panel"]',
  main: 'main',
};

// BUILD.md section 5. One versioned key, and the linter enforces the suffix.
const STATE_KEY = 'gradation.state.v1';

function siteReadiness() {
  if (!existsSync(INDEX)) return { ready: false, reason: 'index.html does not exist yet' };
  if (!existsSync(SESSION)) return { ready: false, reason: 'the session flow does not exist yet (build step 6)' };
  return { ready: true, reason: '' };
}

const site = siteReadiness();

/** Attach console and page error collection for the life of the page. */
function watchErrors(page) {
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

/**
 * Walk from the entry screen into the first drill item.
 * Lesson screens sit between the two, so advance past anything that is not a
 * drill until the estimate control appears.
 */
async function enterFirstDrill(page) {
  await page.locator(SEL.begin).first().click();

  const control = page.locator(SEL.submit).first();
  for (let step = 0; step < 20; step += 1) {
    if (await control.isVisible().catch(() => false)) return;
    const advance = page.locator(SEL.next).first();
    if (await advance.isVisible().catch(() => false)) {
      await advance.click();
      continue;
    }
    await page.waitForTimeout(150);
  }
  throw new Error('never reached a drill: no submit-estimate control appeared within 20 advances');
}

/** Submit an answer far enough off to score `off` under the log ratio rule. */
async function submitWrongAnswer(page) {
  const dial = page.locator(SEL.valueDial).first();
  await expect(dial).toBeVisible();

  const chips = page.locator(SEL.rangeChip);
  if (await chips.count() > 0) await chips.first().click();

  // A value at the extreme low end of the range is at least an order of
  // magnitude out for any question whose answer sits mid range.
  const min = await dial.getAttribute('min');
  await dial.fill(String(min ?? 0));

  await page.locator(SEL.submit).first().click();
}

test.describe('gradation smoke', () => {
  test.skip(!site.ready, `site not built yet: ${site.reason}`);

  test('entry screen renders with no console errors', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('./', { waitUntil: 'networkidle' });

    await expect(page.locator(SEL.main)).toBeVisible();
    expect(errors, `the entry screen logged errors:\n${errors.join('\n')}`).toEqual([]);
  });

  test('a wrong answer produces a deferred diagnostic with no imperial figure', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('./', { waitUntil: 'networkidle' });

    await enterFirstDrill(page);
    await submitWrongAnswer(page);

    // On submit the learner sees metric only. BUILD.md section 7, steps 3 and 4.
    await expect(page.locator(SEL.feedback).first()).toBeVisible();
    const immediate = await page.locator(SEL.feedback).first().innerText();
    expect(
      findImperialTokens(immediate),
      'immediate feedback must be metric only, the imperial reveal is deferred to the end of the block',
    ).toEqual([]);

    // The panel appears only at the end of the drill block. BUILD.md 7, step 5.
    // It may exist in the DOM, it must not be on screen yet.
    await expect(page.locator(SEL.diagnostic).first()).not.toBeVisible();

    await page.locator(SEL.finishBlock).first().click();

    const panel = page.locator(SEL.diagnostic).first();
    await expect(panel).toBeVisible();

    const text = await panel.innerText();
    const imperial = findImperialTokens(text);
    expect(
      imperial,
      `the correction panel names the reasoning error and never states an imperial figure, found: ${imperial.join(', ')}`,
    ).toEqual([]);

    expect(errors, `the drill flow logged errors:\n${errors.join('\n')}`).toEqual([]);
  });

  test('progress survives a reload', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });

    await enterFirstDrill(page);
    await submitWrongAnswer(page);

    const before = await page.evaluate((key) => localStorage.getItem(key), STATE_KEY);
    expect(before, `nothing was written to ${STATE_KEY} after a drill`).not.toBeNull();

    await page.reload({ waitUntil: 'networkidle' });

    const after = await page.evaluate((key) => localStorage.getItem(key), STATE_KEY);
    expect(after, `${STATE_KEY} did not survive the reload`).not.toBeNull();

    const state = JSON.parse(after);
    expect(state.version, 'the stored state carries no version').toBeTruthy();
    expect(
      Object.keys(state.units ?? {}).length,
      'the reloaded state records no unit progress',
    ).toBeGreaterThan(0);
  });
});
