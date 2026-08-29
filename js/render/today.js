/* The Today screen.
 *
 * BUILD.md section 11: what is due, the day's session, and the rail showing
 * overall progress. One primary action: begin.
 *
 * This is the entry view that used to live inside `js/render/session.js`,
 * moved to its proper home now that there is a router to reach it by. The
 * session screen no longer paints an entry of its own.
 *
 * The 14 day export offer lands here too. `shouldOfferExport` in
 * `js/store.js` has been written and tested since step 3 with nothing calling
 * it; BUILD.md section 5 asks for the offer to be dismissible and never modal
 * on launch, which is why it is a panel in the flow of the screen rather than
 * a dialog over it.
 */

import { toHash } from '../router.js';
import { progressBar } from '../components/progress-bar.js';
import { courseProgress, heldSession } from '../progress.js';
import { shouldOfferExport } from '../store.js';
import { button, el, link } from './dom.js';
import { sectionHead } from './chips.js';
import { glyph } from './glyphs.js';

/* A row of the day's figures.
 *
 * Still a description list, because that is what these are and because the
 * pairing is what a screen reader needs. The mark in the term and the bar
 * under the figure are what stop four of them reading as a block of text.
 * `mark` is decoration: the word beside it says the same thing. */
function summaryRow(list, term, value, { mark, fraction = null, meterLabel, waiting = false } = {}) {
  const key = el('dt', waiting ? 'summary__term is-waiting' : 'summary__term');
  if (mark) key.append(glyph(mark, waiting ? 'glyph--active' : ''));
  key.append(el('span', '', term));

  const figure = el('dd', 'value');
  figure.append(el('span', '', value));
  if (fraction !== null) {
    const meter = el('div', 'summary__meter');
    meter.append(progressBar(fraction, meterLabel ?? `${term}, ${value}.`));
    figure.append(meter);
  }
  list.append(key, figure);
}

/**
 * Paint Today into `mount`.
 * `go` is the router's navigate function, so this screen never builds a hash
 * for an action; only for a link, where an anchor is the right element.
 */
export function mountToday({ mount, content, store, go, clock = () => new Date() }) {
  const now = clock();
  const state = store.read();
  const held = heldSession(state);
  const progress = courseProgress(content, state, now);

  const head = el('div', 'stack session-entry');
  head.dataset.viewHead = '';
  head.tabIndex = -1;

  head.append(el('h1', 'transfer-title', held ? 'Pick up where you stopped' : 'Today'));

  const target = state.settings?.dailyTargetMinutes ?? 10;
  const total = progress.unitsTotal;
  const lines = el('dl', 'summary summary--marked');
  summaryRow(lines, 'Today', `about ${target} minutes`, { mark: 'today' });
  /* Something waiting is the one figure here worth a colour. A day with
   * nothing due is a normal day, so a zero stays quiet. */
  summaryRow(lines, 'Due now', String(progress.dueNow), { mark: 'due', waiting: progress.dueNow > 0 });
  summaryRow(lines, 'Units started', `${progress.unitsStarted} of ${total}`, {
    mark: 'started',
    fraction: total === 0 ? 0 : progress.unitsStarted / total,
    meterLabel: `${progress.unitsStarted} of ${total} units started.`,
  });
  summaryRow(lines, 'Units done', String(progress.unitsDone), {
    mark: 'done',
    fraction: total === 0 ? 0 : progress.unitsDone / total,
    meterLabel: `${progress.unitsDone} of ${total} units are marked done.`,
  });
  head.append(lines);

  /* What the session will actually be, said plainly. A day with nothing due is
   * a normal day, not a failure, and BUILD.md section 3 rule 6 rules out any
   * copy that treats a gap as one. */
  let shape;
  if (held) {
    shape = `A session was left part way through, at item ${held.cursor + 1} of ${held.total}. It carries on at the same item.`;
  } else if (progress.dueNow > 0) {
    shape = 'A warm up on what is due, one new piece of teaching, then a block of estimates. Nothing is lost if you stop part way.';
  } else if (progress.newWaiting) {
    shape = 'Nothing is due for review, so the session opens on new teaching and a block of estimates. Nothing is lost if you stop part way.';
  } else {
    shape = 'Nothing is due and every lesson has been read once. The session fills with the anchors you have gone longest without seeing.';
  }
  head.append(el('p', 'prose', shape));

  const actions = el('div', 'session-actions');
  const begin = button(held ? 'Carry on' : 'Begin', { testid: 'begin-session' });
  begin.addEventListener('click', () => go('session'));
  actions.append(begin);
  actions.append(link('Course map', toHash('rail'), { className: 'link', testid: 'today-rail' }));
  head.append(actions);

  const nodes = [head];

  /* The foundation sequence, offered while any of it is unread. It is not part
   * of the session and never becomes due, so Today is the only place it can be
   * surfaced at all. BUILD.md section 3 rule 6 rules out treating an unread
   * sequence as something owed, so this states what it is and stops. */
  const foundation = (content.foundation ?? [])
    .map((unitId) => content.units.get(unitId))
    .filter(Boolean);
  const unreadFoundation = foundation.filter((unit) => {
    const seen = new Set(state.units?.[unit.id]?.lessonsSeen ?? []);
    return unit.lessons.some((lesson) => lesson.teaching && !seen.has(lesson.id));
  });

  if (unreadFoundation.length > 0) {
    const panel = el('section', 'panel');
    panel.dataset.testid = 'foundation-offer';
    panel.append(
      sectionHead('Foundation', 'reading'),
      el('h2', 'panel__title', 'Start with the groundwork'),
      el('p', 'prose', 'What the base units are, how the prefixes work as one decimal ladder, and how this course goes about things. It takes under an hour to read, it is not scored, and it makes everything after it shorter.'),
    );
    const row = el('div', 'panel__actions');
    row.append(link(
      unreadFoundation.length === foundation.length ? 'Read the first part' : 'Carry on reading',
      toHash('unit', { unitId: unreadFoundation[0].id }),
      { className: 'link', testid: 'foundation-offer-go' },
    ));
    panel.append(row);
    nodes.push(panel);
  }

  /* The export offer. Dismissing it restarts the fortnight rather than
   * switching it off, which is what `shouldOfferExport` already implements. */
  if (shouldOfferExport(state, now)) {
    const offer = el('section', 'panel');
    offer.dataset.testid = 'export-offer';
    offer.append(
      sectionHead('Backup', 'archive'),
      el('h2', 'panel__title', 'Save a copy of your progress'),
      el('p', 'prose', 'Everything is held in this browser and nothing else has a copy. Clearing site data would take it. Two weeks of work is a reasonable amount to keep somewhere else.'),
    );
    const row = el('div', 'panel__actions');
    const save = button('Go to transfer', { testid: 'export-offer-go' });
    save.addEventListener('click', () => go('transfer'));
    const later = button('Not now', { testid: 'export-offer-dismiss', variant: 'button--secondary' });
    later.addEventListener('click', () => {
      store.update((current) => {
        current.exportPromptDismissedAt = new Date().toISOString();
      });
      offer.remove();
    });
    row.append(save, later);
    offer.append(row);
    nodes.push(offer);
  }

  const last = (state.sessions ?? []).at(-1);
  if (last) {
    const recent = el('p', 'action-note', `Last practised on ${last.date}.`);
    nodes.push(recent);
  }

  mount.replaceChildren(...nodes);
}
