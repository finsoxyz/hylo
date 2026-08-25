/* The session.
 *
 * BUILD.md section 9. One session is four phases: a warm up of due anchors, a
 * piece of new ground, a drill block of eight to twelve interleaved items, and
 * a close. This module owns that shape and the writes that go with it. It
 * touches no DOM; `js/render/session.js` paints whatever `current()` returns.
 *
 * Three rules are structural here rather than remembered.
 *
 *   1. A diagnostic cannot be read before the block is closed, because
 *      `createDrillBlock` will not hand one over before `close`. Nothing in
 *      this module can leak one early even by mistake.
 *   2. One block per unit, not one per session. A block is interleaved across
 *      units, and the reveal rule turns on the unit's own status, so a single
 *      block object could not answer the question for a mixed session.
 *   3. The session is interruptible. Every answer is written, and the item
 *      list and cursor are held in the state so that closing the tab mid drill
 *      and coming back resumes at the same item.
 */

import { loadContent } from './content.js';
import {
  createDrillBlock,
  isUnitDone,
  recordDrillScore,
  scoreEstimate,
} from './estimator.js';
import {
  BLOCK_MAX,
  buildBlock,
  buildWarmUp,
  gradeFor,
  newAnchorState,
  reviewAnchor,
} from './scheduler.js';

/* Sits beside the branches in BUILD.md section 5 rather than changing one of
 * them, so no migration is owed under CLAUDE.md rule 6. It holds only what is
 * needed to put the learner back on the item they left. */
const ACTIVE_KEY = 'activeSession';

function dayOf(date) {
  return date.toISOString().slice(0, 10);
}

/* An anchor label is written to head a row, so it starts with a capital. The
 * correction panel drops it into the middle of a sentence, where "Start from
 * the Ceiling in an American house" reads as a proper noun. An initialism such
 * as RVSM keeps its capitals, since only the first letter is touched and only
 * when the second one is lower case. */
function midSentence(label) {
  const text = String(label ?? '');
  if (text.length < 2) return text;
  const second = text[1];
  if (second !== second.toLowerCase()) return text;
  return text[0].toLowerCase() + text.slice(1);
}

/* ------------------------------------------------------------------------ */
/* The practice record                                                       */
/* ------------------------------------------------------------------------ */

/* One row per date, always. BUILD.md section 5 writes `sessions` as a list of
 * days, and the merge in js/transfer.js keys it by date, so a second row for a
 * date the list already holds is a row that a later merge will quietly discard.
 * Two blocks in one afternoon are one day of practice, and this is where that
 * is decided rather than in each caller.
 *
 * Everything below takes a state and changes it in place. The store's `update`
 * hands out the live state and writes what comes back, so these are what both
 * the close of a session and the transfer screen call. Neither touches storage
 * itself. */

function sessionIndex(state, date) {
  if (!Array.isArray(state.sessions)) state.sessions = [];
  return state.sessions.findIndex((row) => row?.date === date);
}

function sortSessions(state) {
  state.sessions.sort((a, b) => String(a?.date).localeCompare(String(b?.date)));
}

