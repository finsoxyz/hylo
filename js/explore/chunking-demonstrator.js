/* Chunking demonstrator.
 *
 * BUILD.md section 6, exploration 4: watch a length be subdivided against a
 * chosen anchor, showing the mental operation the strategy lesson describes.
 *
 * Section 2 is the reason this is a separate thing from the lesson. Learners
 * rarely deploy the reference point strategy on their own, and reading a
 * worked example is not the same as running one. Here the learner picks the
 * anchor, lays it down one copy at a time, and watches the count arrive at an
 * answer nobody handed them.
 *
 * Nothing here is scored and nothing is written.
 */

import { button, el } from '../render/dom.js';
import { formatValue } from '../estimator.js';
import { prefersReducedMotion } from '../motion.js';
import { toBaseUnit } from '../ranges.js';
import { midSentence } from '../text.js';
import { figure, svg } from './parts.js';

/* How long between copies when the whole run is laid at once. Slow enough to
 * be counted, and skipped entirely under reduced motion. */
const LAY_MS = 220;

/**
 * How many copies of the anchor fit along the target, and what the count is
 * worth.
 *
 * `whole` is what a person would actually count. `approx` is the estimate that
 * count produces, which is the figure the exploration is teaching the learner
 * to trust: it is not the measured value, and the gap between the two is the
 * useful part.
 */
export function chunk(targetMetres, anchorMetres) {
  if (!(anchorMetres > 0) || !(targetMetres > 0)) return { ratio: 0, whole: 0, remainder: 0, approx: 0 };
  const ratio = targetMetres / anchorMetres;
  const whole = Math.floor(ratio);
  return {
    ratio,
    whole,
    remainder: ratio - whole,
    approx: Math.round(ratio) * anchorMetres,
  };
}

/** How many copies it takes to cover the target, part copies rounded up. */
export function copiesNeeded(targetMetres, anchorMetres) {
  const maths = chunk(targetMetres, anchorMetres);
  return maths.whole + (maths.remainder > 0 ? 1 : 0);
}

/** The sentence a count closes on, in the shape the strategy lessons use. */
export function conclusion({ count, anchorLabel, anchorValue, unit, targetLabel }) {
  const total = count * anchorValue;
  const copies = count === 1 ? 'one of them' : `${count} of them`;
  return `${targetLabel} takes about ${copies}. A ${anchorLabel} is ${formatValue(anchorValue, unit)}, so that is about ${formatValue(total, unit)}.`;
}

/* ------------------------------------------------------------------------ */

