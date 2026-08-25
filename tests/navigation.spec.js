// Navigation tests.
//
// BUILD.md section 11 gives the course six screens, and step 8 puts a router
// in front of them. What is pinned down here is the behaviour that is easy to
// break later and invisible until someone hits it: the browser's own back and
// forward buttons, a link pasted into a new tab, a refresh part way through
// the course, and an address nobody wrote a screen for.
//
// The one product rule under test is BUILD.md section 9, that a session is
// interruptible. Leaving the session screen and coming back has to land on the
// same question, whether the learner leaves by a link or by the back button.
//
// Dev only. Never referenced by the site.

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const ROUTER = fileURLToPath(new URL('../js/router.js', import.meta.url));
const STATE_KEY = 'gradation.state.v1';

const SEL = {
  nav: '[data-site-nav]',
  navToday: '[data-testid="nav-today"]',
  navRail: '[data-testid="nav-rail"]',
  navTransfer: '[data-testid="nav-transfer"]',
  navSettings: '[data-testid="nav-settings"]',
  begin: '[data-testid="begin-session"]',
  leave: '[data-testid="leave-session"]',
  next: '[data-testid="next-item"]',
  submit: '[data-testid="submit-estimate"]',
  question: '.question',
  notFound: '[data-testid="not-found"]',
  mapUnit: '[data-testid="map-unit"]',
  mapUnitLink: '[data-testid="map-unit-link"]',
  unitBack: '[data-testid="unit-back"]',
  fieldTask: '[data-testid="field-task"]',
  fieldNote: '[data-testid="field-task-note"]',
  fieldSave: '[data-testid="field-task-save"]',
  reducedMotion: '[data-testid="reduced-motion"]',
  heading: 'h1',
};

function watchErrors(page) {
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

function storedState(page) {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  }, STATE_KEY);
}

/**
 * The held session plan, once it has been written.
 *
 * A click that changes route returns as soon as the click is dispatched. The
 * router paints on the `hashchange` task after it, and the plan is written
 * when the session screen mounts, so reading storage straight after the click
 * can land in the gap and find no `activeSession` at all. Poll rather than
 * assume: on a slower machine that gap is wide enough to lose every time.
 */
async function heldSession(page) {
  await expect
    .poll(async () => Boolean((await storedState(page))?.activeSession), {
      message: 'no session plan was written',
    })
    .toBe(true);
  return (await storedState(page)).activeSession;
}

/** Wait until the session screen is the one on screen. */
async function sessionOnScreen(page) {
  await expect(page.locator(SEL.leave)).toBeVisible();
}

/** Walk from Today into the first drill, past any teaching screens. */
async function enterFirstDrill(page) {
  await page.locator(SEL.begin).first().click();
  const submit = page.locator(SEL.submit).first();
  for (let step = 0; step < 20; step += 1) {
    if (await submit.isVisible().catch(() => false)) return;
    const advance = page.locator(SEL.next).first();
    if (await advance.isVisible().catch(() => false)) {
      await advance.click();
      continue;
    }
    await page.waitForTimeout(100);
  }
  throw new Error('never reached a drill from Today');
}