function countOf(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

/* A mean miss over no drills is not a small miss, it is no reading at all, so
 * it is held as null rather than as a number the summary would then average. */
function meanOf(row) {
  /* Read as a number rather than coerced: `Number(null)` is 0, which would
   * turn a day carrying no accuracy figure into a day of perfect answers. */
  const mean = row?.meanError;
  return countOf(row?.drills) > 0 && typeof mean === 'number' && Number.isFinite(mean) ? mean : null;
}

/** The mean miss over two runs of drills, weighted by how many each holds. */
function combinedMeanError(a, b) {
  const aMean = meanOf(a);
  const bMean = meanOf(b);
  if (aMean === null) return bMean;
  if (bMean === null) return aMean;
  return (aMean * countOf(a.drills) + bMean * countOf(b.drills)) / (countOf(a.drills) + countOf(b.drills));
}

/**
 * Add a run of practice to the day it happened on.
 * Minutes and drills add, and the mean miss is recombined across both runs
 * rather than the second one overwriting the first. This is what the close of
 * a session calls, and it is why a second block on the same day shows up as a
 * longer day rather than as a second day.
 */
export function recordSession(state, { date, minutes = 0, drills = 0, meanError = null } = {}) {
  if (typeof date !== 'string' || date === '') throw new Error('a day of practice needs a date');

  const incoming = { date, minutes: countOf(minutes), drills: countOf(drills), meanError };
  const at = sessionIndex(state, date);

  if (at === -1) {
    const row = { ...incoming, meanError: meanOf(incoming) };
    state.sessions.push(row);
    sortSessions(state);
    return row;
  }

  const existing = state.sessions[at];
  state.sessions[at] = {
    ...existing,
    date,
    minutes: countOf(existing.minutes) + incoming.minutes,
    drills: countOf(existing.drills) + incoming.drills,
    meanError: combinedMeanError(existing, incoming),
  };
  return state.sessions[at];
}

/**
 * Say what a day held, replacing whatever was recorded for it.
 * The learner's own figure for a day, from the transfer screen: practice away
 * from the course, or a correction to a day the course got wrong because the
 * tab sat open. Unlike `recordSession` this does not add to what is there,
 * because a correction that added to the figure it was correcting would be
 * impossible to use.
 */
export function setSession(state, { date, minutes = 0, drills = 0, meanError = null } = {}) {
  if (typeof date !== 'string' || date === '') throw new Error('a day of practice needs a date');

  const typed = { date, minutes: countOf(minutes), drills: countOf(drills), meanError };
  const row = { ...typed, meanError: meanOf(typed) };
  const at = sessionIndex(state, date);
  if (at === -1) {
    state.sessions.push(row);
    sortSessions(state);
  } else {
    state.sessions[at] = row;
  }
  return row;
}

/** Take a day out of the record. */
export function removeSession(state, date) {
  const at = sessionIndex(state, date);
  if (at === -1) return false;
  state.sessions.splice(at, 1);
  return true;
}

/* ------------------------------------------------------------------------ */
/* Field tasks                                                               */
/* ------------------------------------------------------------------------ */

/**
 * Report back on a field task.
 * BUILD.md section 6: a field task is performed away from the screen and
 * self-reported on return, so this is the only way `fieldTasks` is ever
 * written. Reporting again changes the note and leaves the date alone, because
 * the day it was done is the day it was done.
 */
export function recordFieldTask(state, lessonId, note = '') {
  if (typeof lessonId !== 'string' || lessonId === '') throw new Error('a field task needs an id');
  if (!state.fieldTasks || typeof state.fieldTasks !== 'object') state.fieldTasks = {};

  const existing = state.fieldTasks[lessonId];
  const completedAt = typeof existing?.completedAt === 'string' ? existing.completedAt : new Date().toISOString();
  state.fieldTasks[lessonId] = { completedAt, note: String(note) };
  return state.fieldTasks[lessonId];
}

/** Forget a report, so the task is offered again. */
export function forgetFieldTask(state, lessonId) {
  if (!state.fieldTasks?.[lessonId]) return false;
  delete state.fieldTasks[lessonId];
  return true;
}

/* ------------------------------------------------------------------------ */
/* The session in progress                                                   */
/* ------------------------------------------------------------------------ */

/** Whether a session was left part way through. */
export function hasActiveSession(state) {
  return Array.isArray(state?.[ACTIVE_KEY]?.stepIds) && state[ACTIVE_KEY].stepIds.length > 0;
}

/**
 * Throw away the session in progress.
 * The answers already given stay: they were written to `units` and `anchors`
 * when they were given, and only the position is held here.
 */
export function discardActiveSession(state) {
  const had = hasActiveSession(state);
  state[ACTIVE_KEY] = null;
  return had;
}

function unitRecord(state, unitId) {
  const existing = state.units[unitId];
  if (existing) return existing;
  const fresh = { status: 'untouched', rollingAccuracy: [], rollingSessions: [], lessonsSeen: [] };
  state.units[unitId] = fresh;
  return fresh;
}

/* ------------------------------------------------------------------------ */
/* Planning a session                                                        */
/* ------------------------------------------------------------------------ */

function teachingStep(content, state) {
  /* The first teaching lesson the learner has not been shown, walked in
   * manifest order so a first run always opens on the first unit of the first
   * tier. One piece of new ground per session, per BUILD.md section 9. */
  for (const unitId of content.unitOrder) {
    const seen = new Set(state.units[unitId]?.lessonsSeen ?? []);
    const unit = content.units.get(unitId);
    for (const lesson of unit.lessons) {
      if (!lesson.teaching) continue;
      if (seen.has(lesson.id)) continue;
      return { kind: 'lesson', id: lesson.id, unitId, lesson };
    }
  }
  return null;
}

function planSteps(content, state, now, blockSize) {
  const warmUp = buildWarmUp({ drills: content.drills, anchors: state.anchors, now });
  const taken = new Set(warmUp.map((drill) => drill.id));

  const block = buildBlock({
    drills: content.drills.filter((drill) => !taken.has(drill.id)),
    anchors: state.anchors,
    now,
    size: blockSize,
  });

  const steps = [];
  for (const drill of warmUp) steps.push({ kind: 'drill', id: drill.id, unitId: drill.unitId, drill, phase: 'warm-up' });

  const lesson = teachingStep(content, state);
  if (lesson) steps.push({ ...lesson, phase: 'new-ground' });

  for (const drill of block) steps.push({ kind: 'drill', id: drill.id, unitId: drill.unitId, drill, phase: 'drill' });

  return steps;
}

function stepsFromIds(content, ids) {
  const drills = new Map(content.drills.map((drill) => [drill.id, drill]));
  const lessons = new Map();
  for (const unit of content.units.values()) {
    for (const lesson of unit.lessons) lessons.set(lesson.id, lesson);
  }

  const steps = [];
  for (const id of ids) {
    const drill = drills.get(id);
    if (drill) {
      steps.push({ kind: 'drill', id, unitId: drill.unitId, drill, phase: 'drill' });
      continue;
    }
    const lesson = lessons.get(id);
    if (lesson) steps.push({ kind: 'lesson', id, unitId: lesson.unitId, lesson, phase: 'new-ground' });
  }
  return steps;
}

/* ------------------------------------------------------------------------ */
/* The session                                                               */
/* ------------------------------------------------------------------------ */

/**
 * Build a session over loaded content and the shared store.
 *
 * `resume` is true when a session was already in progress and its items and
 * cursor were read back from the state.
 */
export function createSession({ content, store, clock = () => new Date(), blockSize = BLOCK_MAX } = {}) {
  const startedAt = clock();
  const state = store.read();

  const held = state[ACTIVE_KEY];
  const resuming = Array.isArray(held?.stepIds) && held.stepIds.length > 0;

  const steps = resuming ? stepsFromIds(content, held.stepIds) : planSteps(content, state, startedAt, blockSize);
  const answers = new Map(Object.entries(resuming ? held.answers ?? {} : {}));

  let cursor = resuming ? Math.min(Number(held.cursor) || 0, steps.length) : 0;
  let closed = false;

  const blocks = new Map();

  function blockFor(unitId) {
    if (!blocks.has(unitId)) {
      blocks.set(
        unitId,
        createDrillBlock({
          unitId,
          unitStatus: state.units[unitId]?.status ?? 'untouched',
          anchors: state.anchors,
        }),
      );
    }
    return blocks.get(unitId);
  }

  function scoreFor(drill, guess) {
    return scoreEstimate({
      guess,
      actual: drill.answer.value,
      unit: drill.answer.unit,
    });
  }

  /* An answer given before a reload is replayed into its block, so the
   * diagnostics queued in the first half of a session survive the second half
   * being started in a new tab. The replay writes nothing: the scheduler and
   * the rolling window were updated when the answer was first given. */
  if (resuming) {
    for (const step of steps) {
      const kept = answers.get(step.id);
      if (step.kind !== 'drill' || kept === undefined) continue;
      const result = scoreFor(step.drill, kept.guess);
      if (result.valid) blockFor(step.unitId).record(drillItem(step.drill), result);
    }
  }

  function drillItem(drill) {
    return {
      anchorId: drill.anchorId,
      drillId: drill.id,
      question: drill.question,
      references: drill.references.map((reference) => ({
        label: midSentence(reference.label),
        value: reference.inAnswerUnit,
      })),
    };
  }

  function persistPlan() {
    store.update((current) => {
      current[ACTIVE_KEY] = {
        startedAt: startedAt.toISOString(),
        stepIds: steps.map((step) => step.id),
        cursor,
        answers: Object.fromEntries(answers),
      };
    });
  }

  return {
    resumed: resuming,

    /** Every step in the session, for the position readout. */
    steps() {
      return steps.map((step) => ({ id: step.id, kind: step.kind, unitId: step.unitId, phase: step.phase }));
    },

    /** Where the learner is. `null` once the last item has been answered. */
    current() {
      if (cursor >= steps.length) return null;
      const step = steps[cursor];
      return {
        ...step,
        index: cursor,
        total: steps.length,
        answered: answers.has(step.id),
      };
    },

    /** How many items have been answered so far, across every unit. */
    answeredCount() {
      return answers.size;
    },

    /**
     * Score one answer, write it, and hand back the metric only feedback.
     *
     * `guess` is in the drill's own unit. Turning the dial reading into that
     * unit is the caller's job, and the estimate control reports the value on
     * the family's base symbol so the sum is a decimal move rather than a
     * conversion.
     */
    submit(guess) {
      const step = steps[cursor];
      if (!step || step.kind !== 'drill') throw new Error('there is no question waiting for an answer');

      const drill = step.drill;
      const result = scoreFor(drill, guess);
      if (!result.valid) return { valid: false, reason: result.reason, feedback: null };

      const block = blockFor(step.unitId);
      block.record(drillItem(drill), result);
      answers.set(step.id, { guess });

      /* The cursor moves on the answer rather than on the button that follows
       * the feedback. An item that has been answered is behind the learner, so
       * a tab closed while the feedback is on screen comes back to the next
       * question rather than asking the same one again. */
      cursor += 1;

      const now = clock();
      store.update((current) => {
        const unit = unitRecord(current, drill.unitId);
        if (unit.status !== 'done') unit.status = 'learning';
        Object.assign(unit, recordDrillScore(unit, { err: result.err, sessionDate: dayOf(now) }));

        if (drill.anchorId) {
          const anchor = current.anchors[drill.anchorId] ?? newAnchorState(now);
          current.anchors[drill.anchorId] = reviewAnchor(anchor, gradeFor(result.err), now);
        }

        current[ACTIVE_KEY] = {
          startedAt: startedAt.toISOString(),
          stepIds: steps.map((entry) => entry.id),
          cursor,
          answers: Object.fromEntries(answers),
        };
      });

      /* An answer is written straight through rather than left in the 400ms
       * window. The debounce exists to collapse a burst of dial movements, and
       * the dial is not written at all; what must survive a closed tab is the
       * answer, which happens once and is worth a write of its own. */
      store.flush();

      return { valid: true, reason: null, result, feedback: block.immediateFeedback(result) };
    },

    /** Mark a teaching lesson as read. */
    markSeen(step) {
      if (step?.kind !== 'lesson') return;
      store.update((current) => {
        const unit = unitRecord(current, step.unitId);
        const seen = new Set(unit.lessonsSeen ?? []);
        seen.add(step.id);
        unit.lessonsSeen = [...seen];
      });
    },

    /** Move to the next item. Returns the new current step, or null at the end. */
    advance() {
      if (cursor < steps.length) cursor += 1;
      persistPlan();
      return this.current();
    },

    /**
     * End the drill block.
     *
     * This is the only way to reach a diagnostic, and it is what sets
     * `imperialShown`, so a reveal is spent once per anchor for the life of the
     * course rather than once per session.
     */
    finish() {
      if (closed) throw new Error('this session is already closed');
      closed = true;

      const now = clock();
      const diagnostics = [];
      const scores = [];
      const marked = [];

      for (const block of blocks.values()) {
        const closing = block.close();
        diagnostics.push(...closing.diagnostics);
        scores.push(...closing.scores);
        marked.push(...closing.anchorsToMark);
      }

      const completed = [];
      store.update((current) => {
        for (const anchorId of marked) {
          const anchor = current.anchors[anchorId] ?? newAnchorState(now);
          current.anchors[anchorId] = { ...anchor, imperialShown: true };
        }

        for (const unitId of blocks.keys()) {
          const unit = unitRecord(current, unitId);
          if (unit.status === 'done') continue;
          const verdict = isUnitDone(unit);
          if (!verdict.done) continue;
          unit.status = 'done';
          unit.doneAt = now.toISOString();
          completed.push(unitId);
        }

        const minutes = Math.max(1, Math.round((now.getTime() - startedAt.getTime()) / 60000));
        const meanError = scores.length === 0
          ? null
          : scores.reduce((sum, value) => sum + value, 0) / scores.length;
        /* Folded into the day rather than pushed as a second row. Two blocks
         * in one afternoon are one day of practice, and a second row for a
         * date the list already holds is one a later merge would discard. */
        recordSession(current, { date: dayOf(now), minutes, drills: scores.length, meanError });

        discardActiveSession(current);
      });
      store.flush();

      return {
        diagnostics,
        drills: scores.length,
        meanError: scores.length === 0 ? null : scores.reduce((sum, value) => sum + value, 0) / scores.length,
        unitsDone: completed,
        fieldTask: dueFieldTask(content, store.read(), blocks.keys()),
      };
    },
  };
}

/* ------------------------------------------------------------------------ */
/* The close                                                                 */
/* ------------------------------------------------------------------------ */

/* BUILD.md section 9: the close carries the deferred diagnostics, then a field
 * task if one is due. A task is due when the learner has worked in that unit
 * and has not reported back on it yet. */
function dueFieldTask(content, state, unitIds) {
  for (const unitId of unitIds) {
    const unit = content.units.get(unitId);
    if (!unit) continue;
    for (const lesson of unit.lessons) {
      if (lesson.type !== 'field') continue;
      if (state.fieldTasks?.[lesson.id]) continue;
      return lesson;
    }
  }
  return null;
}

/**
 * Load the content and build a session over the shared store.
 * The bootstrap calls this; everything above is testable without a network.
 */
export async function startSession({ store, clock = () => new Date(), blockSize = BLOCK_MAX } = {}) {
  const content = await loadContent();
  return { content, session: createSession({ content, store, clock, blockSize }) };
}
