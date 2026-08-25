/* The unit page.
 *
 * BUILD.md section 11: anchors, history, accuracy, field tasks. BUILD.md
 * section 12c adds what a serious course carries at the top and bottom of a
 * unit: stated objectives, an honest time estimate, a closing summary written
 * to be re-read months later, and real further reading. All four are already
 * in the content files and this is the screen that shows them.
 *
 * Field tasks are reported back here. Until now `state.fieldTasks` had nothing
 * writing to it, which is why the session close could offer the same task
 * every time; a task with a report against it stops being offered.
 */

import { toHash } from '../router.js';
import { progressBar, sparkline } from '../components/progress-bar.js';
import { formatValue } from '../estimator.js';
import { fieldTasksFor, unitProgress } from '../progress.js';
import { button, el, link, measured } from './dom.js';

const STATUS_LINE = {
  untouched: 'Not started yet.',
  learning: 'In progress.',
  done: 'Marked done. Corrections for this unit are switched off for good.',
};

const LESSON_LABEL = {
  explain: 'Reading',
  anchor: 'References',
  strategy: 'Technique',
  band: 'Judgement',
  field: 'Out in the world',
};

function objectives(unit) {
  if ((unit.objectives ?? []).length === 0) return null;
  const panel = el('section', 'panel');
  panel.append(el('p', 'section-label', 'What this unit is for'));
  const list = el('ul', 'bullets');
  for (const line of unit.objectives) list.append(el('li', 'prose', line));
  panel.append(list);
  return panel;
}

function accuracy(scores, progress) {
  const panel = el('section', 'panel');
  panel.dataset.testid = 'unit-accuracy';
  panel.append(el('p', 'section-label', 'Recent drills'));
  panel.append(el('h2', 'panel__title', 'How the last answers went'));

  if (progress.drills === 0) {
    panel.append(el('p', 'prose', 'No drills answered in this unit yet. The record starts with the first one.'));
    return panel;
  }

  const record = el('dl', 'summary');
  record.append(el('dt', '', 'Drills in the window'), el('dd', 'value', `${progress.drills} of ${progress.windowSize}`));
  record.append(
    el('dt', '', 'Mean miss'),
    el('dd', 'value', progress.meanError === null ? 'none yet' : progress.meanError.toFixed(3)),
  );
  record.append(
    el('dt', '', 'Sessions represented'),
    el('dd', 'value', `${progress.sessionsRepresented} of ${progress.sessionsNeeded}`),
  );
  panel.append(record);

  const line = sparkline(scores ?? []);
  if (line) panel.append(line);

  panel.append(el(
    'p',
    'action-note',
    'A unit is marked done when the mean miss over the window drops below 0.12 and three separate sessions are represented. One good session is not enough on its own.',
  ));
  return panel;
}

function anchorList(unit) {
  const lessons = unit.lessons.filter((lesson) => lesson.type === 'anchor');
  if (lessons.length === 0) return null;

  const panel = el('section', 'panel');
  panel.dataset.testid = 'unit-anchors';
  panel.append(el('p', 'section-label', LESSON_LABEL.anchor));
  panel.append(el('h2', 'panel__title', 'The references this unit teaches'));

  for (const lesson of lessons) {
    for (const anchor of lesson.anchors ?? []) {
      const row = el('div', 'reference reference--wide');
      row.append(measured('reference__value', formatValue(anchor.value, anchor.unit)));
      row.append(el('p', 'reference__label', anchor.label));
      if (anchor.note) row.append(el('p', 'prose', anchor.note));
      /* BUILD.md section 6: every anchor carries a source, specific enough to
       * be re-checked. It is content, so it goes on screen rather than sitting
       * in the file where only an author would see it. */
      if (anchor.source) row.append(el('p', 'action-note', anchor.source));
      panel.append(row);
    }
  }
  return panel;
}

function lessonList(unit, state) {
  const seen = new Set(state.units?.[unit.id]?.lessonsSeen ?? []);
  const panel = el('section', 'panel');
  panel.append(el('p', 'section-label', 'Lessons'));
  panel.append(el('h2', 'panel__title', 'What is in this unit'));

  const list = el('ul', 'lesson-list');
  for (const lesson of unit.lessons) {
    if (lesson.type === 'field') continue;
    const item = el('li', 'lesson-list__item');
    item.append(el('p', 'lesson-list__kind', LESSON_LABEL[lesson.type] ?? lesson.type));
    item.append(el('p', 'lesson-list__title', lesson.title ?? lesson.id));
    const marks = [];
    if (typeof lesson.estimatedMinutes === 'number') marks.push(`about ${lesson.estimatedMinutes} minutes`);
    marks.push(seen.has(lesson.id) ? 'read' : 'not read yet');
    item.append(el('p', 'lesson-list__note', marks.join(', ')));
    list.append(item);
  }
  panel.append(list);

  const drills = unit.drills.length;
  panel.append(el('p', 'action-note', `${drills} drill ${drills === 1 ? 'question' : 'questions'} draw on this unit, mixed in with the others rather than run as a block of their own.`));
  return panel;
}

/* The one writing control on this screen. A report is a date and a note, which
 * is the shape `state.fieldTasks` has carried since step 3. */
