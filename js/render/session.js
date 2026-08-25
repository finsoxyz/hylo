/* The session screen.
 *
 * BUILD.md sections 9 and 11. Five views, one at a time, no navigation chrome
 * and no way to lose your place: entry, a teaching screen, a drill, the
 * feedback that follows it, and the close.
 *
 * The split with `js/session.js` is deliberate. That module owns the order of
 * the items and every write; this one owns pixels. Nothing here decides
 * whether a correction may be shown, because nothing here can: the diagnostics
 * arrive only from `finish`, which is the whole of the deferral rule in
 * BUILD.md section 7, step 5.
 */

import { createEstimateControl } from '../components/estimate-control.js';
import { formatValue } from '../estimator.js';
import { createSession } from '../session.js';
import { button, el, measured } from './dom.js';
import { renderDiagnostics } from './diagnostic.js';

/* Lesson types the session puts on screen, and what to call each one in the
 * eyebrow. Plain words: a lesson is a lesson, not a module. */
const LESSON_LABEL = {
  explain: 'Reading',
  anchor: 'References',
  strategy: 'Technique',
  band: 'Judgement',
  field: 'Out in the world',
};

function unitTitle(content, unitId) {
  return content.units.get(unitId)?.title ?? unitId;
}

/* ------------------------------------------------------------------------ */
/* Pieces                                                                    */
/* ------------------------------------------------------------------------ */

function eyebrow(content, step) {
  const line = el('p', 'eyebrow');
  const long = el('span', 'eyebrow__long', `${unitTitle(content, step.unitId)}, `);
  line.append(long, document.createTextNode(`item ${step.index + 1} of ${step.total}`));
  return line;
}

/* Two references, one below the answer and one above it. Never a list.
 * BUILD.md section 7. */
function referencePair(drill) {
  const aside = el('aside', 'reference-pair');
  aside.setAttribute('aria-label', 'Two references');

  const sides = ['Smaller', 'Larger'];
  drill.references.forEach((reference, index) => {
    const block = el('div', 'reference');
    const value = measured('reference__value', formatValue(reference.value, reference.unit));
    block.append(el('p', 'reference__side', sides[index]), value, el('p', 'reference__label', reference.label));
    aside.append(block);
  });
  return aside;
}

/* The miss, drawn as a short segment carrying the learner's value and the true
 * value and nothing else. There is no course wide axis and BUILD.md section 10
 * is explicit that one is not to be brought back. */
function missSegment(segment) {
  const span = segment.high - segment.low;
  const pad = span === 0 ? 1 : span * 0.15;
  const low = segment.low - pad;
  const width = span + pad * 2;
  const place = (value) => `${(((value - low) / width) * 100).toFixed(2)}%`;

  const figure = el('div', 'miss');
  const track = el('div', 'miss__track');

  const gap = el('div', 'miss__gap');
  gap.style.setProperty('--from', place(Math.min(segment.guess, segment.actual)));
  gap.style.setProperty('--to', place(Math.max(segment.guess, segment.actual)));

  const marks = [
    { at: segment.guess, label: 'Yours', modifier: 'miss__mark--guess' },
    { at: segment.actual, label: 'True', modifier: 'miss__mark--actual' },
  ];

  for (const mark of marks) {
    const node = el('div', `miss__mark ${mark.modifier}`);
    node.style.setProperty('--at', place(mark.at));
    node.append(
      el('span', 'miss__side', mark.label),
      measured('miss__value', formatValue(mark.at, segment.unit)),
    );
    track.append(node);
  }

  track.prepend(gap);
  figure.append(track);
  return figure;
}

/* ------------------------------------------------------------------------ */
/* The screen                                                                */
/* ------------------------------------------------------------------------ */

/**
 * Mount the session screen into `root`.
 *
 * `content` is the loaded course, `store` the shared state. Returns a small
 * handle so a later screen can drive the same mount.
 */
