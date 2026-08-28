// The desktop shell.
//
// docs/DESIGN.md section 7. Three columns above 1160px, two above 1024, and
// the single reading column everywhere below that. What is pinned down here is
// the part that is easy to break and invisible until someone hits it: that
// collapsing a rail actually hands its width to the reading column rather than
// leaving a hole, that the hotkeys keep out of a text field, that a collapsed
// rail leaves the tab sequence, and that the choice survives a reload.
//
// Dev only. Never referenced by the site.

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { STATE_KEY } from '../js/store.js';

const LAYOUT = fileURLToPath(new URL('../js/render/layout.js', import.meta.url));

const SEL = {
  shell: '[data-hylo-shell]',
  railLeft: '[data-rail="left"]',
  railRight: '[data-rail="right"]',
  toggleLeft: '[data-testid="toggle-rail-left"]',
  toggleRight: '[data-testid="toggle-rail-right"]',
  indexUnit: '[data-testid="rail-index-unit"]',
  reference: '[data-testid="rail-reference"]',
  page: '[data-route-mount]',
  begin: '[data-testid="begin-session"]',
  leave: '[data-testid="leave-session"]',
  fieldNote: '[data-testid="field-task-note"]',
  mapUnitLink: '[data-testid="map-unit-link"]',
};

// Wide enough for all three columns. 560 of reading column, both rails, the
// gaps and the gutters come to 1156, so the third track appears at 1160.
const WIDE = { width: 1400, height: 900 };
const MEDIUM = { width: 1080, height: 900 };
const NARROW = { width: 820, height: 900 };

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

/** The painted width of the reading column. */
async function centreWidth(page) {
  const box = await page.locator(SEL.page).boundingBox();
  return box?.width ?? 0;
}

