// The shared mark set, across the screens that are not a lesson.
//
// docs/DESIGN.md section 7a. The marks started in the desktop rails and are
// now on every screen, which is only worth doing if they stay one set: one
// module drawing them, one rule for what a colour on one means, and the same
// mark for the same thing wherever it appears.
//
// What is pinned down here is the part that rots first. A second copy of the
// glyph table, a screen that reaches back over the state colours with a
// selector of its own, or a mark that ends up announced to a screen reader
// beside the words it is repeating.
//
// Dev only. Never referenced by the site.

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { STATE_KEY } from '../js/store.js';

const GLYPHS = fileURLToPath(new URL('../js/render/glyphs.js', import.meta.url));

/** A course part way through, so the three unit states are all on screen. */
async function seedPartWorked(page) {
  await page.goto('./', { waitUntil: 'networkidle' });
  await page.evaluate((key) => {
    const now = new Date().toISOString();
    localStorage.setItem(key, JSON.stringify({
      version: 1,
      createdAt: now,
      lastSeenAt: now,
      units: {
        length: { status: 'done', doneAt: now, imperialRevealsUsed: 0, rollingAccuracy: [0.08] },
        mass: { status: 'learning', doneAt: null, imperialRevealsUsed: 0, rollingAccuracy: [0.2] },
      },
    }));
  }, STATE_KEY);
}