function fieldTasks(unit, store) {
  const tasks = fieldTasksFor(unit, store.read());
  if (tasks.length === 0) return null;

  const panel = el('section', 'panel');
  panel.dataset.testid = 'unit-field-tasks';
  panel.append(el('p', 'section-label', LESSON_LABEL.field));
  panel.append(el('h2', 'panel__title', 'Tasks to do away from the screen'));
  panel.append(el(
    'p',
    'prose',
    'These are what turn a number you have read into one you can feel. Do the task, then write down what you found. The course keeps what you write and never overwrites it with an average.',
  ));

  for (const { lesson, report } of tasks) {
    const block = el('div', 'field-task');
    block.dataset.testid = 'field-task';
    block.dataset.task = lesson.id;
    block.append(el('h3', 'field-task__title', lesson.title ?? lesson.id));
    block.append(el('p', 'prose', lesson.task ?? ''));
    if (lesson.report) block.append(el('p', 'action-note', lesson.report));

    const field = el('label', 'field');
    field.append(el('span', 'section-label', 'What you found'));
    const box = el('textarea', 'code-box');
    box.rows = 3;
    box.dataset.testid = 'field-task-note';
    box.value = report?.note ?? '';
    field.append(box);
    block.append(field);

    const row = el('div', 'panel__actions');
    const save = button(report ? 'Update what you found' : 'Record this', { testid: 'field-task-save' });
    const receipt = el('p', 'panel__note');
    receipt.dataset.testid = 'field-task-receipt';

    /* The first report fixes the date. Editing the note later corrects what
     * was written down; it does not claim the task was done twice. */
    let completedAt = report?.completedAt ?? null;
    const showReceipt = () => {
      receipt.textContent = completedAt ? `Reported on ${String(completedAt).slice(0, 10)}.` : '';
    };
    showReceipt();

    save.addEventListener('click', () => {
      completedAt = completedAt ?? new Date().toISOString();
      store.update((current) => {
        current.fieldTasks[lesson.id] = { completedAt, note: box.value };
      });
      store.flush();
      /* Repainted in place rather than by rebuilding the screen, so focus
       * stays on the button the learner just pressed. */
      save.textContent = 'Update what you found';
      showReceipt();
    });
    row.append(save);
    block.append(row, receipt);
    panel.append(block);
  }
  return panel;
}

function closing(unit) {
  const panel = el('section', 'panel');
  panel.append(el('p', 'section-label', 'In short'));
  if (unit.summary) panel.append(el('p', 'prose', unit.summary));

  if ((unit.furtherReading ?? []).length > 0) {
    panel.append(el('h2', 'panel__title', 'Further reading'));
    const list = el('ul', 'bullets');
    for (const entry of unit.furtherReading) list.append(el('li', 'prose', entry));
    panel.append(list);
  }
  return panel;
}

/**
 * Paint one unit page into `mount`.
 * An unknown unit id is a dead link rather than a crash: say so and offer the
 * way back to the map.
 */
export function mountUnit({ mount, content, store, params, clock = () => new Date() }) {
  const unit = content.units.get(params.unitId);

  if (!unit) {
    const missing = el('div', 'stack');
    missing.dataset.viewHead = '';
    missing.tabIndex = -1;
    missing.append(el('p', 'eyebrow', 'Gradation'));
    missing.append(el('h1', 'transfer-title', 'No unit by that name'));
    missing.append(el('p', 'prose', `The course has nothing under "${params.unitId}". It may have been renamed since the link was made.`));
    missing.append(link('Back to the course map', toHash('rail'), { className: 'link' }));
    mount.replaceChildren(missing);
    return;
  }

  const paint = () => {
    const state = store.read();
    const progress = unitProgress(unit, state, clock());
    const record = state.units?.[unit.id] ?? {};

    const head = el('div', 'stack');
    head.dataset.viewHead = '';
    head.tabIndex = -1;
    head.append(el('p', 'eyebrow', content.tiers.find((tier) => tier.id === unit.tier)?.title ?? unit.tier));
    head.append(el('h1', 'transfer-title', unit.title ?? unit.id));
    head.append(el('p', 'prose', STATUS_LINE[progress.status] ?? ''));

    const counts = el('dl', 'summary');
    if (typeof unit.estimatedMinutes === 'number') {
      counts.append(el('dt', '', 'Time in this unit'), el('dd', 'value', `about ${unit.estimatedMinutes} minutes`));
    }
    counts.append(el('dt', '', 'Lessons read'), el('dd', 'value', `${progress.lessonsSeen} of ${progress.lessonsTotal}`));
    counts.append(el('dt', '', 'Anchors met'), el('dd', 'value', `${progress.anchorsMet} of ${progress.anchorsTotal}`));
    counts.append(el('dt', '', 'Due now'), el('dd', 'value', String(progress.dueNow)));
    head.append(counts);
    head.append(progressBar(progress.fraction, `${unit.title ?? unit.id} is ${Math.round(progress.fraction * 100)} out of 100 through.`));
    head.append(link('Back to the course map', toHash('rail'), { className: 'link', testid: 'unit-back' }));

    const nodes = [head, objectives(unit), accuracy(record.rollingAccuracy, progress)];
    nodes.push(anchorList(unit), lessonList(unit, state), fieldTasks(unit, store), closing(unit));

    mount.replaceChildren(...nodes.filter(Boolean));
  };

  paint();
}