export function mountSession({ root, content, store, clock = () => new Date() }) {
  let session = null;
  let control = null;
  /* Focus moves to the head of each view once the learner has acted, so a
   * keyboard run does not start again from the top of the document on every
   * step. It does not move on the first paint, which would steal focus from
   * whatever the learner was doing when the page finished loading. */
  let moveFocus = false;

  function paint(nodes) {
    root.replaceChildren(...nodes);
    if (!moveFocus) return;
    const head = root.querySelector('[data-view-head]');
    head?.focus();
  }

  function chrome(step, { escapable }) {
    const row = el('div', 'session-chrome');
    row.append(eyebrow(content, step));
    if (escapable) {
      const end = button('End this block', { testid: 'finish-block', variant: 'button--secondary' });
      end.addEventListener('click', () => close());
      row.append(end);
    }
    return row;
  }

  /* ---- Entry ---- */

  function entry() {
    const state = store.read();
    const held = state.activeSession;
    const resuming = Array.isArray(held?.stepIds) && held.stepIds.length > 0;

    const head = el('div', 'stack session-entry');
    head.dataset.viewHead = '';
    head.tabIndex = -1;

    head.append(el('p', 'eyebrow', 'Gradation'));

    const title = el('h1', 'transfer-title', resuming ? 'Pick up where you stopped' : 'Today');
    head.append(title);

    const units = Object.values(state.units ?? {});
    const done = units.filter((unit) => unit.status === 'done').length;
    const target = state.settings?.dailyTargetMinutes ?? 10;

    const lines = el('dl', 'summary');
    const rows = [
      ['Today', `about ${target} minutes`],
      ['Units started', String(units.length)],
      ['Units done', String(done)],
    ];
    for (const [term, value] of rows) {
      lines.append(el('dt', '', term), el('dd', '', value));
    }
    head.append(lines);

    head.append(el(
      'p',
      'prose',
      resuming
        ? 'A session was left part way through. It carries on at the same item.'
        : 'A warm up on what is due, one new piece of teaching, then a block of estimates. Nothing is lost if you stop part way.',
    ));

    const actions = el('div', 'session-actions');
    const begin = button(resuming ? 'Carry on' : 'Begin', { testid: 'begin-session' });
    begin.addEventListener('click', () => {
      moveFocus = true;
      start();
    });
    actions.append(begin);
    head.append(actions);

    const back = el('p', 'transfer-back');
    const link = el('a', '', 'Transfer');
    link.href = './transfer.html';
    back.append(link);

    paint([head, back]);
  }

  /* ---- A teaching screen ---- */

  function lessonView(step) {
    const lesson = step.lesson;
    const surface = el('section', 'panel lesson');
    surface.dataset.viewHead = '';
    surface.tabIndex = -1;

    surface.append(el('p', 'section-label', LESSON_LABEL[lesson.type] ?? 'Reading'));
    surface.append(el('h1', 'panel__title', lesson.title ?? unitTitle(content, step.unitId)));

    if (typeof lesson.estimatedMinutes === 'number') {
      surface.append(el('p', 'action-note', `About ${lesson.estimatedMinutes} minutes.`));
    }

    if (typeof lesson.prose === 'string') {
      for (const passage of lesson.prose.split('\n\n')) {
        if (passage.trim() !== '') surface.append(el('p', 'prose', passage));
      }
    }

    if (typeof lesson.intro === 'string') surface.append(el('p', 'prose', lesson.intro));

    for (const anchor of lesson.anchors ?? []) {
      const row = el('div', 'reference');
      row.append(
        measured('reference__value', formatValue(anchor.value, anchor.unit)),
        el('p', 'reference__label', anchor.label),
      );
      if (anchor.note) row.append(el('p', 'prose', anchor.note));
      surface.append(row);
    }

    const example = lesson.workedExample;
    if (example) {
      surface.append(el('p', 'prose', example.setup ?? ''));
      const steps = el('ol', 'worked');
      for (const line of example.steps ?? []) steps.append(el('li', 'prose', line));
      surface.append(steps, el('p', 'prose', example.result ?? ''));
    }

    for (const band of lesson.bands ?? []) {
      const row = el('div', 'reference');
      row.append(el('p', 'reference__label', band.label), el('p', 'action-note', band.range ?? ''));
      if (band.guidance) row.append(el('p', 'prose', band.guidance));
      surface.append(row);
    }

    if (typeof lesson.task === 'string') surface.append(el('p', 'prose', lesson.task));

    const actions = el('div', 'session-actions');
    const next = button('Next', { testid: 'next-item' });
    next.addEventListener('click', () => {
      session.markSeen(step);
      moveFocus = true;
      forward();
    });
    actions.append(next);
    surface.append(actions);

    paint([chrome(step, { escapable: false }), surface]);
  }

  /* ---- A drill ---- */

  function drillView(step) {
    const drill = step.drill;

    const surface = el('section', 'task-surface');
    surface.dataset.viewHead = '';
    surface.tabIndex = -1;
    surface.setAttribute('aria-labelledby', 'question');

    const head = el('div', 'task-surface__head');
    const question = el('h1', 'question', drill.question);
    question.id = 'question';
    head.append(el('p', 'section-label', 'Estimate'), question);

    const body = el('div', 'task-surface__body');
    const mount = el('div', 'estimate-mount');
    control = createEstimateControl({ ranges: drill.ranges });
    mount.append(control.element);
    body.append(mount, referencePair(drill));

    const actions = el('div', 'task-surface__actions');
    const submit = button('Lock in estimate', { testid: 'submit-estimate' });
    submit.disabled = true;
    const note = el('p', 'action-note', 'Pick a range and move the dial to answer.');
    actions.append(submit, note);

    control.element.addEventListener('estimate-ready', () => {
      submit.disabled = false;
      note.textContent = '';
    });

    submit.addEventListener('click', () => {
      const estimate = control.getEstimate();
      /* Nothing is scored from an untouched control, and nothing advances on
       * its own. BUILD.md section 7, step 6. */
      if (!estimate.moved) {
        note.textContent = 'Move the dial before locking an estimate.';
        return;
      }

      const guess = estimate.base / drill.answerFactor;
      const answered = session.submit(guess);
      if (!answered.valid) {
        note.textContent = `That answer cannot be scored: ${answered.reason}`;
        return;
      }

      control.lock();
      submit.disabled = true;
      moveFocus = true;
      feedbackView(step, answered);
    });

    surface.append(head, body, actions);
    paint([chrome(step, { escapable: true }), surface]);
  }

  /* ---- The feedback that follows an answer ---- */

  function feedbackView(step, answered) {
    const drill = step.drill;
    const last = session.current() === null;

    const surface = el('section', 'task-surface');
    surface.dataset.viewHead = '';
    surface.tabIndex = -1;

    const head = el('div', 'task-surface__head');
    head.append(el('p', 'section-label', 'Result'), el('h1', 'question', drill.question));

    const body = el('div', 'task-surface__body feedback');
    body.dataset.testid = 'drill-feedback';
    body.dataset.tier = answered.feedback.tier;
    body.append(el('p', 'feedback__line', answered.feedback.line), missSegment(answered.feedback.segment));

    const actions = el('div', 'task-surface__actions');
    if (last) {
      const end = button('End this block', { testid: 'next-item' });
      end.addEventListener('click', () => close());
      actions.append(end);
    } else {
      const next = button('Next', { testid: 'next-item' });
      next.addEventListener('click', () => {
        moveFocus = true;
        /* The cursor moved when the answer was taken, so the next item is
         * already the current one. */
        show(session.current());
      });
      actions.append(next);
      actions.append(el('p', 'action-note', 'Anything worth correcting is held until the block ends.'));
    }

    surface.append(head, body, actions);
    paint([chrome(step, { escapable: true }), surface]);
  }

  /* ---- The close ---- */

  function close() {
    const closing = session.finish();
    moveFocus = true;

    const head = el('div', 'stack');
    head.dataset.viewHead = '';
    head.tabIndex = -1;

    head.append(el('p', 'eyebrow', 'Close'));
    head.append(el('h1', 'transfer-title', 'That is the block'));

    const lines = el('dl', 'summary');
    lines.append(el('dt', '', 'Answered'), el('dd', '', String(closing.drills)));
    if (closing.meanError !== null) {
      lines.append(el('dt', '', 'Mean miss'), el('dd', '', closing.meanError.toFixed(3)));
    }
    head.append(lines);

    for (const unitId of closing.unitsDone) {
      head.append(el('p', 'prose', `${unitTitle(content, unitId)} is now marked done.`));
    }

    const nodes = [head];

    const panel = renderDiagnostics(closing.diagnostics);
    if (panel) nodes.push(panel);

    if (closing.fieldTask) {
      const task = el('section', 'panel');
      task.append(
        el('p', 'section-label', LESSON_LABEL.field),
        el('h2', 'panel__title', closing.fieldTask.title ?? ''),
        el('p', 'prose', closing.fieldTask.task ?? ''),
      );
      nodes.push(task);
    }

    /* The way out sits after the corrections rather than above them. An action
     * placed before the thing it follows is an invitation to skip it. */
    const actions = el('div', 'session-actions');
    const back = button('Back to today', { testid: 'end-session', variant: 'button--secondary' });
    back.addEventListener('click', () => {
      session = null;
      entry();
    });
    actions.append(back);
    nodes.push(actions);

    paint(nodes);
  }

  /* ---- Movement ---- */

  function show(step) {
    if (step === null) {
      close();
      return;
    }
    if (step.kind === 'lesson') lessonView(step);
    else drillView(step);
  }

  function forward() {
    show(session.advance());
  }

  function start() {
    session = createSession({ content, store, clock });
    show(session.current());
  }

  entry();

  return {
    /** Paint the entry screen again. The settings and transfer screens use it. */
    reset() {
      session = null;
      moveFocus = false;
      entry();
    },
  };
}