function watchErrors(page) {
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

test.describe('the shared marks', () => {
  test.skip(!existsSync(GLYPHS), 'the shared mark set does not exist yet');

  test('one module draws every mark in the product', () => {
    // A second copy of the table is how two screens end up with two different
    // drawings of the same idea. The rails had the only copy before the rest
    // of the screens wanted it; nothing should have taken a private one since.
    const files = ['rails.js', 'rail.js', 'today.js', 'syllabus.js', 'glossary.js', 'settings.js', 'transfer.js', 'unit.js'];
    for (const name of files) {
      const path = fileURLToPath(new URL(`../js/render/${name}`, import.meta.url));
      if (!existsSync(path)) continue;
      const source = readFileSync(path, 'utf8');
      expect(source, `${name} builds its own SVG rather than using js/render/glyphs.js`)
        .not.toContain('createElementNS');
    }
  });

  test('every screen is broken up by the shared patterns, not left as a wall', async ({ page }) => {
    const errors = watchErrors(page);
    await seedPartWorked(page);

    /* Marks are not the only pattern and are not owed to every screen. The
     * glossary is broken up by its letter groups and its symbol column, and a
     * mark on each of a hundred and thirty six entries would say nothing: a
     * mark carries a state, and a definition has none. What every screen does
     * owe is at least one of the three. */
    for (const route of ['#/today', '#/rail', '#/syllabus', '#/glossary', '#/settings', '#/transfer']) {
      await page.goto(`./${route}`);
      await page.reload({ waitUntil: 'networkidle' });
      const used = await page.evaluate(() => {
        const has = (selector) => document.querySelectorAll(`[data-route-mount] ${selector}`).length;
        return { marks: has('.glyph'), heads: has('.section-head'), counts: has('.count'), chips: has('.term-chip') };
      });
      const total = Object.values(used).reduce((sum, n) => sum + n, 0);
      expect(total, `${route} carries none of the shared patterns: ${JSON.stringify(used)}`).toBeGreaterThan(0);
    }

    expect(errors, `the marked screens logged errors:\n${errors.join('\n')}`).toEqual([]);
  });

  test('the screens that have a state to show, show it as a mark', async ({ page }) => {
    await seedPartWorked(page);

    // Today, the course map and the syllabus each carry per-unit or per-count
    // state. Those are the screens a mark actually earns its place on.
    for (const route of ['#/today', '#/rail', '#/syllabus']) {
      await page.goto(`./${route}`);
      await page.reload({ waitUntil: 'networkidle' });
      const marks = await page.locator('[data-route-mount] .glyph').count();
      expect(marks, `${route} shows state as words alone`).toBeGreaterThan(3);
    }
  });

  test('a mark never carries meaning on its own', async ({ page }) => {
    await seedPartWorked(page);
    await page.goto('./#/rail');
    await page.reload({ waitUntil: 'networkidle' });

    // docs/DESIGN.md section 6: a non-text mark carries no information alone.
    // Every one of these sits beside words saying the same thing, so every one
    // is hidden from the accessibility tree.
    const exposed = await page.evaluate(() => [...document.querySelectorAll('.glyph')]
      .filter((node) => node.getAttribute('aria-hidden') !== 'true').length);
    expect(exposed, 'a mark is being announced beside the words it repeats').toBe(0);
  });

  test('the accent on a mark means a state and nothing else', async ({ page }) => {
    await seedPartWorked(page);
    await page.goto('./#/rail');
    await page.reload({ waitUntil: 'networkidle' });

    const map = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('[data-testid="map-unit"]')];
      const find = (title) => rows.find((row) => row.querySelector('[data-testid="map-unit-link"]').textContent.trim() === title);
      const colour = (row) => getComputedStyle(row.querySelector('.map-unit__title .glyph')).color;
      return { done: colour(find('Length')), learning: colour(find('Mass')), untouched: colour(find('Volume')) };
    });

    // Under way and finished take the accent. Not started stays quiet, so a
    // course nobody has worked reads as quiet rather than as twenty marks.
    expect(map.done).toBe(map.learning);
    expect(map.untouched).not.toBe(map.done);
  });

  test('a unit link reads as the unit name, mark or no mark', async ({ page }) => {
    await page.goto('./#/rail', { waitUntil: 'networkidle' });
    const name = await page.locator('[data-testid="map-unit-link"]').first().innerText();
    // The mark sits outside the link. Inside it, it would end up in the link's
    // accessible name and in every test that reads one screen from another.
    expect(name.trim()).toBe(name.trim().replace(/\s{2,}/g, ' '));
    await page.locator('[data-testid="map-unit-link"]').first().click();
    await expect(page.locator('h1')).toHaveText(name);
  });

  test('the syllabus states what is in a unit as figures rather than a sentence', async ({ page }) => {
    await page.goto('./#/syllabus', { waitUntil: 'networkidle' });

    const shapes = page.locator('[data-testid="syllabus-shape"]');
    expect(await shapes.count()).toBeGreaterThan(5);
    // Each figure keeps the monospace face and the tabular figures every
    // measured quantity in the course carries, so a column of them lines up.
    const face = await shapes.first().locator('.count__value').first().evaluate(
      (node) => getComputedStyle(node).fontFamily,
    );
    expect(face).toContain('Martian Mono');
  });

  test('the glossary is grouped by initial and its terms share one left edge', async ({ page }) => {
    await page.goto('./#/glossary', { waitUntil: 'networkidle' });

    const groups = await page.locator('[data-testid="glossary-initial"]').count();
    expect(groups, 'a hundred terms in one unbroken run').toBeGreaterThan(5);

    // Half the terms carry no symbol. Letting those start where the symbol
    // would have been leaves a column that shuffles left and right.
    const edges = await page.evaluate(() => {
      const lefts = [...document.querySelectorAll('[data-testid="glossary-entry"]')].map((row) => {
        const parts = row.querySelectorAll('.map-unit__title > span');
        return Math.round(parts[parts.length - 1].getBoundingClientRect().left);
      });
      return [...new Set(lefts)];
    });
    expect(edges, 'glossary terms do not share a left edge').toHaveLength(1);

    // And the grouping keeps the whole page in one alphabetical run.
    const terms = await page.locator('[data-testid="glossary-entry"]').evaluateAll(
      (nodes) => nodes.map((node) => node.dataset.term),
    );
    expect(terms).toEqual([...terms].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })));
  });

  test("Today's figures stay a description list, and its rows stay level", async ({ page }) => {
    await seedPartWorked(page);
    await page.goto('./#/today');
    await page.reload({ waitUntil: 'networkidle' });

    const rows = await page.evaluate(() => {
      const list = document.querySelector('.summary--marked');
      const terms = [...list.querySelectorAll('dt')];
      const figures = [...list.querySelectorAll('dd')];
      return terms.map((term, index) => ({
        term: term.textContent.trim(),
        drift: Math.round(term.getBoundingClientRect().top - figures[index].getBoundingClientRect().top),
      }));
    });

    expect(rows.length).toBe(4);
    // A bar under a figure makes its row taller than the term beside it, and a
    // grid stretching both leaves the two drifting apart down the column.
    for (const row of rows) {
      expect(Math.abs(row.drift), `"${row.term}" sits off its own figure`).toBeLessThanOrEqual(1);
    }
  });
});
