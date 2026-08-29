// Tests for the teaching visuals.
//
// BUILD.md section 6 gives every `explain` segment an inline SVG built against
// the design tokens, and section 14 makes it an acceptance criterion. The
// renderer lives in js/visuals/ and turns the `visualSpec` on a lesson into a
// drawing; the specifications were written for a person with a pen, so most of
// what can go wrong here is a specification the renderer reads differently
// from the way it was meant.
//
// What is pinned down:
//
//   1. a teaching screen in the real session carries its drawing, in the right
//      place, with a title and a description an assistive technology can read
//   2. every one of the course's specifications draws, at both layouts, with
//      no console error and no broken geometry
//   3. no drawing writes an imperial figure outside the aviation tier, and
//      none writes an em dash
//   4. a drawing never pushes its column sideways at 380px
//
// The second of those runs against tools/gallery.html, which renders the whole
// course on one page. That file is a verification tool and ships nowhere.
//
// Dev only. Never referenced by the site.

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { findImperialTokens } from '../tools/patterns.mjs';
import { knownKinds } from '../js/visuals/registry.js';
import { STATE_KEY } from '../js/store.js';

const INDEX = fileURLToPath(new URL('../index.html', import.meta.url));
const GALLERY = fileURLToPath(new URL('../tools/gallery.html', import.meta.url));
const VISUALS = fileURLToPath(new URL('../js/visuals/index.js', import.meta.url));

const SEL = {
  visual: '[data-testid="visual"]',
  galleryHeading: '[data-testid="gallery-heading"]',
  galleryItem: '[data-testid="gallery-item"]',
  galleryMissing: '[data-testid="gallery-missing"]',
};

/** Open the gallery and wait for it to have rendered the whole course. */
async function openGallery(page) {
  await page.goto('./tools/gallery.html');
  const heading = page.locator(SEL.galleryHeading);
  await expect(heading).toBeVisible();
  await expect.poll(async () => (await heading.getAttribute('data-specs')) ?? '0').not.toBe('0');
  return heading;
}

