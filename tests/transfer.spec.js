// Round trip tests for the store and the transfer panel.
//
// BUILD.md section 13, step 3: export, import and the restore code working
// end to end before any content exists. These drive the real page in a real
// browser rather than the modules in isolation, because the parts most likely
// to break are the browser ones: the download, the file reader, the base64
// of a string the learner typed.
//
// Step 7 extends the file rather than replacing it. What it adds is the half
// the panel could not reach before: the practice record the session writes,
// the field task report, the export offer, and the schema the session flow
// grew at steps 5 and 6, which a merge used to drop or desynchronise. The node
// only cases follow the precedent in tests/estimator.spec.js and run in the
// same `npm run check` step as the browser ones.
//
// The transfer panel exists from build step 3, so unlike tests/smoke.spec.js
// this file does not wait on the session flow.
//
// Dev only. Never referenced by the site.

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { normalise } from '../js/store.js';
import { mergeStates } from '../js/transfer.js';
import {
  discardActiveSession,
  forgetFieldTask,
  hasActiveSession,
  recordFieldTask,
  recordSession,
  removeSession,
  setSession,
} from '../js/session.js';

const PAGE = fileURLToPath(new URL('../transfer.html', import.meta.url));
const INDEX = fileURLToPath(new URL('../index.html', import.meta.url));
// The session sync cases walk a real session, so they need the flow that
// arrives at build step 6, exactly as tests/smoke.spec.js does.
const SESSION = fileURLToPath(new URL('../js/render/session.js', import.meta.url));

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
  discard: '[data-testid="discard-session"]',
  offer: '[data-testid="export-offer"]',
  dismissOffer: '[data-testid="dismiss-export-offer"]',
  sessionRows: '[data-testid="session-rows"]',
  sessionDate: '[data-testid="session-date"]',
  sessionMinutes: '[data-testid="session-minutes"]',
  sessionDrills: '[data-testid="session-drills"]',
  saveSession: '[data-testid="save-session"]',
  removeSession: '[data-testid="remove-session"]',
  fieldTasks: '[data-testid="field-tasks"]',
  fieldNote: '[data-testid="field-note"]',
  saveFieldTask: '[data-testid="save-field-task"]',
  importNote: '[data-import-note]',
  begin: '[data-testid="begin-session"]',
  rangeChip: '[data-testid="range-chip"]',
  valueDial: '[data-testid="value-dial"]',
  submit: '[data-testid="submit-estimate"]',
  next: '[data-testid="next-item"]',
  finishBlock: '[data-testid="finish-block"]',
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
    activeSession: null,
    ...overrides,
  };
}

/** A session left part way through, in the shape js/session.js writes. */
function samplePlan(overrides = {}) {
  return {
    startedAt: '2026-08-20T18:00:00.000Z',
    stepIds: ['length.wall', 'length.ceiling-height', 'temperature.morning'],
    cursor: 1,
    answers: { 'length.wall': { guess: 3 } },
    ...overrides,
  };
}

