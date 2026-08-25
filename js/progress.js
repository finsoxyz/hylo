/* Derived reads over the content and the state.
 *
 * Today, the course map and the unit page all need the same three answers:
 * how far through a unit the learner is, how much is due, and how accurate the
 * recent drills have been. Working each one out three times is how the three
 * screens end up disagreeing with each other, so they are worked out once
 * here.
 *
 * Nothing in this module writes. It reads the loaded content and a state read
 * from `js/store.js` and returns plain objects.
 *
 * BUILD.md section 10 on the progress display: ordinary and unclever, a plain
 * bar or a simple count, nothing that needs a legend. `fraction` below is
 * lessons read plus anchors met, over lessons plus anchors. It is a count of
 * what has been touched, and it is meant to be explainable in one sentence.
 */

import { DONE_MIN_SESSIONS, ROLLING_WINDOW } from './estimator.js';
import { dueAnchorIds } from './scheduler.js';

/** Mean of a list of numbers, or null when there is nothing to average. */
export function meanOf(values = []) {
  const numbers = values.filter((value) => typeof value === 'number' && Number.isFinite(value));
  if (numbers.length === 0) return null;
  return numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
}

/**
 * How far along one unit is.
 *
 * `unit` is a loaded content unit, `state` a whole state object.
 */
export function unitProgress(unit, state = {}, now = new Date()) {
  const record = state.units?.[unit.id] ?? {};
  const seen = new Set(record.lessonsSeen ?? []);

  const teaching = unit.lessons.filter((lesson) => lesson.teaching);
  const lessonsSeen = teaching.filter((lesson) => seen.has(lesson.id)).length;

  const anchorIds = [...unit.anchors.keys()];
  const met = anchorIds.filter((id) => state.anchors?.[id] !== undefined);
  const due = new Set(dueAnchorIds(state.anchors ?? {}, now));

  const total = teaching.length + anchorIds.length;
  const touched = lessonsSeen + met.length;
  const status = record.status ?? 'untouched';

  return {
    unitId: unit.id,
    status,
    lessonsSeen,
    lessonsTotal: teaching.length,
    anchorsMet: met.length,
    anchorsTotal: anchorIds.length,
    dueNow: anchorIds.filter((id) => due.has(id)).length,
    drills: (record.rollingAccuracy ?? []).length,
    /* The window the done rule reads, so the two figures on screen agree with
     * the rule that acts on them. BUILD.md section 7. */
    windowSize: ROLLING_WINDOW,
    sessionsRepresented: new Set(record.rollingSessions ?? []).size,
    sessionsNeeded: DONE_MIN_SESSIONS,
    meanError: meanOf(record.rollingAccuracy ?? []),
    fraction: status === 'done' ? 1 : total === 0 ? 0 : touched / total,
  };
}

/**
 * The whole course at a glance: every unit's progress, plus the counts Today
 * puts on screen.
 */
export function courseProgress(content, state = {}, now = new Date()) {
  const units = content.unitOrder.map((unitId) => unitProgress(content.units.get(unitId), state, now));
  const due = dueAnchorIds(state.anchors ?? {}, now).length;

  return {
    units,
    dueNow: due,
    unitsStarted: units.filter((unit) => unit.status !== 'untouched').length,
    unitsDone: units.filter((unit) => unit.status === 'done').length,
    unitsTotal: units.length,
    /* A learner who has seen every teaching lesson in a unit has nothing new
     * waiting there, which is what Today says rather than a raw count. */
    newWaiting: units.some((unit) => unit.lessonsSeen < unit.lessonsTotal),
  };
}

/** Whether a session is held part way through. */
export function heldSession(state = {}) {
  const held = state.activeSession;
  if (!Array.isArray(held?.stepIds) || held.stepIds.length === 0) return null;
  const cursor = Math.min(Number(held.cursor) || 0, held.stepIds.length);
  return { total: held.stepIds.length, cursor, answered: Object.keys(held.answers ?? {}).length };
}

/**
 * The field tasks in a unit, with whether each has been reported back.
 * The state carries the report under the lesson's own id.
 */
export function fieldTasksFor(unit, state = {}) {
  return unit.lessons
    .filter((lesson) => lesson.type === 'field')
    .map((lesson) => ({ lesson, report: state.fieldTasks?.[lesson.id] ?? null }));
}
