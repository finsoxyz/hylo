// Round trip tests for the store and the transfer panel.
//
// BUILD.md section 13, step 3: export, import and the restore code working
// end to end before any content exists. These drive the real page in a real
// browser rather than the modules in isolation, because the parts most likely
// to break are the browser ones: the download, the file reader, the base64
// of a string the learner typed.
//
// The transfer panel exists from build step 3, so unlike tests/smoke.spec.js
// this file does not wait on the session flow.
//
// Dev only. Never referenced by the site.

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

// The transfer panel was its own page through steps 3 to 7 and is a route on
// the single page from step 8. The module is what the gate now looks for.
const PANEL = fileURLToPath(new URL('../js/render/transfer.js', import.meta.url));
const ROUTE = './#/transfer';

// BUILD.md section 5. One versioned key, and the linter enforces the suffix.
const STATE_KEY = 'gradation.state.v1';

const SEL = {
  exportFile: '[data-testid="export-file"]',
  importFile: '[data-testid="import-file"]',
  merge: '[data-testid="apply-merge"]',
  replace: '[data-testid="apply-replace"]',
  makeCode: '[data-testid="make-code"]',
  restoreCode: '[data-testid="restore-code"]',
  applyCode: '[data-testid="apply-code"]',
  reset: '[data-testid="reset-state"]',
};

/**
 * A state with something in every branch, so a round trip that quietly drops
 * one is caught. The field task note carries an accented character and an
 * emoji: those are what break a naive btoa, and a note is free text the
 * learner typed, so it can hold anything.
 */
function sampleState(overrides = {}) {
  return {
    version: 1,
    createdAt: '2026-08-01T09:00:00.000Z',
    lastSeenAt: '2026-08-20T18:30:00.000Z',
    settings: { mode: 'auto', dailyTargetMinutes: 12, reducedMotion: true },
    tiers: { core: 'active', aviation: 'active', extended: 'locked' },
    units: {
      length: {
        status: 'learning',
        doneAt: null,
        imperialRevealsUsed: 3,
        rollingAccuracy: [0.94, 0.88, 0.97],
      },
    },
    anchors: {
      'length.ceiling': {
        introducedAt: '2026-08-02T09:00:00.000Z',
        ease: 2.4,
        intervalDays: 6,
        dueAt: '2026-08-26T09:00:00.000Z',
        reps: 5,
        lapses: 1,
        imperialShown: true,
      },
    },
    strategies: { chunking: { taught: true, reps: 9 } },
    sessions: [{ date: '2026-08-20', minutes: 11, drills: 14, meanError: 0.12 }],
    fieldTasks: {
      'length.pace-measurement': {
        completedAt: '2026-08-19T21:00:00.000Z',
        note: 'Mesuré dans le couloir, 74 cm par pas 📏',
      },
    },
    lastExportedAt: null,
    exportPromptDismissedAt: null,
    ...overrides,
  };
}

/** Load the page, then seed storage and reload so the store reads the seed. */
async function openWith(page, state) {
  await page.goto(ROUTE, { waitUntil: 'networkidle' });
  if (state !== null) {
    await page.evaluate(
      ([key, value]) => localStorage.setItem(key, JSON.stringify(value)),
      [STATE_KEY, state],
    );
  } else {
    await page.evaluate((key) => localStorage.removeItem(key), STATE_KEY);
  }
  await page.reload({ waitUntil: 'networkidle' });
}

async function storedState(page) {
  const raw = await page.evaluate((key) => localStorage.getItem(key), STATE_KEY);
  return raw === null ? null : JSON.parse(raw);
}

/** Everything except the timestamps the store touches on every write. */
function progress(state) {
  const { lastSeenAt, lastExportedAt, ...rest } = state;
  return rest;
}