/** Load the page, then seed storage and reload so the store reads the seed. */
async function openWith(page, state) {
  await page.goto('./transfer.html', { waitUntil: 'networkidle' });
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

/* ------------------------------------------------------------------------ */
/* The practice record                                                       */
/* ------------------------------------------------------------------------ */

test.describe('the practice record', () => {
  test('a second block on one day lengthens the day rather than adding another', () => {
    const state = { sessions: [] };
    recordSession(state, { date: '2026-08-20', minutes: 11, drills: 12, meanError: 0.20 });
    recordSession(state, { date: '2026-08-20', minutes: 6, drills: 4, meanError: 0.10 });

    expect(state.sessions, 'two blocks on one day wrote two rows').toHaveLength(1);
    expect(state.sessions[0].minutes).toBe(17);
    expect(state.sessions[0].drills).toBe(16);
    // Weighted by drills, not a plain average of the two means: twelve drills
    // at 0.20 and four at 0.10 is 0.175, where a plain average would say 0.15.
    expect(state.sessions[0].meanError).toBeCloseTo(0.175, 10);
  });

  test('the record stays in date order however the days arrive', () => {
    const state = { sessions: [] };
    for (const date of ['2026-08-22', '2026-08-19', '2026-08-21']) {
      recordSession(state, { date, minutes: 5, drills: 5, meanError: 0.1 });
    }
    expect(state.sessions.map((row) => row.date)).toEqual(['2026-08-19', '2026-08-21', '2026-08-22']);
  });

  test('a day with no drills carries no mean miss rather than a zero', () => {
    // A zero would read as a day of perfect answers, which is the opposite of
    // what a day with nothing scored means.
    const state = { sessions: [] };
    recordSession(state, { date: '2026-08-20', minutes: 9, drills: 0, meanError: 0.4 });
    expect(state.sessions[0].meanError).toBeNull();
  });

  test('a day recorded with no mean miss keeps none, however many drills it holds', () => {
    // `Number(null)` is 0, so a mean read by coercion turns a day carrying no
    // accuracy figure into a day of perfect answers.
    const state = { sessions: [] };
    recordSession(state, { date: '2026-08-20', minutes: 30, drills: 12, meanError: null });
    expect(state.sessions[0].meanError).toBeNull();

    setSession(state, { date: '2026-08-21', minutes: 30, drills: 12 });
    expect(state.sessions.find((row) => row.date === '2026-08-21').meanError).toBeNull();
  });

  test('a self reported day replaces the figures rather than adding to them', () => {
    const state = { sessions: [{ date: '2026-08-20', minutes: 40, drills: 12, meanError: 0.2 }] };
    setSession(state, { date: '2026-08-20', minutes: 11, drills: 12 });

    expect(state.sessions).toHaveLength(1);
    expect(state.sessions[0].minutes, 'a correction added itself to what it was correcting').toBe(11);
  });

  test('a day can be taken out, and taking out a day that is not there changes nothing', () => {
    const state = { sessions: [{ date: '2026-08-20', minutes: 11, drills: 12, meanError: 0.2 }] };
    expect(removeSession(state, '2026-08-19')).toBe(false);
    expect(state.sessions).toHaveLength(1);
    expect(removeSession(state, '2026-08-20')).toBe(true);
    expect(state.sessions).toEqual([]);
  });

  test('a day of practice needs a date', () => {
    expect(() => recordSession({ sessions: [] }, { minutes: 5 })).toThrow(/date/);
    expect(() => setSession({ sessions: [] }, { date: '', minutes: 5 })).toThrow(/date/);
  });
});

/* ------------------------------------------------------------------------ */
/* Field tasks                                                               */
/* ------------------------------------------------------------------------ */

test.describe('field task self reporting', () => {
  test('reporting writes the note and the day it was done', () => {
    const state = { fieldTasks: {} };
    recordFieldTask(state, 'length.pace-measure', '74 cm per step, measured down the hallway');

    const row = state.fieldTasks['length.pace-measure'];
    expect(row.note).toBe('74 cm per step, measured down the hallway');
    expect(Number.isNaN(Date.parse(row.completedAt)), 'no usable date was written').toBe(false);
  });

  test('reporting again changes the note and leaves the day alone', () => {
    const state = { fieldTasks: {} };
    recordFieldTask(state, 'length.pace-measure', 'first go');
    const first = state.fieldTasks['length.pace-measure'].completedAt;

    recordFieldTask(state, 'length.pace-measure', 'measured it properly the second time');
    expect(state.fieldTasks['length.pace-measure'].note).toBe('measured it properly the second time');
    expect(state.fieldTasks['length.pace-measure'].completedAt, 'the day it was done moved').toBe(first);
  });

  test('a report can be withdrawn, so the task is offered again', () => {
    const state = { fieldTasks: {} };
    recordFieldTask(state, 'length.room-check', 'paced it');
    expect(forgetFieldTask(state, 'length.room-check')).toBe(true);
    expect(state.fieldTasks['length.room-check']).toBeUndefined();
    expect(forgetFieldTask(state, 'length.room-check')).toBe(false);
  });
});

/* ------------------------------------------------------------------------ */
/* The schema the session flow writes                                        */
/* ------------------------------------------------------------------------ */

test.describe('normalising a state', () => {
  test('a session in progress that cannot be read is dropped and reported', () => {
    // Left as it was, `createSession` reads `stepIds` off whatever is here and
    // fails somewhere inside the resume rather than at the door.
    for (const bad of [5, 'resuming', [], { cursor: 2 }, { stepIds: [1, 2] }]) {
      const { state, repairs } = normalise(sampleState({ activeSession: bad }));
      expect(state.activeSession, `an unusable activeSession survived: ${JSON.stringify(bad)}`).toBeNull();
      expect(repairs.join(' ')).toMatch(/session in progress/);
    }
  });

  test('a real session in progress is carried through untouched', () => {
    const plan = samplePlan();
    const { state, repairs } = normalise(sampleState({ activeSession: plan }));
    expect(state.activeSession).toEqual(plan);
    expect(repairs).toEqual([]);
  });

  test('a state with no session in progress reports nothing', () => {
    const { repairs } = normalise(sampleState());
    expect(repairs).toEqual([]);
  });
});

/* ------------------------------------------------------------------------ */
/* Merging what steps 5 and 6 added                                          */
/* ------------------------------------------------------------------------ */

test.describe('merging the session schema', () => {
  test('a merge keeps this device\'s session in progress and never the incoming one', () => {
    const mine = sampleState({ activeSession: samplePlan() });
    const theirs = sampleState({ activeSession: samplePlan({ stepIds: ['temperature.noon'], cursor: 0 }) });

    // The incoming cursor points into an item list the other device built.
    expect(mergeStates(mine, theirs).activeSession).toEqual(mine.activeSession);
    expect(mergeStates(sampleState(), theirs).activeSession).toBeNull();
  });

  test('the accuracy window and the days it was collected on come from one side', () => {
    // They are parallel arrays over the same twelve drills. Split across two
    // devices, `isUnitDone` counts sessions that produced none of those scores.
    const mine = sampleState({
      units: {
        length: {
          status: 'done',
          doneAt: '2026-08-18T09:00:00.000Z',
          rollingAccuracy: [0.05, 0.06, 0.07],
          rollingSessions: ['2026-08-16', '2026-08-17', '2026-08-18'],
        },
      },
    });
    const theirs = sampleState({
      units: {
        length: {
          status: 'learning',
          rollingAccuracy: [0.4],
          rollingSessions: ['2026-08-10'],
        },
      },
    });

    const merged = mergeStates(mine, theirs).units.length;
    expect(merged.rollingAccuracy).toEqual(mine.units.length.rollingAccuracy);
    expect(
      merged.rollingSessions,
      'the scores came from one device and the days they were given on from the other',
    ).toEqual(mine.units.length.rollingSessions);
  });

  test('a lesson read on either device stays read', () => {
    const mine = sampleState({ units: { length: { status: 'learning', lessonsSeen: ['length.metre', 'length.chunking'] } } });
    const theirs = sampleState({ units: { length: { status: 'learning', lessonsSeen: ['length.metre', 'length.bands'] } } });

    const seen = mergeStates(mine, theirs).units.length.lessonsSeen;
    expect([...seen].sort()).toEqual(['length.bands', 'length.chunking', 'length.metre']);
  });

  test('the last time an anchor was tested takes the later of the two', () => {
    const anchor = (lastTestedAt, reps) => ({
      introducedAt: '2026-08-02T09:00:00.000Z',
      ease: 2.4,
      intervalDays: 6,
      dueAt: '2026-08-26T09:00:00.000Z',
      lastTestedAt,
      reps,
      lapses: 0,
      imperialShown: false,
    });

    const mine = sampleState({ anchors: { 'length.ceiling': anchor('2026-08-24T09:00:00.000Z', 9) } });
    const theirs = sampleState({ anchors: { 'length.ceiling': anchor('2026-08-11T09:00:00.000Z', 2) } });

    // The scheduler falls back to the least recently tested anchors, so taking
    // the incoming stale date would put a fresh anchor at the head of the queue.
    expect(mergeStates(mine, theirs).anchors['length.ceiling'].lastTestedAt).toBe('2026-08-24T09:00:00.000Z');
    expect(mergeStates(theirs, mine).anchors['length.ceiling'].lastTestedAt).toBe('2026-08-24T09:00:00.000Z');
  });

  test('two devices practising on one day merge into one day', () => {
    const mine = sampleState({ sessions: [{ date: '2026-08-20', minutes: 11, drills: 14, meanError: 0.12 }] });
    const theirs = sampleState({ sessions: [{ date: '2026-08-21', minutes: 9, drills: 8, meanError: 0.2 }] });

    const merged = mergeStates(mine, theirs).sessions;
    expect(merged.map((row) => row.date)).toEqual(['2026-08-20', '2026-08-21']);
  });
});

test.describe('the session in progress', () => {
  test('throwing it away leaves every answer already given', () => {
    const state = sampleState({ activeSession: samplePlan() });
    expect(hasActiveSession(state)).toBe(true);

    expect(discardActiveSession(state)).toBe(true);
    expect(state.activeSession).toBeNull();
    expect(hasActiveSession(state)).toBe(false);
    expect(Object.keys(state.units), 'discarding a session took progress with it').toEqual(['length']);
    expect(state.anchors['length.ceiling'].reps).toBe(5);
  });

  test('an empty plan does not count as a session in progress', () => {
    expect(hasActiveSession(sampleState({ activeSession: samplePlan({ stepIds: [] }) }))).toBe(false);
    expect(hasActiveSession(sampleState())).toBe(false);
  });
});

test.describe('store and transfer', () => {
  test.skip(!existsSync(PAGE), 'the transfer panel does not exist yet (build step 3)');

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
    await page.goto('./transfer.html', { waitUntil: 'networkidle' });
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

  /* ---- Export ---- */

  test('an export carries everything the session flow writes', async ({ page }) => {
    // The fields steps 5 and 6 added are the ones a round trip is most likely
    // to drop, because none of them existed when the panel was written.
    const seed = sampleState({
      activeSession: samplePlan(),
      units: {
        length: {
          status: 'learning',
          doneAt: null,
          imperialRevealsUsed: 3,
          rollingAccuracy: [0.05, 0.06, 0.07],
          rollingSessions: ['2026-08-18', '2026-08-19', '2026-08-20'],
          lessonsSeen: ['length.metre', 'length.chunking'],
        },
      },
      anchors: {
        'length.ceiling': {
          introducedAt: '2026-08-02T09:00:00.000Z',
          ease: 2.4,
          intervalDays: 6,
          dueAt: '2026-08-26T09:00:00.000Z',
          lastTestedAt: '2026-08-20T09:00:00.000Z',
          reps: 5,
          lapses: 1,
          imperialShown: true,
        },
      },
    });
    await openWith(page, seed);

    const download = await Promise.all([
      page.waitForEvent('download'),
      page.locator(SEL.exportFile).click(),
    ]).then(([event]) => event);

    const exported = JSON.parse(readFileSync(await download.path(), 'utf8'));
    expect(progress(exported), 'the export dropped part of what a session writes').toEqual(progress(seed));
    expect(exported.activeSession).toEqual(seed.activeSession);
    expect(exported.units.length.rollingSessions).toEqual(seed.units.length.rollingSessions);
    expect(exported.units.length.lessonsSeen).toEqual(seed.units.length.lessonsSeen);
    expect(exported.anchors['length.ceiling'].lastTestedAt).toBe('2026-08-20T09:00:00.000Z');
  });

  test('the export offer appears after a fortnight and can be waved away', async ({ page }) => {
    // BUILD.md section 5: every 14 days of active use, dismissible, and never
    // modal on launch. Dismissing buys another fortnight rather than ending it.
    const stale = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000).toISOString();
    await openWith(page, sampleState({ createdAt: stale, lastExportedAt: null, exportPromptDismissedAt: null }));

    await expect(page.locator(SEL.offer)).toBeVisible();
    await page.locator(SEL.dismissOffer).click();
    await expect(page.locator(SEL.offer)).toBeHidden();

    const after = await storedState(page);
    expect(Number.isNaN(Date.parse(after.exportPromptDismissedAt)), 'the dismissal was not written').toBe(false);

    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator(SEL.offer), 'the offer came back the moment the page reloaded').toBeHidden();
  });

  test('a fresh device is not asked to export anything', async ({ page }) => {
    await openWith(page, null);
    await expect(page.locator(SEL.offer)).toBeHidden();
  });

  /* ---- Import ---- */

  // Every one of these must be refused with a message the learner can read,
  // and must leave what is on the device exactly as it was.
  const BAD_IMPORTS = [
    ['not JSON at all', 'this is not a saved state'],
    ['no version', JSON.stringify({ units: {}, anchors: {} })],
    ['a version from a later build', JSON.stringify(sampleState({ version: 99 }))],
    ['a version below the first one', JSON.stringify(sampleState({ version: 0 }))],
    ['a version that is not a number', JSON.stringify(sampleState({ version: 'one' }))],
    ['a state that is not an object', JSON.stringify(['length', 'temperature'])],
  ];

  for (const [what, text] of BAD_IMPORTS) {
    test(`an import carrying ${what} is refused and changes nothing`, async ({ page }) => {
      const seed = sampleState();
      await openWith(page, seed);

      await page.locator(SEL.importFile).setInputFiles({
        name: 'gradation-2026-08-20.json',
        mimeType: 'application/json',
        buffer: Buffer.from(text, 'utf8'),
      });

      // No merge or replace is offered, because there is nothing to apply.
      await expect(page.locator(SEL.merge)).toBeHidden();
      await expect(page.locator(SEL.importNote)).not.toBeEmpty();
      expect(await page.locator(SEL.importNote).getAttribute('data-tone')).toBe('error');
      expect(progress(await storedState(page)), 'a refused import changed the saved state').toEqual(progress(seed));
    });
  }

  // These are readable states with a branch of the wrong type in them. Unlike
  // the cases above they are repaired rather than refused, because the learner
  // has one copy and a hand edited file is worth rescuing.
  const REPAIRABLE = [
    ['sessions as an object', { sessions: { '2026-08-20': 11 } }, (state) => expect(state.sessions).toEqual([])],
    ['units as null', { units: null }, (state) => expect(state.units).toEqual({})],
    ['a session in progress that is a number', { activeSession: 5 }, (state) => expect(state.activeSession).toBeNull()],
  ];

  for (const [what, patch, check] of REPAIRABLE) {
    test(`an import carrying ${what} is repaired rather than refused`, async ({ page }) => {
      await openWith(page, null);
      page.on('dialog', (dialog) => dialog.accept());

      await page.locator(SEL.importFile).setInputFiles({
        name: 'gradation-2026-08-20.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(sampleState(patch)), 'utf8'),
      });

      await expect(page.locator(SEL.merge)).toBeVisible();
      await page.locator(SEL.replace).click();

      check(await storedState(page));
    });
  }

  /* ---- The practice record ---- */

  test('the record shows the days that are saved, and a day can be corrected', async ({ page }) => {
    await openWith(page, sampleState({
      sessions: [
        { date: '2026-08-19', minutes: 9, drills: 10, meanError: 0.18 },
        { date: '2026-08-20', minutes: 11, drills: 14, meanError: 0.12 },
      ],
    }));

    const rows = page.locator(`${SEL.sessionRows} tr`);
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('2026-08-19');

    await page.locator(SEL.sessionDate).fill('2026-08-20');
    await page.locator(SEL.sessionMinutes).fill('14');
    await page.locator(SEL.sessionDrills).fill('16');
    await page.locator(SEL.saveSession).click();

    const after = await storedState(page);
    expect(after.sessions, 'correcting a day added a second row for it').toHaveLength(2);
    const corrected = after.sessions.find((row) => row.date === '2026-08-20');
    expect(corrected.minutes).toBe(14);
    expect(corrected.drills).toBe(16);
  });

  test('a day the course never saw can be added, and any day can be taken out', async ({ page }) => {
    await openWith(page, sampleState({ sessions: [] }));

    await page.locator(SEL.sessionDate).fill('2026-08-15');
    // Nothing is recorded for that day yet, so there is nothing to take out.
    await expect(page.locator(SEL.removeSession)).toBeDisabled();

    await page.locator(SEL.sessionMinutes).fill('25');
    await page.locator(SEL.sessionDrills).fill('0');
    await page.locator(SEL.saveSession).click();

    let after = await storedState(page);
    expect(after.sessions).toHaveLength(1);
    expect(after.sessions[0]).toMatchObject({ date: '2026-08-15', minutes: 25, drills: 0, meanError: null });

    await expect(page.locator(SEL.removeSession)).toBeEnabled();
    await page.locator(SEL.removeSession).click();
    after = await storedState(page);
    expect(after.sessions, 'the day was not taken out').toEqual([]);
  });

  test('the form opens on a day already showing what that day says', async ({ page }) => {
    // Two empty boxes saved over a real day would zero it, so the form starts
    // from the figures it is there to correct.
    await openWith(page, sampleState({ sessions: [{ date: '2026-08-20', minutes: 11, drills: 14, meanError: 0.12 }] }));

    await page.locator(SEL.sessionDate).fill('2026-08-20');
    await expect(page.locator(SEL.sessionMinutes)).toHaveValue('11');
    await expect(page.locator(SEL.sessionDrills)).toHaveValue('14');

    await page.locator(SEL.sessionDate).fill('2026-08-01');
    await expect(page.locator(SEL.sessionMinutes)).toHaveValue('');
  });

  test('a day saved with both boxes empty is refused rather than zeroed', async ({ page }) => {
    const seed = sampleState({ sessions: [{ date: '2026-08-20', minutes: 11, drills: 14, meanError: 0.12 }] });
    await openWith(page, seed);

    await page.locator(SEL.sessionDate).fill('2026-08-20');
    await page.locator(SEL.sessionMinutes).fill('');
    await page.locator(SEL.sessionDrills).fill('');
    await page.locator(SEL.saveSession).click();

    expect((await storedState(page)).sessions, 'an empty form wiped a real day').toEqual(seed.sessions);
  });

  test('correcting the minutes keeps the mean miss, correcting the drills drops it', async ({ page }) => {
    // The mean describes the drills it was measured over. It survives a change
    // to how long the day took and cannot survive a change to what was scored.
    await openWith(page, sampleState({ sessions: [{ date: '2026-08-20', minutes: 11, drills: 14, meanError: 0.12 }] }));

    await page.locator(SEL.sessionDate).fill('2026-08-20');
    await page.locator(SEL.sessionMinutes).fill('18');
    await page.locator(SEL.saveSession).click();
    expect((await storedState(page)).sessions[0]).toMatchObject({ minutes: 18, drills: 14, meanError: 0.12 });

    await page.locator(SEL.sessionDrills).fill('20');
    await page.locator(SEL.saveSession).click();
    expect((await storedState(page)).sessions[0]).toMatchObject({ drills: 20, meanError: null });
  });

  test('saving a day with no date is refused rather than guessed at', async ({ page }) => {
    await openWith(page, sampleState({ sessions: [] }));

    await page.locator(SEL.sessionDate).fill('');
    await page.locator(SEL.sessionMinutes).fill('10');
    await page.locator(SEL.saveSession).click();

    expect((await storedState(page))?.sessions ?? []).toEqual([]);
  });

  /* ---- Field tasks ---- */

  test('a field task is reported here and stays reported', async ({ page }) => {
    await openWith(page, sampleState());

    const row = page.locator('[data-task]').first();
    await expect(row).toBeVisible();
    const taskId = await row.getAttribute('data-task');

    await row.locator(SEL.fieldNote).fill('Paced the hallway three times, 74 cm a step.');
    await row.locator(SEL.saveFieldTask).click();

    const after = await storedState(page);
    expect(after.fieldTasks[taskId].note).toBe('Paced the hallway three times, 74 cm a step.');
    expect(Number.isNaN(Date.parse(after.fieldTasks[taskId].completedAt))).toBe(false);

    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator(`[data-task="${taskId}"]`)).toContainText('Reported');
  });

  /* ---- The session in progress ---- */

  test('an unfinished session can be thrown away without taking the answers with it', async ({ page }) => {
    await openWith(page, sampleState({ activeSession: samplePlan() }));
    page.on('dialog', (dialog) => dialog.accept());

    await expect(page.locator(SEL.discard)).toBeEnabled();
    await page.locator(SEL.discard).click();

    const after = await storedState(page);
    expect(after.activeSession).toBeNull();
    expect(Object.keys(after.units), 'throwing away a session took the progress with it').toEqual(['length']);
    expect(after.anchors['length.ceiling'].reps).toBe(5);
    expect(after.sessions).toHaveLength(1);
  });

  test('there is nothing to throw away when no session was left part way', async ({ page }) => {
    await openWith(page, sampleState());
    await expect(page.locator(SEL.discard)).toBeDisabled();
  });

  test('a full reset clears the session in progress and the field reports too', async ({ page }) => {
    await openWith(page, sampleState({
      activeSession: samplePlan(),
      fieldTasks: { 'length.pace-measure': { completedAt: '2026-08-19T21:00:00.000Z', note: 'done' } },
    }));
    page.on('dialog', (dialog) => dialog.accept());

    await page.locator(SEL.reset).click();

    const after = await storedState(page);
    expect(after.activeSession).toBeNull();
    expect(after.fieldTasks).toEqual({});
    expect(after.sessions).toEqual([]);
    expect(Object.keys(after.units)).toEqual([]);
  });
});