export function build({ lesson, unit }) {
  const targets = (lesson.targets ?? []).map((target) => ({
    ...target,
    metres: toBaseUnit(target.value, target.unit),
  }));

  const anchors = (lesson.anchors ?? [])
    .map((id) => unit.anchors.get(String(id).includes('.') ? String(id) : `${unit.id}.${id}`))
    .filter(Boolean)
    .map((anchor) => ({ ...anchor, metres: toBaseUnit(anchor.value, anchor.unit) }));

  const root = el('div', 'explore explore--chunking');
  root.dataset.testid = 'explore-chunking-demonstrator';

  let target = targets[0] ?? null;
  let anchor = anchors[0] ?? null;
  let laid = 0;
  let timer = 0;

  const pickers = el('div', 'explore__pickers');

  function picker({ label, items, current, onPick, testid }) {
    const group = el('div', 'explore__control');
    const caption = el('p', 'section-label', label);
    const select = el('select', 'explore__select');
    select.dataset.testid = testid;
    select.setAttribute('aria-label', label);
    items.forEach((item, index) => {
      const option = el('option', '', item.label);
      option.value = String(index);
      select.append(option);
    });
    select.value = String(Math.max(items.indexOf(current), 0));
    select.addEventListener('change', () => {
      onPick(items[Number(select.value)]);
    });
    group.append(caption, select);
    return group;
  }

  const frame = figure('0 0 300 50', 'The anchor laid along the thing being judged');

  const count = el('p', 'explore__reading');
  const countWrap = el('span', 'value');
  const countNumber = el('span', 'value__number', '0');
  const countUnit = el('span', 'unit', '');
  countWrap.append(countNumber, countUnit);
  count.append(countWrap);

  const running = el('p', 'prose', '');
  running.dataset.testid = 'chunking-running';
  const close = el('p', 'prose', '');
  close.dataset.testid = 'chunking-close';

  const actions = el('div', 'panel__actions');
  const lay = button('Lay one more', { testid: 'chunk-lay', variant: 'button--secondary' });
  const all = button('Lay the rest', { testid: 'chunk-all', variant: 'button--secondary' });
  const again = button('Start again', { testid: 'chunk-reset', variant: 'button--secondary' });
  actions.append(lay, all, again);

  function stop() {
    if (timer) clearTimeout(timer);
    timer = 0;
  }

  function paint() {
    frame.replaceChildren();
    if (!target || !anchor) {
      running.textContent = 'This exploration needs a target and an anchor to work with.';
      return;
    }

    const maths = chunk(target.metres, anchor.metres);
    const full = copiesNeeded(target.metres, anchor.metres);

    /* The target is drawn as the full width of the frame, so the copies are
     * read against it rather than against the edge of the screen. There is no
     * text in the drawing: SVG type scales with the box, so a label set to
     * read at 402px is enormous at 1280, and the sentence underneath already
     * names both the target and the anchor. */
    frame.append(svg('rect', { x: 6, y: 4, width: 288, height: 18, class: 'explore__target' }));

    const each = 288 / maths.ratio;
    for (let index = 0; index < laid; index += 1) {
      const width = Math.min(each, 288 - index * each);
      frame.append(svg('rect', {
        x: 6 + index * each,
        y: 28,
        width: Math.max(width, 1),
        height: 18,
        class: 'explore__chunk',
      }));
    }

    countNumber.textContent = String(laid);
    countUnit.textContent = laid === 1 ? 'copy' : 'copies';

    running.textContent = laid === 0
      ? `Lay a ${midSentence(anchor.label)} against ${midSentence(target.label)} and count how many it takes.`
      : conclusion({
        count: laid,
        anchorLabel: midSentence(anchor.label),
        anchorValue: anchor.value,
        unit: anchor.unit,
        targetLabel: target.label,
      });

    const done = full > 0 && laid >= full;
    const missBy = Math.round((Math.abs(laid * anchor.metres - target.metres) / target.metres) * 100);
    close.textContent = done
      ? `The measured value is ${formatValue(target.value, target.unit)}. Counting put you within ${missBy}%, with no ruler and no arithmetic past counting.`
      : '';
    lay.disabled = done;
    all.disabled = done;
  }

  function step() {
    if (!target || !anchor) return;
    const full = copiesNeeded(target.metres, anchor.metres);
    if (laid >= full) return;
    laid += 1;
    paint();
  }

  lay.addEventListener('click', () => {
    stop();
    step();
  });

  /* Under reduced motion the copies arrive at once rather than more quickly.
   * BUILD.md section 10: an instant state change, not a shortened animation. */
  all.addEventListener('click', () => {
    stop();
    if (!target || !anchor) return;
    const full = copiesNeeded(target.metres, anchor.metres);
    if (prefersReducedMotion()) {
      laid = full;
      paint();
      return;
    }
    const tick = () => {
      step();
      if (laid < full) timer = setTimeout(tick, LAY_MS);
      else timer = 0;
    };
    tick();
  });

  again.addEventListener('click', () => {
    stop();
    laid = 0;
    paint();
  });

  if (targets.length > 1) {
    pickers.append(picker({
      label: 'What you are judging',
      items: targets,
      current: target,
      testid: 'chunk-target',
      onPick: (picked) => {
        stop();
        target = picked;
        laid = 0;
        paint();
      },
    }));
  }
  if (anchors.length > 1) {
    pickers.append(picker({
      label: 'What you are laying against it',
      items: anchors,
      current: anchor,
      testid: 'chunk-anchor',
      onPick: (picked) => {
        stop();
        anchor = picked;
        laid = 0;
        paint();
      },
    }));
  }

  paint();
  root.append(pickers, frame, count, running, actions, close);

  return {
    element: root,
    /* The only exploration holding a timer, and the reason the unit page tears
     * its explorations down when the route changes. */
    destroy: stop,
  };
}