test.describe('store and transfer', () => {
  test.skip(!existsSync(PANEL), 'the transfer panel does not exist yet (build step 3)');

  test('the panel renders with no console errors', async ({ page }) => {
    const errors = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', (error) => errors.push(error.message));

    await openWith(page, sampleState());

    await expect(page.locator('main')).toBeVisible();
    expect(errors, `the transfer panel logged errors:\n${errors.join('\n')}`).toEqual([]);
  });

  test('a state written by the store survives a reload', async ({ page }) => {
    await openWith(page, null);

    // Nothing is written on a read. BUILD.md section 5.
    expect(await storedState(page), 'the store wrote to storage without being changed').toBeNull();

    await page.evaluate(async () => {
      const { store } = await import('./js/store.js');
      store.update((state) => {
        state.units.length = { status: 'learning', doneAt: null, imperialRevealsUsed: 0, rollingAccuracy: [0.9] };
        return state;
      });
      store.flush();
    });

    const written = await storedState(page);
    expect(written, `nothing was written to ${STATE_KEY}`).not.toBeNull();
    expect(written.version).toBe(1);

    await page.reload({ waitUntil: 'networkidle' });
    const after = await storedState(page);
    expect(after.units.length.status).toBe('learning');
  });

  test('export writes a file that imports back unchanged', async ({ page }) => {
    const seed = sampleState();
    await openWith(page, seed);

    const download = await Promise.all([
      page.waitForEvent('download'),
      page.locator(SEL.exportFile).click(),
    ]).then(([event]) => event);

    expect(download.suggestedFilename()).toMatch(/^gradation-\d{4}-\d{2}-\d{2}\.json$/);

    const path = await download.path();
    const text = readFileSync(path, 'utf8');
    const exported = JSON.parse(text);
    expect(progress(exported), 'the exported file does not match what was saved').toEqual(progress(seed));

    // Wipe the device, then read the file back into an empty state.
    await openWith(page, null);
    await page.locator(SEL.importFile).setInputFiles(path);
    await expect(page.locator(SEL.merge)).toBeVisible();
    await page.locator(SEL.merge).click();

    const restored = await storedState(page);
    expect(progress(restored), 'the round trip did not restore the state').toEqual(progress(seed));
    expect(
      restored.fieldTasks['length.pace-measurement'].note,
      'the field task note did not survive the round trip',
    ).toBe(seed.fieldTasks['length.pace-measurement'].note);
  });

  test('a restore code goes out and comes back whole', async ({ page }) => {
    const seed = sampleState();
    await openWith(page, seed);

    await page.locator(SEL.makeCode).click();
    const code = await page.locator(SEL.restoreCode).inputValue();
    expect(code.length, 'no restore code was produced').toBeGreaterThan(0);
    expect(code, 'a restore code must be base64 with no line breaks').toMatch(/^[A-Za-z0-9+/=]+$/);

    await openWith(page, null);
    await page.locator(SEL.restoreCode).fill(code);
    await page.locator(SEL.applyCode).click();
    await expect(page.locator(SEL.merge)).toBeVisible();
    await page.locator(SEL.merge).click();

    const restored = await storedState(page);
    expect(progress(restored), 'the restore code did not carry the state back').toEqual(progress(seed));
  });

  test('a damaged restore code is refused and changes nothing', async ({ page }) => {
    const seed = sampleState();
    await openWith(page, seed);

    await page.locator(SEL.restoreCode).fill('this is not a restore code');
    await page.locator(SEL.applyCode).click();

    await expect(page.locator(SEL.merge)).toBeHidden();
    const after = await storedState(page);
    expect(progress(after), 'a bad code changed the saved state').toEqual(progress(seed));
  });

  test('merging never turns an imperial reveal back on', async ({ page }) => {
    // The device has already shown the reveal for this anchor and has finished
    // the unit. The incoming file is older and says neither happened.
    // BUILD.md section 3, rules 2 and 4: both are one way.
    const here = sampleState({
      units: {
        length: { status: 'done', doneAt: '2026-08-18T09:00:00.000Z', imperialRevealsUsed: 7, rollingAccuracy: [0.95] },
      },
      anchors: {
        'length.ceiling': {
          introducedAt: '2026-08-02T09:00:00.000Z',
          ease: 2.4,
          intervalDays: 6,
          dueAt: '2026-08-26T09:00:00.000Z',
          reps: 5,
          lapses: 1,
          imperialShown: true,
        },
      },
    });

    const stale = sampleState({
      lastSeenAt: '2026-08-25T10:00:00.000Z',
      units: {
        length: { status: 'learning', doneAt: null, imperialRevealsUsed: 1, rollingAccuracy: [0.6] },
      },
      anchors: {
        'length.ceiling': {
          introducedAt: '2026-08-02T09:00:00.000Z',
          ease: 2.5,
          intervalDays: 1,
          dueAt: '2026-08-10T09:00:00.000Z',
          reps: 2,
          lapses: 0,
          imperialShown: false,
        },
      },
    });

    await openWith(page, here);

    const merged = await page.evaluate(async (incoming) => {
      const { store } = await import('./js/store.js');
      const { mergeStates } = await import('./js/transfer.js');
      const next = mergeStates(store.read(), incoming);
      store.replace(next);
      store.flush();
      return next;
    }, stale);

    expect(
      merged.anchors['length.ceiling'].imperialShown,
      'merging an older file brought an imperial reveal back for an anchor that already had one',
    ).toBe(true);
    expect(merged.units.length.status, 'merging an older file undid a finished unit').toBe('done');
    expect(merged.units.length.doneAt).toBe('2026-08-18T09:00:00.000Z');
    expect(merged.units.length.imperialRevealsUsed).toBe(7);
    expect(merged.anchors['length.ceiling'].reps).toBe(5);
  });

  test('an unreadable stored value is kept rather than overwritten', async ({ page }) => {
    await page.goto(ROUTE, { waitUntil: 'networkidle' });
    await page.evaluate((key) => localStorage.setItem(key, '{ not json'), STATE_KEY);
    await page.reload({ waitUntil: 'networkidle' });

    // The panel still works, on a fresh state.
    await expect(page.locator('main')).toBeVisible();

    const recovered = await page.evaluate((key) => localStorage.getItem(`${key}.recovered`), STATE_KEY);
    expect(recovered, 'the unreadable value was thrown away instead of being kept').toBe('{ not json');
  });

  test('a state from a future version is refused rather than downgraded', async ({ page }) => {
    await openWith(page, sampleState({ version: 99 }));

    const recovered = await page.evaluate((key) => localStorage.getItem(`${key}.recovered`), STATE_KEY);
    expect(recovered, 'a newer state was silently accepted').not.toBeNull();
    expect(JSON.parse(recovered).version).toBe(99);
  });

  test('reset clears the device', async ({ page }) => {
    await openWith(page, sampleState());
    page.on('dialog', (dialog) => dialog.accept());

    await page.locator(SEL.reset).click();

    const after = await storedState(page);
    expect(Object.keys(after.units)).toEqual([]);
    expect(Object.keys(after.anchors)).toEqual([]);
    expect(after.sessions).toEqual([]);
  });
});