function watchErrors(page) {
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

/** Everything the drawings on the page have written, as one string per figure. */
function readVisualText(page) {
  return page.locator(SEL.visual).evaluateAll((figures) => figures.map((figure) => ({
    kind: figure.dataset.kind,
    name: figure.dataset.visual,
    tier: figure.closest('[data-tier]')?.dataset.tier ?? '',
    text: [...figure.querySelectorAll('text')].map((node) => node.textContent).join(' '),
  })));
}

test.describe('the teaching visuals', () => {
  test.skip(!existsSync(INDEX), 'index.html does not exist yet');
  test.skip(!existsSync(VISUALS), 'js/visuals/ does not exist yet');

  test.beforeEach(async ({ page }) => {
    await page.addInitScript((key) => window.localStorage.removeItem(key), STATE_KEY);
  });

  test('a teaching screen carries its drawing, after the reading', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('./#/session');

    const surface = page.locator('.lesson');
    await expect(surface).toBeVisible();

    const figure = surface.locator(SEL.visual);
    await expect(figure).toHaveCount(1);

    const drawing = figure.locator('svg');
    await expect(drawing).toHaveAttribute('role', 'img');
    /* The two things a screen reader needs. The title names the drawing and
     * the description carries what is in it, built from the elements rather
     * than from the authoring note. */
    expect((await drawing.locator('title').textContent())?.trim().length).toBeGreaterThan(0);
    expect((await drawing.locator('desc').textContent())?.trim().length).toBeGreaterThan(20);

    /* It sits after the prose and before anything the lesson lists, which is
     * the one placement rule the specifications do not carry themselves. */
    const positions = await surface.evaluate((node) => {
      const children = [...node.children];
      return {
        lastProse: children.findLastIndex((child) => child.classList.contains('prose')),
        visual: children.findIndex((child) => child.matches('[data-testid="visual"]')),
        actions: children.findIndex((child) => child.classList.contains('session-actions')),
      };
    });
    expect(positions.visual).toBeGreaterThan(positions.lastProse);
    expect(positions.visual).toBeLessThan(positions.actions);

    expect(errors).toEqual([]);
  });

  test('every specification in the course draws, at both layouts', async ({ page }) => {
    test.skip(!existsSync(GALLERY), 'tools/gallery.html does not exist yet');

    for (const width of [1280, 380]) {
      const errors = watchErrors(page);
      await page.setViewportSize({ width, height: 900 });
      const heading = await openGallery(page);

      const drawn = Number(await heading.getAttribute('data-drawn'));
      const specs = Number(await heading.getAttribute('data-specs'));
      const failures = (await heading.getAttribute('data-failures')) ?? '';

      expect(failures, `at ${width}px`).toBe('');
      expect(drawn, `at ${width}px, every specification draws`).toBe(specs);
      expect(specs).toBeGreaterThan(40);
      await expect(page.locator(SEL.galleryMissing)).toHaveCount(0);

      /* Geometry that did not resolve to a number shows up as an attribute a
       * browser silently ignores, so the drawing looks merely wrong rather
       * than broken. This is the check that catches it. */
      const broken = await page.evaluate(() => {
        const found = [];
        for (const node of document.querySelectorAll('svg *')) {
          for (const attribute of node.attributes) {
            if (/NaN|undefined|Infinity/.test(attribute.value)) {
              found.push(`${node.tagName}.${attribute.name}=${attribute.value}`);
            }
          }
        }
        return found;
      });
      expect(broken, `at ${width}px`).toEqual([]);

      /* SVG does not wrap or clip text, so a label the layout did not leave
       * room for hangs outside the drawing instead of failing loudly. This
       * measures every run of text against the viewBox it was placed in. */
      const spilled = await page.evaluate(() => {
        const found = [];
        for (const figure of document.querySelectorAll('[data-testid="visual"]')) {
          const svg = figure.querySelector('svg');
          if (!svg) continue;
          const box = svg.viewBox.baseVal;
          for (const node of svg.querySelectorAll('text')) {
            const bounds = node.getBBox();
            if (bounds.x < -1 || bounds.x + bounds.width > box.width + 1) {
              found.push(`${figure.dataset.visual}: ${node.textContent.slice(0, 30)}`);
            }
          }
        }
        return found;
      });
      expect(spilled, `at ${width}px`).toEqual([]);

      /* Nothing a drawing does may push the page sideways. */
      const overflowing = await page.evaluate(() => {
        const wide = [];
        for (const figure of document.querySelectorAll('[data-testid="visual"]')) {
          const svg = figure.querySelector('svg');
          if (svg && svg.getBoundingClientRect().width > figure.getBoundingClientRect().width + 1) {
            wide.push(figure.dataset.visual);
          }
        }
        return wide;
      });
      expect(overflowing, `at ${width}px`).toEqual([]);

      expect(errors, `at ${width}px`).toEqual([]);
    }
  });

  test('no drawing sets two runs of text on top of one another', async ({ page }) => {
    test.skip(!existsSync(GALLERY), 'tools/gallery.html does not exist yet');

    /* SVG stacks text silently: two labels at the same place are drawn one
     * over the other and the drawing merely looks wrong. Every case this
     * caught was a row sized from an assumption about the type rather than
     * from the type, or a set of marks closer together than the words naming
     * them. The tolerance is two user units, which is under half the ink of
     * the smallest overlap any of them produced and above the rounding the
     * browser does on a box that only touches its neighbour. */
    for (const width of [1280, 900, 380]) {
      await page.setViewportSize({ width, height: 900 });
      await openGallery(page);

      const stacked = await page.evaluate(() => {
        const found = [];
        for (const figure of document.querySelectorAll('[data-testid="visual"]')) {
          const runs = [...figure.querySelectorAll('svg text')].map((node) => ({
            text: node.textContent.slice(0, 24),
            box: node.getBBox(),
          }));
          for (let i = 0; i < runs.length; i += 1) {
            for (let j = i + 1; j < runs.length; j += 1) {
              const a = runs[i].box;
              const b = runs[j].box;
              const across = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
              const down = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
              if (across > 2 && down > 2) {
                found.push(`${figure.dataset.visual}: "${runs[i].text}" over "${runs[j].text}"`);
              }
            }
          }
        }
        return found;
      });

      expect(stacked, `at ${width}px`).toEqual([]);
    }
  });

  test('a dated timeline writes every label against its own mark', async ({ page }) => {
    test.skip(!existsSync(GALLERY), 'tools/gallery.html does not exist yet');

    /* The metre timeline is the case that named this rule. Two of its three
     * events carry a figure in their detail, which the general reading of a
     * specification takes for the element's quantity; that left them off the
     * dated axis entirely, in a list down the left margin, with their figures
     * flushed to the opposite edge. Each run of text belongs on the tick of
     * the event it describes, with the anchor written out. */
    for (const width of [1280, 380]) {
      await page.setViewportSize({ width, height: 900 });
      await openGallery(page);

      const drawing = page.locator('[data-visual="length.meridian-to-light"] svg');
      await expect(drawing, `at ${width}px`).toHaveCount(1);

      const runs = await drawing.evaluate((svg) => {
        const ticks = [...svg.querySelectorAll('.visual__tick')].map((node) => Number(node.getAttribute('x1')));
        const plain = (value) => value.replace(/\u00a0/g, ' ');
        const wanted = ['1791 definition', '1799 bar', '1983 definition', '0.2 mm', '299 792 458 s'];
        return [...svg.querySelectorAll('text')]
          .filter((node) => wanted.includes(plain(node.textContent)))
          .map((node) => ({
            text: plain(node.textContent),
            anchor: node.getAttribute('text-anchor'),
            onMark: ticks.some((x) => Math.abs(x - Number(node.getAttribute('x'))) < 0.5),
          }));
      });

      expect(runs.map((run) => run.text).sort(), `at ${width}px`).toEqual([
        '0.2 mm',
        '1791 definition',
        '1799 bar',
        '1983 definition',
        '299 792 458 s',
      ]);
      expect(runs.filter((run) => !run.onMark), `at ${width}px`).toEqual([]);
      expect(runs.filter((run) => !run.anchor), `at ${width}px`).toEqual([]);
    }
  });

  test('a drawing is sized from its own column rather than from the window', async ({ page }) => {
    /* A viewBox is scaled into the box it is given, so the size the type comes
     * out at follows the reading column and not the window. The two part
     * company between 860 and 900px, where the column has already reached its
     * cap while a `(min-width: 900px)` query still reads narrow: the drawing
     * built for a 420 unit box was stretched into 680 of them and set its
     * labels at 24px, against 12.8px on either side of that band. */
    const measured = [];
    for (const width of [1280, 1024, 880, 760, 600, 380]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('./#/session');

      const drawing = page.locator(SEL.visual).locator('svg');
      await expect(drawing, `at ${width}px`).toHaveCount(1);

      measured.push({
        width,
        label: await drawing.evaluate((svg) => {
          const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
          const label = svg.querySelector('.visual__text--label');
          return Number(label.getAttribute('font-size')) * scale;
        }),
      });
    }

    /* docs/DESIGN.md section 2: nothing below 9px renders anywhere, and
     * BUILD.md section 12 supports the course down to 380px. */
    const small = measured.filter((entry) => entry.label < 9);
    expect(small, 'every supported width clears the 9px type floor').toEqual([]);

    /* Narrowing the window never makes the type in a drawing grow. A drawing
     * that reads at one width and shouts at the next is the bug this covers,
     * whichever direction it jumps in. */
    const growing = measured
      .slice(1)
      .filter((entry, index) => entry.label > measured[index].label + 1.5)
      .map((entry) => `${entry.width}px sets its labels at ${entry.label.toFixed(1)}px`);
    expect(growing, 'a narrower window never enlarges a drawing').toEqual([]);
  });

  test('every kind the course uses has a drawing registered for it', async ({ page }) => {
    test.skip(!existsSync(GALLERY), 'tools/gallery.html does not exist yet');
    await openGallery(page);

    const used = await page.locator(SEL.galleryItem).evaluateAll(
      (nodes) => [...new Set(nodes.map((node) => node.dataset.kind))],
    );
    expect(used.length).toBeGreaterThan(0);
    const known = new Set(knownKinds());
    expect(used.filter((kind) => !known.has(kind))).toEqual([]);
  });

  test('no drawing writes an imperial figure outside the aviation tier', async ({ page }) => {
    test.skip(!existsSync(GALLERY), 'tools/gallery.html does not exist yet');
    await openGallery(page);

    const drawings = await readVisualText(page);
    expect(drawings.length).toBeGreaterThan(40);

    const offenders = [];
    for (const drawing of drawings) {
      /* BUILD.md section 3, rule 5. The aviation tier operates in feet and
       * knots and is exempt; nothing else in the product may show either. */
      if (drawing.tier === 'aviation') continue;
      const found = findImperialTokens(drawing.text);
      if (found.length > 0) offenders.push(`${drawing.name}: ${found.join(', ')}`);
    }
    expect(offenders).toEqual([]);

    // CLAUDE.md rule 8. No em dash anywhere, including inside a drawing.
    const dashes = drawings.filter((drawing) => /[—―]/.test(drawing.text)).map((drawing) => drawing.name);
    expect(dashes).toEqual([]);
  });

  test('every figure a drawing sets renders in the monospace face', async ({ page }) => {
    test.skip(!existsSync(GALLERY), 'tools/gallery.html does not exist yet');
    await openGallery(page);

    /* docs/DESIGN.md section 10, the rule with no exceptions. A measured value
     * is monospace wherever it appears, and a diagram is not an exception. */
    const wrongFace = await page.evaluate(() => {
      const found = [];
      for (const node of document.querySelectorAll('.visual__text--value')) {
        const family = window.getComputedStyle(node).fontFamily;
        if (!/Martian Mono|monospace/i.test(family)) found.push(`${node.textContent}: ${family}`);
      }
      return found;
    });
    expect(wrongFace).toEqual([]);
  });
});
