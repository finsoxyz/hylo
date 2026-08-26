/* The session screen.
 *
 * BUILD.md sections 9 and 11. Four views, one at a time, no navigation chrome
 * and no way to lose your place: a teaching screen, a drill, the feedback that
 * follows it, and the close.
 *
 * The entry view that used to sit in front of these moved to
 * `js/render/today.js` at step 8, where it belongs now that there is a route
 * to reach it by. This screen is entered already running.
 *
 * The split with `js/session.js` is deliberate. That module owns the order of
 * the items and every write; this one owns pixels. Nothing here decides
 * whether a correction may be shown, because nothing here can: the diagnostics
 * arrive only from `finish`, which is the whole of the deferral rule in
 * BUILD.md section 7, step 5.
 */

import { toHash } from '../router.js';
import { createEstimateControl } from '../components/estimate-control.js';
import { formatValue } from '../estimator.js';
import { createSession } from '../session.js';
import { button, el, link, measured } from './dom.js';
import { renderDiagnostics } from './diagnostic.js';
import { renderVisual } from '../visuals/index.js';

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
  /* Where the gap opens from. The learner's own mark, so the drawing grows out
   * of the answer they gave rather than arriving whole. css/components.css
   * reads this in the miss-gap-open keyframe. */
  gap.style.setProperty('--at-guess', place(segment.guess));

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
 * Mount the session screen into `mount`.
 *
 * `content` is the loaded course, `store` the shared state, `go` the router's
 * navigate function. The session starts on entry and returns a teardown, so
 * leaving the route by any means, the close, the nav, or the browser's own
 * back button, writes before the screen is discarded.
 */
export function mountSession({ mount, content, store, go, status = null, clock = () => new Date() }) {
  const root = mount;
  let session = null;
  let control = null;
  /* Focus moves to the head of each view once the learner has acted, so a
   * keyboard run does not start again from the top of the document on every
   * step. It does not move on the first paint, which the shell handles when it
   * hands focus to the incoming screen. */
  let moveFocus = false;

  /* The four views inside a session do not go through the router, so none of
   * what the shell does on a route change happens here on its own. These are
   * the two pieces that were missing: the one transition between screens, and
   * the announcement that tells a screen reader the view changed at all.
   *
   * `label` is what the learner hears. It is the view, not the question, so a
   * drill and the result that follows it are distinguishable by ear. */
  function paint(nodes, label = null) {
    root.replaceChildren(...nodes);

    /* Restarted by hand, exactly as js/render/shell.js does it, because the
     * same element is reused for every view and an animation does not replay
     * on its own. Reduced motion zeroes the duration rather than shortening
     * it, which makes this an instant state change. */
    root.classList.remove('is-entering');
    void root.offsetWidth;
    root.classList.add('is-entering');

    if (status && label) status.textContent = label;

    if (!moveFocus) return;
    const head = root.querySelector('[data-view-head]');
    head?.focus();
  }

  function chrome(step, { escapable }) {
    const row = el('div', 'session-chrome');
    row.append(eyebrow(content, step));

    const ways = el('div', 'session-chrome__ways');
    /* Leaving keeps the block open. The item list, the cursor and every answer
     * are already in the state, so coming back lands on the same question and
     * the corrections earned so far are still waiting to be shown. */
    ways.append(link('Leave for now', toHash('today'), { className: 'link', testid: 'leave-session' }));
    if (escapable) {
      const end = button('End this block', { testid: 'finish-block', variant: 'button--secondary' });
      end.addEventListener('click', () => close());
      ways.append(end);
    }
    row.append(ways);
    return row;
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

    /* The teaching visual, after the reading and before the references.
     * BUILD.md section 6 gives every explain segment one and the
     * specification says nothing about where on the screen it goes, so it
     * goes in the same place on every screen: the learner has read the
     * passage, and the drawing is what they look at next. A lesson without
     * one, or one that could not be drawn, gets nothing and no gap. */
    const visual = renderVisual(lesson);
    if (visual) surface.append(visual);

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

    paint([chrome(step, { escapable: false }), surface], LESSON_LABEL[lesson.type] ?? 'Reading');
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
    /* This note is the only place a refused submit explains itself. Without a
     * live region the button simply does nothing for anyone not watching the
     * text under it. */
    note.setAttribute('role', 'status');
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
    paint([chrome(step, { escapable: true }), surface], 'Estimate');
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
    paint([chrome(step, { escapable: true }), surface], 'Result');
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
      /* The report is written on the unit page, which is also where it stays
       * readable afterwards. A task with a report against it stops being
       * offered here. */
      task.append(link(
        'Write down what you find',
        toHash('unit', { unitId: closing.fieldTask.unitId }),
        { className: 'link', testid: 'close-field-task' },
      ));
      nodes.push(task);
    }

    /* The way out sits after the corrections rather than above them. An action
     * placed before the thing it follows is an invitation to skip it. */
    const actions = el('div', 'session-actions');
    const back = button('Back to today', { testid: 'end-session', variant: 'button--secondary' });
    back.addEventListener('click', () => {
      session = null;
      go('today');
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

  /* A session with no steps in it would otherwise run the close over an empty
   * block and write a day of practice that did not happen. It only arises when
   * the course carries no drills and no unread teaching, which is a state of
   * the content rather than of the learner, so it says so plainly. */
  function nothingToDo() {
    const head = el('div', 'stack');
    head.dataset.viewHead = '';
    head.tabIndex = -1;
    head.append(el('p', 'eyebrow', 'Session'));
    head.append(el('h1', 'transfer-title', 'Nothing to practise'));
    head.append(el('p', 'prose', 'The course found no questions and no unread lessons to build a session from. Nothing has been recorded.'));
    const actions = el('div', 'session-actions');
    const back = button('Back to today', { testid: 'end-session', variant: 'button--secondary' });
    back.addEventListener('click', () => go('today'));
    actions.append(back);
    head.append(actions);
    paint([head], 'That is the block');
  }

  function start() {
    session = createSession({ content, store, clock });
    if (session.steps().length === 0) {
      nothingToDo();
      return;
    }
    show(session.current());
  }

  start();

  /* Leaving the route by any means runs this before the next screen is built.
   * Every answer is already written straight through, so this is the last
   * chance for anything still sitting in the debounce window. */
  return () => {
    store.flush();
    session = null;
    control = null;
  };
}
