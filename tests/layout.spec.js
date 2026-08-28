// The desktop shell.
//
// docs/DESIGN.md section 7a. Three columns above 1180px, two above 1024, and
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

// Wide enough for all three columns. 560 of reading column, its two 24px
// gutters, a 260px index and a 300px deck come to 1168, so the third track
// appears at 1180.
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

  test('three columns above 1180, with both rails painted from the course', async ({ page }) => {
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

  test('two columns between 1024 and 1180, one below', async ({ page }) => {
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

  // ---- The six faults the first cut of this shell shipped with ----

  test('the rails do not put a second scrollbar down the page', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });

    const rail = await page.locator(SEL.railLeft).evaluate((node) => {
      const style = getComputedStyle(node);
      return {
        scrolls: node.scrollHeight > node.clientHeight,
        width: style.scrollbarWidth,
        // Computed, so `transparent` comes back as rgba(0, 0, 0, 0).
        thumb: style.scrollbarColor.split(' ')[0],
      };
    });

    // It still scrolls, for a course longer than the screen. What it must not
    // do is paint a second full scrollbar beside the page's own.
    expect(rail.scrolls).toBe(true);
    expect(rail.width, 'a rail scrollbar should be thin, not the page default').toBe('thin');
    expect(rail.thumb, 'a rail should not paint a thumb until it is pointed at').toBe('rgba(0,');

    // And it does paint one once the pointer is in it, so a scrollable rail is
    // never scrollable with nothing saying so.
    await page.locator(SEL.railLeft).hover();
    const hovered = await page.locator(SEL.railLeft).evaluate(
      (node) => getComputedStyle(node).scrollbarColor.split(' ')[0],
    );
    expect(hovered, 'a pointed-at rail should show its thumb').not.toBe('rgba(0,');
  });

  test('a rail is chrome and reads as a different surface from the screen', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });

    const colours = await page.evaluate(() => ({
      rail: getComputedStyle(document.querySelector('[data-rail="left"]')).backgroundColor,
      nav: getComputedStyle(document.querySelector('.site-nav')).backgroundColor,
      body: getComputedStyle(document.body).backgroundColor,
    }));

    // Mid collapse a rail sharing the page's background reads as text spilling
    // into the screen rather than as a panel folding away.
    expect(colours.rail, 'a rail should not share the page background').not.toBe(colours.body);
    expect(colours.rail, 'a rail is chrome, like the top bar').toBe(colours.nav);
  });

  test('a wide screen goes to the shell rather than to the margins', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 900 });
    await page.goto('./', { waitUntil: 'networkidle' });

    const { dead, centre } = await page.evaluate(() => {
      const shell = document.querySelector('[data-hylo-shell]').getBoundingClientRect();
      const page_ = document.querySelector('[data-route-mount]').getBoundingClientRect();
      return { dead: Math.round(shell.x), centre: Math.round(page_.width) };
    });

    // The first cut capped the shell at the 1280 the reading column alone used
    // to have, which left 320px of empty ground down each edge of this screen
    // while the reading column itself was squeezed to 684.
    expect(dead, 'too much of a wide screen is going to the margins').toBeLessThan(160);
    expect(centre, 'the reading column should not be squeezed on a wide screen').toBeGreaterThanOrEqual(880);
  });

  test('a collapsing rail is clipped rather than re-wrapped on every frame', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });

    const inner = page.locator(`${SEL.railLeft} [data-rail-inner]`);
    const settled = (await inner.boundingBox()).width;

    await page.locator(SEL.toggleLeft).click();
    // Part way through the 200ms collapse, while the track is between widths.
    await page.waitForTimeout(70);
    const midFlight = await inner.evaluate((node) => node.getBoundingClientRect().width);

    // A rail whose content narrows with the track re-lays out every line of
    // itself sixty times a second, which is what the choppy collapse was.
    expect(Math.round(midFlight), 'the rail content re-wrapped during the collapse').toBe(Math.round(settled));
  });

  test('a rapidly worked toggle settles in the state it was left in', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });

    const button = page.locator(SEL.toggleLeft);
    // An odd number of presses, faster than the collapse can finish.
    for (let i = 0; i < 7; i += 1) {
      await button.click({ delay: 0 });
      await page.waitForTimeout(30);
    }

    await expect(page.locator(SEL.shell)).toHaveClass(/sidebar-left-collapsed/);
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    // And the write still lands, through the debounce rather than seven
    // synchronous writes in the middle of seven animations.
    await expect
      .poll(async () => (await storedState(page))?.settings?.railLeft)
      .toBe(false);
  });

  test('the rails carry marks, not only words', async ({ page }) => {
    await page.goto('./#/rail', { waitUntil: 'networkidle' });

    // Every row in the index leads with a glyph carrying its state, so the
    // column is scanned rather than read.
    const rows = await page.locator(SEL.indexUnit).count();
    const glyphs = await page.locator(`${SEL.railLeft} .hylo-rail__glyph`).count();
    expect(glyphs).toBeGreaterThanOrEqual(rows);

    // And the deck's counts are bars rather than sentences.
    expect(await page.locator(`${SEL.railRight} .progress`).count()).toBeGreaterThan(0);

    await page.locator(SEL.mapUnitLink).first().click();
    // A unit's terms are their symbols rather than a list of definitions.
    expect(await page.locator(`${SEL.railRight} .hylo-rail__term`).count()).toBeGreaterThan(0);
  });

  // ---- The second round of faults ----

  test('the shell is the window, and the top bar starts where the index does', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 900 });
    await page.goto('./', { waitUntil: 'networkidle' });

    const edges = await page.evaluate(() => {
      const shell = document.querySelector('[data-hylo-shell]').getBoundingClientRect();
      const rail = document.querySelector('[data-rail="left"]').getBoundingClientRect();
      const deck = document.querySelector('[data-rail="right"]').getBoundingClientRect();
      const brand = document.querySelector('.site-nav__brand').getBoundingClientRect();
      const label = document.querySelector('[data-rail="left"] .section-label').getBoundingClientRect();
      return {
        shellLeft: Math.round(shell.x),
        shellRight: Math.round(window.innerWidth - shell.right),
        railLeft: Math.round(rail.x),
        deckRight: Math.round(window.innerWidth - deck.right),
        brandX: Math.round(brand.x),
        labelX: Math.round(label.x),
      };
    });

    // No dead ground down either edge, and the rails are flush to the window.
    expect(edges.shellLeft).toBe(0);
    expect(edges.shellRight).toBe(0);
    expect(edges.railLeft).toBe(0);
    expect(edges.deckRight).toBe(0);
    // And the wordmark sits on the same left edge as the index below it, which
    // is what a bar centred on an old 1280 column could not do.
    expect(Math.abs(edges.brandX - edges.labelX), 'the wordmark is adrift from the index').toBeLessThanOrEqual(1);
  });

  test('rail text is inset from both edges of its own panel', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });

    const insets = await page.evaluate(() => {
      const measure = (railSelector) => {
        const rail = document.querySelector(railSelector);
        const box = rail.getBoundingClientRect();
        const rows = [...rail.querySelectorAll('.hylo-rail__link, .hylo-rail__stat, .hylo-rail__reference, .section-label')];
        const left = Math.min(...rows.map((n) => n.getBoundingClientRect().left));
        const right = Math.max(...rows.map((n) => n.getBoundingClientRect().right));
        return { start: Math.round(left - box.left), end: Math.round(box.right - right) };
      };
      return { left: measure('[data-rail="left"]'), right: measure('[data-rail="right"]') };
    });

    // The first cut put the whole gap on one side, so the text hugged an edge
    // and the panel looked broken. Both sides now, and near enough equal.
    for (const [name, side] of Object.entries(insets)) {
      expect(side.start, `${name} rail text hugs the leading edge`).toBeGreaterThanOrEqual(12);
      expect(side.end, `${name} rail text hugs the trailing edge`).toBeGreaterThanOrEqual(12);
    }
  });

  test('each toggle rides its own rail edge and stays reachable when it closes', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });

    // Not in the top bar any more.
    expect(await page.locator('.site-nav .rail-toggle').count()).toBe(0);

    const edgeOf = async () => page.evaluate(() => {
      const toggle = document.querySelector('.rail-toggle--left').getBoundingClientRect();
      const rail = document.querySelector('[data-rail="left"]').getBoundingClientRect();
      return { toggleLeft: Math.round(toggle.x), toggleRight: Math.round(toggle.right), railEdge: Math.round(rail.right) };
    });

    const open = await edgeOf();
    // Straddling the boundary the collapse is about to move.
    expect(open.toggleLeft).toBeLessThan(open.railEdge);
    expect(open.toggleRight).toBeGreaterThan(open.railEdge);

    await page.locator(SEL.toggleLeft).click();
    await page.waitForTimeout(400);
    const closed = await edgeOf();

    // With the rail gone there is no edge to straddle, and an overhang would
    // hang half the button off the side of the window.
    expect(closed.toggleLeft, 'the toggle went off the edge of the window').toBeGreaterThanOrEqual(0);
    await expect(page.locator(SEL.toggleLeft)).toBeVisible();
    await page.locator(SEL.toggleLeft).click();
    await expect(page.locator(SEL.shell)).not.toHaveClass(/sidebar-left-collapsed/);
  });

  test('a place to go and a thing to learn are set in different faces', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });

    const faces = await page.evaluate(() => {
      const face = (selector) => getComputedStyle(document.querySelector(selector)).fontFamily;
      return {
        unit: face('[data-rail="left"] .hylo-rail__link:not(.hylo-rail__link--place) .hylo-rail__title'),
        place: face('[data-rail="left"] .hylo-rail__link--place .hylo-rail__title'),
        label: face('[data-rail="left"] .section-label'),
      };
    });

    // A unit is course content and takes the display face, as on the course
    // map. A destination is chrome and takes the monospace face, as in the top
    // bar. A rail set entirely in one face is the wall this replaced.
    expect(faces.unit).toContain('Newsreader');
    expect(faces.place).toContain('Martian Mono');
    expect(faces.label).toContain('Martian Mono');
    expect(faces.unit).not.toBe(faces.place);
  });

  test('a unit wears its state as a mark, in the one colour that means something', async ({ page }) => {
    await page.goto('./', { waitUntil: 'networkidle' });
    /* Nothing is written on a read, per BUILD.md section 5, so a fresh visit
     * has no key to patch. `normalise` fills in every branch left out here. */
    await page.evaluate((key) => {
      const now = new Date().toISOString();
      localStorage.setItem(key, JSON.stringify({
        version: 1,
        createdAt: now,
        lastSeenAt: now,
        units: { length: { status: 'done', doneAt: now, imperialRevealsUsed: 0, rollingAccuracy: [0.08] } },
      }));
    }, STATE_KEY);
    await page.reload({ waitUntil: 'networkidle' });

    const marks = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('[data-rail="left"] .hylo-rail__link')];
      const find = (title) => rows.find((row) => row.querySelector('.hylo-rail__title').textContent.trim() === title);
      const colour = (row) => getComputedStyle(row.querySelector('svg')).color;
      return { done: colour(find('Length')), untouched: colour(find('Mass')) };
    });

    // A finished unit takes the accent. One nobody has started stays quiet, so
    // a fresh course does not read as twenty marks demanding a look.
    expect(marks.done).not.toBe(marks.untouched);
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
