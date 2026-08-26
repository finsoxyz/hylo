// Tests for the foundation sequence, the syllabus and the glossary.
//
// BUILD.md section 6 gives the course a "unit zero" that is worked through once
// before any unit, with explain and explore lessons only, no drills and no
// scheduling. Section 12c adds a syllabus page and a glossary. Section 14 makes
// all three acceptance criteria.
//
// What is pinned down here is the part that is easy to break from a distance:
//
//   1. the foundation sequence is reachable, from the map and from Today
//   2. a foundation unit shows none of the drill machinery it does not have
//   3. reading it never creates a review date or moves the units-done count
//   4. the syllabus lists every unit the manifest carries, not a subset
//   5. the glossary carries terms and never an equivalent in another system
//
// Dev only. Never referenced by the site.

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { findImperialTokens } from '../tools/patterns.mjs';
import { STATE_KEY } from '../js/store.js';

const INDEX = fileURLToPath(new URL('../index.html', import.meta.url));
const MANIFEST = fileURLToPath(new URL('../content/manifest.json', import.meta.url));

const SEL = {
  mapFoundation: '[data-testid="map-foundation"]',
  mapFoundationUnit: '[data-testid="map-foundation-unit"]',
  mapUnit: '[data-testid="map-unit"]',
  mapUnitLink: '[data-testid="map-unit-link"]',
  railSyllabus: '[data-testid="rail-syllabus"]',
  railGlossary: '[data-testid="rail-glossary"]',
  foundationOffer: '[data-testid="foundation-offer"]',
  foundationOfferGo: '[data-testid="foundation-offer-go"]',
  accuracy: '[data-testid="unit-accuracy"]',
  anchors: '[data-testid="unit-anchors"]',
  explorations: '[data-testid="unit-explorations"]',
  syllabusUnit: '[data-testid="syllabus-unit"]',
  syllabusTier: '[data-testid="syllabus-tier"]',
  glossaryEntry: '[data-testid="glossary-entry"]',
  glossaryList: '[data-testid="glossary-list"]',
  navRail: '[data-testid="nav-rail"]',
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

test.describe('foundation, syllabus and glossary', () => {
  test.skip(!existsSync(INDEX), 'index.html does not exist yet');
  test.skip(!existsSync(MANIFEST), 'the content manifest does not exist yet');

  test.beforeEach(async ({ page }) => {
    await page.addInitScript((key) => window.localStorage.removeItem(key), STATE_KEY);
  });

  test('the course map carries the foundation sequence above the tiers', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('./#/rail');

    const section = page.locator(SEL.mapFoundation);
    await expect(section).toBeVisible();

    const units = section.locator(SEL.mapFoundationUnit);
    expect(await units.count()).toBeGreaterThan(0);

    // It is a foundation row rather than a tier row, so it carries no progress
    // bar and no anchor count it could never fill.
    await expect(section.locator(SEL.mapUnit)).toHaveCount(0);
    await expect(section.locator('.map-anchors')).toHaveCount(0);
    await expect(section.locator('.progress')).toHaveCount(0);

    // It reads before the tiers, which is the sequence.
    const order = await page.locator('[data-tier]').evaluateAll(
      (nodes) => nodes.map((node) => node.dataset.tier),
    );
    expect(order[0]).toBe('foundation');

    expect(errors).toEqual([]);
  });

  test('a foundation unit page shows no drill machinery', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('./#/unit/prefixes');

    await expect(page.locator(SEL.heading)).toContainText(/ladder/i);
    // No accuracy record and no anchor list: it has neither by design.
    await expect(page.locator(SEL.accuracy)).toHaveCount(0);
    await expect(page.locator(SEL.anchors)).toHaveCount(0);
    // The exploration it owns is still there.
    await expect(page.locator(SEL.explorations)).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('Today offers the sequence and the link lands inside it', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('./#/today');

    const offer = page.locator(SEL.foundationOffer);
    await expect(offer).toBeVisible();
    // BUILD.md section 3 rule 6: nothing anywhere treats a gap as a failure.
    await expect(offer).not.toContainText(/must|should|behind|overdue|missed/i);

    await page.locator(SEL.foundationOfferGo).click();
    await expect(page).toHaveURL(/#\/unit\//);
    expect(errors).toEqual([]);
  });

  test('reading the foundation creates no review date and no unit is marked done', async ({ page }) => {
    await page.goto('./#/unit/base-units');
    await expect(page.locator(SEL.heading)).toBeVisible();

    await page.goto('./#/today');
    await expect(page.locator(SEL.heading)).toBeVisible();

    const state = await page.evaluate((key) => {
      const raw = window.localStorage.getItem(key);
      return raw === null ? null : JSON.parse(raw);
    }, STATE_KEY);

    // The sequence is not scheduled, so nothing it contains may create an
    // anchor record. BUILD.md section 6, unit zero.
    expect(Object.keys(state?.anchors ?? {})).toEqual([]);

    // And it is outside unitOrder, so it cannot appear in the units count.
    // The expected total is read from the manifest rather than written here,
    // so adding a unit to a tier does not break this test.
    const tierUnits = await page.evaluate(async () => {
      const response = await fetch('./content/manifest.json');
      const manifest = await response.json();
      return Object.values(manifest.tiers).flatMap((tier) => tier.units ?? tier).length;
    });
    const unitsTotal = await page.locator('dt', { hasText: 'Units started' })
      .locator('xpath=following-sibling::dd[1]')
      .innerText();
    expect(unitsTotal).toMatch(new RegExp(`of ${tierUnits}$`));
  });

  test('the syllabus lists every unit in the manifest', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('./#/rail');
    await page.locator(SEL.railSyllabus).click();

    await expect(page.locator(SEL.heading)).toHaveText('Syllabus');

    const manifest = await page.evaluate(async () => {
      const response = await fetch('./content/manifest.json');
      return response.json();
    });
    const expected = [
      ...(manifest.foundation ?? []),
      ...Object.values(manifest.tiers).flatMap((tier) => tier.units ?? tier),
    ];

    const listed = await page.locator(SEL.syllabusUnit).evaluateAll(
      (nodes) => nodes.map((node) => node.dataset.unit),
    );
    expect(listed.sort()).toEqual(expected.sort());

    // Every entry states what it is for, which is the objectives.
    await expect(page.locator(`${SEL.syllabusUnit} .bullets li`).first()).toContainText(/\w/);
    expect(errors).toEqual([]);
  });

  test('the glossary gathers terms from the units and states no equivalent', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('./#/rail');
    await page.locator(SEL.railGlossary).click();

    await expect(page.locator(SEL.heading)).toHaveText('Glossary');
    const entries = page.locator(SEL.glossaryEntry);
    expect(await entries.count()).toBeGreaterThan(5);

    // Sorted, and each term appears once however many units introduce it.
    const terms = await entries.evaluateAll((nodes) => nodes.map((node) => node.dataset.term));
    expect(new Set(terms).size).toBe(terms.length);
    expect([...terms]).toEqual([...terms].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })));

    // BUILD.md section 3 rule 1. A glossary is where a conversion table would
    // try to appear, so this is the screen most worth checking for one.
    //
    // The aviation tier is exempt under section 3 rule 5, and its terms do
    // carry feet and flight levels, correctly: suppressing them would leave
    // the glossary incomplete for the tier that most needs it. So the scan is
    // over the entries every other tier introduced, and the aviation unit ids
    // come from the manifest rather than being listed here.
    const aviationUnits = await page.evaluate(async () => {
      const response = await fetch('./content/manifest.json');
      const manifest = await response.json();
      return manifest.tiers.aviation?.units ?? [];
    });
    const exempt = new Set(aviationUnits);

    const nonAviation = await entries.evaluateAll((nodes) => nodes.map((node) => ({
      text: node.innerText,
      units: [...node.querySelectorAll('a[href^="#/unit/"]')]
        .map((link) => decodeURIComponent(link.getAttribute('href').split('/').pop())),
    })));

    for (const entry of nonAviation) {
      if (entry.units.every((unitId) => exempt.has(unitId))) continue;
      expect(findImperialTokens(entry.text)).toEqual([]);
    }
    expect(errors).toEqual([]);
  });

  test('the syllabus and the glossary link to each other and back to a unit', async ({ page }) => {
    await page.goto('./#/syllabus');
    await page.locator('[data-testid="syllabus-glossary"]').click();
    await expect(page.locator(SEL.heading)).toHaveText('Glossary');

    await page.locator('[data-testid="glossary-syllabus"]').click();
    await expect(page.locator(SEL.heading)).toHaveText('Syllabus');

    await page.locator('[data-testid="syllabus-unit-link"]').first().click();
    await expect(page).toHaveURL(/#\/unit\//);
  });
});