test.describe('the desktop shell', () => {
  test.skip(!existsSync(LAYOUT), 'the desktop shell does not exist yet');

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(WIDE);
  });

  test('three columns above 1160, with both rails painted from the course', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('./', { waitUntil: 'networkidle' });

    await expect(page.locator(SEL.shell)).toHaveAttribute('data-rails', 'on');
    await expect(page.locator(SEL.railLeft)).toBeVisible();
    await expect(page.locator(SEL.railRight)).toBeVisible();

    // The index repeats the course map rather than holding anything of its own.
    expect(await page.locator(SEL.indexUnit).count()).toBeGreaterThan(0);

    const tracks = await page.locator(SEL.shell).evaluate(
      (node) => getComputedStyle(node).gridTemplateColumns.split(' ').length,
    );
    expect(tracks, 'the wide shell should carry three tracks').toBe(3);

    expect(errors, `the shell logged errors:\n${errors.join('\n')}`).toEqual([]);
  });

  test('collapsing a rail widens the reading column rather than leaving a hole', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });

    const both = await centreWidth(page);

    await page.locator(SEL.toggleLeft).click();
    await expect(page.locator(SEL.shell)).toHaveClass(/sidebar-left-collapsed/);
    // The transition is 200ms and this reads a painted box, so wait for the
    // width rather than for a duration.
    await expect.poll(() => centreWidth(page), {
      message: 'the reading column did not take the width the left rail gave up',
    }).toBeGreaterThan(both + 100);

    const oneOut = await centreWidth(page);

    await page.locator(SEL.toggleRight).click();
    await expect(page.locator(SEL.shell)).toHaveClass(/sidebar-right-collapsed/);
    await expect.poll(() => centreWidth(page), {
      message: 'the reading column did not take the width the right deck gave up',
    }).toBeGreaterThan(oneOut + 50);

    // And back again.
    await page.locator(SEL.toggleLeft).click();
    await page.locator(SEL.toggleRight).click();
    await expect(page.locator(SEL.shell)).not.toHaveClass(/sidebar-left-collapsed/);
    await expect.poll(() => centreWidth(page)).toBeLessThanOrEqual(both + 1);
  });

  test('a collapsed rail is out of the tab sequence and out of the reading', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });
    await expect(page.locator(`${SEL.railLeft} a`).first()).toBeVisible();

    await page.locator(SEL.toggleLeft).click();
    await expect(page.locator(`${SEL.railLeft} a`).first()).toBeHidden();
  });

  test('the bracket keys work the rails and say so in the buttons', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });

    await page.keyboard.press('[');
    await expect(page.locator(SEL.shell)).toHaveClass(/sidebar-left-collapsed/);
    await expect(page.locator(SEL.toggleLeft)).toHaveAttribute('aria-pressed', 'false');

    await page.keyboard.press(']');
    await expect(page.locator(SEL.shell)).toHaveClass(/sidebar-right-collapsed/);
    await expect(page.locator(SEL.toggleRight)).toHaveAttribute('aria-pressed', 'false');

    await page.keyboard.press('[');
    await page.keyboard.press(']');
    await expect(page.locator(SEL.shell)).not.toHaveClass(/sidebar-left-collapsed/);
    await expect(page.locator(SEL.shell)).not.toHaveClass(/sidebar-right-collapsed/);
    await expect(page.locator(SEL.toggleLeft)).toHaveAttribute('aria-pressed', 'true');
  });

  test('a bracket typed into a field stays in the field', async ({ page }) => {
    await page.goto('./#/rail', { waitUntil: 'networkidle' });
    await page.locator(SEL.mapUnitLink).first().click();

    const note = page.locator(SEL.fieldNote).first();
    await note.click();
    await note.type('a pace of [74] cm');

    await expect(note).toHaveValue('a pace of [74] cm');
    await expect(page.locator(SEL.shell)).not.toHaveClass(/sidebar-left-collapsed/);
    await expect(page.locator(SEL.shell)).not.toHaveClass(/sidebar-right-collapsed/);
  });

  test('the choice is written and survives a reload', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });

    await page.locator(SEL.toggleRight).click();
    await expect
      .poll(async () => (await storedState(page))?.settings?.railRight)
      .toBe(false);

    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator(SEL.shell)).toHaveClass(/sidebar-right-collapsed/);
    await expect(page.locator(SEL.toggleRight)).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator(SEL.railLeft)).toBeVisible();
  });

  test('the right deck answers the screen it is beside', async ({ page }) => {
    await page.goto('./#/rail', { waitUntil: 'networkidle' });
    // Away from a unit it carries the course counts, not a reference list.
    expect(await page.locator(SEL.reference).count()).toBe(0);

    await page.locator(SEL.mapUnitLink).first().click();
    expect(
      await page.locator(SEL.reference).count(),
      'a unit page should put that unit’s references in the deck',
    ).toBeGreaterThan(0);
  });

  test('the session carries no rails', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });
    await expect(page.locator(SEL.railLeft)).toBeVisible();

    await page.locator(SEL.begin).click();
    await expect(page.locator(SEL.shell)).toHaveAttribute('data-rails', 'off');
    await expect(page.locator(SEL.railLeft)).toBeHidden();

    await page.locator(SEL.leave).click();
    await expect(page.locator(SEL.shell)).toHaveAttribute('data-rails', 'on');
    await expect(page.locator(SEL.railLeft)).toBeVisible();
  });

  test('two columns between 1024 and 1160, one below', async ({ page }) => {
    await page.setViewportSize(MEDIUM);
    await page.goto('./', { waitUntil: 'networkidle' });

    await expect(page.locator(SEL.railLeft)).toBeVisible();
    await expect(page.locator(SEL.railRight)).toBeHidden();
    // A button for a deck that is not there would be a control that does
    // nothing at the width you are at.
    await expect(page.locator(SEL.toggleRight)).toBeHidden();

    await page.setViewportSize(NARROW);
    await expect(page.locator(SEL.railLeft)).toBeHidden();
    await expect(page.locator(SEL.toggleLeft)).toBeHidden();
    // The single reading column is the whole page again.
    const width = await centreWidth(page);
    expect(width).toBeGreaterThan(NARROW.width * 0.5);
  });

  test('an interactive widget breaks out past the reading measure', async ({ page }) => {
    await page.goto('./#/rail', { waitUntil: 'networkidle' });
    await page.locator(SEL.mapUnitLink).first().click();

    const open = page.locator('[data-testid="exploration-open"]').first();
    await open.click();

    const region = page.locator('.exploration__region').first();
    await expect(region).toBeVisible();

    const prose = await page.locator('.prose').first().boundingBox();
    const canvas = await region.boundingBox();
    expect(
      canvas.width,
      'an interactive canvas should be allowed past the reading measure',
    ).toBeGreaterThan(prose.width);
  });
});