test.describe('navigation', () => {
  test.skip(!existsSync(ROUTER), 'the router does not exist yet (build step 8)');

  test('every nav link reaches its screen, with no console errors', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('./', { waitUntil: 'networkidle' });

    // A bare address is the home screen, and says so in the address bar.
    await expect(page.locator(SEL.heading)).toHaveText('Today');
    expect(new URL(page.url()).hash).toBe('#/today');

    const walk = [
      [SEL.navRail, '#/rail', 'Course map'],
      [SEL.navTransfer, '#/transfer', 'Transfer'],
      [SEL.navSettings, '#/settings', 'Settings'],
      [SEL.navToday, '#/today', 'Today'],
    ];

    for (const [selector, hash, heading] of walk) {
      await page.locator(selector).click();
      await expect(page.locator(SEL.heading)).toHaveText(heading);
      expect(new URL(page.url()).hash, `${selector} did not land on ${hash}`).toBe(hash);
      // The link for the screen you are on says so.
      await expect(page.locator(`${selector}[aria-current="page"]`)).toBeVisible();
    }

    expect(errors, `walking the nav logged errors:\n${errors.join('\n')}`).toEqual([]);
  });

  test('back and forward move between screens', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });

    await page.locator(SEL.navRail).click();
    await expect(page.locator(SEL.heading)).toHaveText('Course map');
    await page.locator(SEL.navSettings).click();
    await expect(page.locator(SEL.heading)).toHaveText('Settings');

    await page.goBack();
    await expect(page.locator(SEL.heading)).toHaveText('Course map');
    await page.goBack();
    await expect(page.locator(SEL.heading)).toHaveText('Today');

    await page.goForward();
    await expect(page.locator(SEL.heading)).toHaveText('Course map');
    await page.goForward();
    await expect(page.locator(SEL.heading)).toHaveText('Settings');
  });

  test('normalising the first address leaves nothing behind the back button', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });
    await expect(page.locator(SEL.heading)).toHaveText('Today');

    await page.locator(SEL.navRail).click();
    await expect(page.locator(SEL.heading)).toHaveText('Course map');

    // One press should reach Today, not an intermediate copy of it.
    await page.goBack();
    await expect(page.locator(SEL.heading)).toHaveText('Today');
  });

  test('a unit link is a real address that survives a reload', async ({ page }) => {
    await page.goto('./#/rail', { waitUntil: 'networkidle' });

    const first = page.locator(SEL.mapUnitLink).first();
    const name = await first.innerText();
    await first.click();

    await expect(page.locator(SEL.heading)).toHaveText(name);
    const hash = new URL(page.url()).hash;
    expect(hash.startsWith('#/unit/'), `a unit link went to ${hash}`).toBe(true);

    // The same address in a new tab, or after a refresh, is the same screen.
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator(SEL.heading)).toHaveText(name);

    await page.locator(SEL.unitBack).click();
    await expect(page.locator(SEL.heading)).toHaveText('Course map');
  });

  test('an address with no screen behind it says so rather than redirecting', async ({ page }) => {
    await page.goto('./#/nowhere', { waitUntil: 'networkidle' });

    await expect(page.locator(SEL.notFound)).toBeVisible();
    // A silent bounce to Today would hide a broken link.
    expect(new URL(page.url()).hash).toBe('#/nowhere');
  });

  test('a unit that does not exist is a dead link, not a crash', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('./#/unit/no-such-unit', { waitUntil: 'networkidle' });

    await expect(page.locator(SEL.heading)).toHaveText('No unit by that name');
    expect(errors, `a dead unit link logged errors:\n${errors.join('\n')}`).toEqual([]);
  });

  test('the session carries no navigation', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });
    await expect(page.locator(SEL.nav)).toBeVisible();

    await page.locator(SEL.begin).click();

    // BUILD.md section 11: minimal chrome, no navigation, escapable.
    await expect(page.locator(SEL.nav)).not.toBeVisible();
    await expect(page.locator(SEL.leave)).toBeVisible();

    await page.locator(SEL.leave).click();
    await expect(page.locator(SEL.nav)).toBeVisible();
  });

  test('a session left part way comes back to the same question', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });
    await enterFirstDrill(page);

    const question = await page.locator(SEL.question).first().innerText();

    // Read after leaving rather than before it. Leaving the route tears the
    // screen down, and the teardown is what writes anything still sitting in
    // the debounce window, so this is the state a closed tab would leave.
    await page.locator(SEL.leave).click();
    await expect(page.locator(SEL.heading)).toHaveText('Pick up where you stopped');
    const before = await heldSession(page);

    await page.locator(SEL.begin).click();
    await expect(page.locator(SEL.question).first()).toHaveText(question);

    const after = await heldSession(page);
    expect(after.cursor, 'the cursor moved while nobody was answering').toBe(before.cursor);
    expect(after.stepIds, 'the session was re-planned instead of resumed').toEqual(before.stepIds);
  });

  test('the browser back button out of a session resumes the same way', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });
    await enterFirstDrill(page);

    const question = await page.locator(SEL.question).first().innerText();
    const before = await heldSession(page);

    await page.goBack();
    await expect(page.locator(SEL.heading)).toHaveText('Pick up where you stopped');

    await page.goForward();
    await expect(page.locator(SEL.question).first()).toHaveText(question);

    const after = await heldSession(page);
    expect(after.stepIds).toEqual(before.stepIds);
  });

  test('an answer given before leaving is still counted after coming back', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });
    await enterFirstDrill(page);

    const dial = page.locator('[data-testid="value-dial"]').first();
    const chips = page.locator('[data-testid="range-chip"]');
    if (await chips.count() > 0) await chips.first().click();
    await dial.fill(String(await dial.getAttribute('min')));
    await page.locator(SEL.submit).first().click();

    const answered = await heldSession(page);
    expect(Object.keys(answered.answers).length).toBe(1);

    await page.locator(SEL.leave).click();
    await page.locator(SEL.begin).click();
    await sessionOnScreen(page);

    const resumed = await heldSession(page);
    expect(
      Object.keys(resumed.answers).length,
      'the answer given before leaving was dropped on resume',
    ).toBe(1);
    expect(resumed.cursor).toBe(answered.cursor);
  });

  test('focus lands on the incoming screen rather than the top of the document', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });
    await page.locator(SEL.navRail).click();
    await expect(page.locator(SEL.heading)).toHaveText('Course map');

    const focused = await page.evaluate(() => document.activeElement?.dataset?.viewHead !== undefined);
    expect(focused, 'a route change left focus where it was').toBe(true);
  });

  test('a field task is reported from the unit page and stops being offered', async ({ page }) => {
    await page.goto('./#/rail', { waitUntil: 'networkidle' });
    await page.locator(SEL.mapUnitLink).first().click();

    const task = page.locator(SEL.fieldTask).first();
    await expect(task).toBeVisible();
    const id = await task.getAttribute('data-task');

    await task.locator(SEL.fieldNote).fill('74 cm a step, measured over 20 of them.');
    await task.locator(SEL.fieldSave).click();

    const state = await storedState(page);
    expect(state.fieldTasks[id], 'the report was not written').toBeTruthy();
    expect(state.fieldTasks[id].note).toContain('74 cm');

    // It reads back on a fresh load rather than living in the page only.
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator(SEL.fieldTask).first().locator(SEL.fieldNote)).toHaveValue(/74 cm/);
  });

  test('settings changes are written and applied', async ({ page }) => {
    await page.goto('./#/settings', { waitUntil: 'networkidle' });

    await page.locator('[data-testid="mode-dark"]').click();
    await page.locator(SEL.reducedMotion).check();
    await page.locator('[data-testid="target-5"]').click();

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');

    // A tier the learner pauses is written as locked and left out of planning.
    const aviation = page.locator('[data-testid="tier-aviation"]');
    if (await aviation.count() > 0) {
      await aviation.uncheck();
      const state = await storedState(page);
      expect(state.tiers.aviation).toBe('locked');
    }

    await page.reload({ waitUntil: 'networkidle' });
    // The choices survive the reload and are on the document before it paints.
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator(SEL.reducedMotion)).toBeChecked();
    const state = await storedState(page);
    expect(state.settings.dailyTargetMinutes).toBe(5);
  });

  test('a paused tier is left out of the session', async ({ page }) => {
    await page.goto('./#/settings', { waitUntil: 'networkidle' });

    const aviation = page.locator('[data-testid="tier-aviation"]');
    test.skip(await aviation.count() === 0, 'the course carries no second tier yet');
    await aviation.uncheck();

    await page.locator(SEL.navToday).click();
    await page.locator(SEL.begin).click();
    await sessionOnScreen(page);

    const planned = (await heldSession(page)).stepIds;
    expect(planned.length, 'the session came out empty').toBeGreaterThan(0);
    expect(
      planned.filter((id) => id.startsWith('altitude.')),
      'a paused tier still turned up in the session',
    ).toEqual([]);
  });
});