/* ------------------------------------------------------------------------ */
/* The panel against a session that really ran                               */
/* ------------------------------------------------------------------------ */

/* Everything above seeds a state. These walk the session flow instead, so the
 * shape the panel reads is the shape the session actually wrote rather than
 * the shape this file believes it writes. */

test.describe('the panel and a real session', () => {
  test.skip(!existsSync(PAGE) || !existsSync(INDEX) || !existsSync(SESSION), 'the session flow does not exist yet (build step 6)');

  /**
   * Begin a session and answer its first drill.
   * Lesson screens sit between the entry and the first question, so anything
   * that is not a drill is advanced past, the same walk tests/smoke.spec.js
   * makes. This leaves a session part way through rather than finished.
   */
  async function answerOneDrill(page) {
    await page.goto('./', { waitUntil: 'networkidle' });
    await page.locator(SEL.begin).first().click();

    const submit = page.locator(SEL.submit).first();
    for (let step = 0; step < 20; step += 1) {
      if (await submit.isVisible().catch(() => false)) break;
      const advance = page.locator(SEL.next).first();
      if (await advance.isVisible().catch(() => false)) {
        await advance.click();
        continue;
      }
      await page.waitForTimeout(150);
    }
    await expect(submit, 'never reached a drill within 20 advances').toBeVisible();

    const chips = page.locator(SEL.rangeChip);
    if (await chips.count() > 0) await chips.first().click();
    const dial = page.locator(SEL.valueDial).first();
    await dial.fill(String((await dial.getAttribute('min')) ?? 0));
    await submit.click();
  }

  /** Answer one drill, then end the block, so a day of practice is written. */
  async function runOneBlock(page) {
    await answerOneDrill(page);
    await page.locator(SEL.finishBlock).first().click();
  }

  /** Start from a device with nothing on it. */
  async function freshDevice(page) {
    await page.goto('./', { waitUntil: 'networkidle' });
    await page.evaluate((key) => localStorage.removeItem(key), STATE_KEY);
  }

  test('a block that was really answered shows up in the practice record', async ({ page }) => {
    await freshDevice(page);
    await runOneBlock(page);

    const written = await storedState(page);
    expect(written.sessions, 'finishing a block wrote no day').toHaveLength(1);
    const day = written.sessions[0];
    expect(day.drills).toBeGreaterThan(0);

    await page.goto('./transfer.html', { waitUntil: 'networkidle' });
    const row = page.locator(`${SEL.sessionRows} tr`).first();
    await expect(row).toContainText(day.date);
    await expect(row).toContainText(String(day.drills));
  });

  test('two blocks on one day are one day of practice, not two', async ({ page }) => {
    // A second row for a date the list already holds is one a later merge
    // would quietly discard, taking a block of real work with it.
    await freshDevice(page);

    await runOneBlock(page);
    const first = (await storedState(page)).sessions[0];

    await runOneBlock(page);
    const after = await storedState(page);

    expect(after.sessions, 'a second block on the same day wrote a second row').toHaveLength(1);
    expect(after.sessions[0].drills).toBeGreaterThan(first.drills);
  });

  test('a session left part way through is offered for discard on the transfer screen', async ({ page }) => {
    await freshDevice(page);
    await answerOneDrill(page);

    const held = (await storedState(page)).activeSession;
    expect(held, 'answering an item left no session to resume').not.toBeNull();
    expect(held.stepIds.length).toBeGreaterThan(1);

    await page.goto('./transfer.html', { waitUntil: 'networkidle' });
    page.on('dialog', (dialog) => dialog.accept());
    await expect(page.locator(SEL.discard)).toBeEnabled();
    await page.locator(SEL.discard).click();

    expect((await storedState(page)).activeSession).toBeNull();

    // And the course opens on a fresh session rather than offering to carry on.
    await page.goto('./', { waitUntil: 'networkidle' });
    await expect(page.locator(SEL.begin).first()).toHaveText('Begin');
  });

  test('a field task reported here is not offered again by the session', async ({ page }) => {
    await page.goto('./transfer.html', { waitUntil: 'networkidle' });
    await page.evaluate((key) => localStorage.removeItem(key), STATE_KEY);
    await page.reload({ waitUntil: 'networkidle' });

    const tasks = page.locator('[data-task]');
    await expect(tasks.first()).toBeVisible();
    const reported = [];
    for (let i = 0; i < await tasks.count(); i += 1) {
      const row = tasks.nth(i);
      reported.push(await row.getAttribute('data-task'));
      await row.locator(SEL.fieldNote).fill('Measured it.');
      await row.locator(SEL.saveFieldTask).click();
    }
    expect(reported.length, 'the course carries no field tasks to report').toBeGreaterThan(0);

    const stored = await storedState(page);
    for (const id of reported) expect(stored.fieldTasks[id], `${id} was not recorded`).toBeTruthy();

    // The close of a session offers a field task only when one is unreported,
    // so with every one reported there is nothing left for it to offer.
    await runOneBlock(page);
    const close = await page.locator('main').innerText();
    for (const id of reported) {
      expect(close, `${id} was offered again after being reported`).not.toContain(id);
    }
  });
});
