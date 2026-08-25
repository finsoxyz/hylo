/* The transfer screen.
 *
 * BUILD.md sections 5 and 11. Export to a file, import one back with a choice
 * of merge or replace, a restore code for moving without file handling, and a
 * plain explanation of where the data lives.
 *
 * This module does the browser side only: clicks, downloads, the file reader,
 * the clipboard. The serialising and the merge rules are in js/transfer.js,
 * the writes are the same ones the session flow makes, in js/session.js, and
 * the storage is behind js/store.js. Nothing here touches localStorage.
 *
 * Step 7 connects it to what a session actually writes. Before this step the
 * panel could carry a state between devices but could not show or correct the
 * practice record, could not report a field task, and never offered the export
 * that section 5 asks for every fortnight.
 *
 * It is a standalone page. The router arrives with the remaining screens, and
 * this becomes a route then without the panel itself changing.
 */

import { loadContent } from '../content.js';
import {
  discardActiveSession,
  forgetFieldTask,
  hasActiveSession,
  recordFieldTask,
  removeSession,
  setSession,
} from '../session.js';
import { defaultStorage, shouldOfferExport, store, summarise } from '../store.js';
import {
  describeIncoming,
  exportFilename,
  exportText,
  fromRestoreCode,
  mergeStates,
  parseExport,
  restoreCodeIsLong,
  toRestoreCode,
} from '../transfer.js';

const el = {
  summary: document.querySelector('[data-summary]'),
  storageNote: document.querySelector('[data-storage-note]'),
  record: document.querySelector('[data-record]'),
  recordBody: document.querySelector('[data-testid="session-rows"]'),
  recordEmpty: document.querySelector('[data-record-empty]'),
  recordDate: document.querySelector('[data-testid="session-date"]'),
  recordMinutes: document.querySelector('[data-testid="session-minutes"]'),
  recordDrills: document.querySelector('[data-testid="session-drills"]'),
  saveSession: document.querySelector('[data-testid="save-session"]'),
  removeSession: document.querySelector('[data-testid="remove-session"]'),
  recordNote: document.querySelector('[data-record-note]'),
  fieldPanel: document.querySelector('[data-field-panel]'),
  fieldList: document.querySelector('[data-testid="field-tasks"]'),
  fieldNote: document.querySelector('[data-field-note]'),
  offer: document.querySelector('[data-testid="export-offer"]'),
  offerLine: document.querySelector('[data-offer-line]'),
  dismissOffer: document.querySelector('[data-testid="dismiss-export-offer"]'),
  exportButton: document.querySelector('[data-testid="export-file"]'),
  exportNote: document.querySelector('[data-export-note]'),
  fileInput: document.querySelector('[data-testid="import-file"]'),
  importNote: document.querySelector('[data-import-note]'),
  compare: document.querySelector('[data-compare]'),
  compareBody: document.querySelector('[data-compare-body]'),
  merge: document.querySelector('[data-testid="apply-merge"]'),
  replace: document.querySelector('[data-testid="apply-replace"]'),
  makeCode: document.querySelector('[data-testid="make-code"]'),
  copyCode: document.querySelector('[data-testid="copy-code"]'),
  codeBox: document.querySelector('[data-testid="restore-code"]'),
  codeNote: document.querySelector('[data-code-note]'),
  applyCode: document.querySelector('[data-testid="apply-code"]'),
  reset: document.querySelector('[data-testid="reset-state"]'),
  resetNote: document.querySelector('[data-reset-note]'),
  discard: document.querySelector('[data-testid="discard-session"]'),
  discardNote: document.querySelector('[data-discard-note]'),
  status: document.querySelector('[data-status]'),
};

/* Every `field` lesson in the course, read once. Empty until the content
 * loads, and left empty if it cannot be read. */
let fieldTasks = [];

/* The state waiting on a merge or replace decision, or null. */
let incoming = null;

/* ------------------------------------------------------------------------ */
/* Rendering                                                                 */
/* ------------------------------------------------------------------------ */

const SUMMARY_ROWS = [
  ['Started', (s) => formatDate(s.createdAt)],
  ['Last used', (s) => formatDate(s.lastSeenAt)],
  ['Units touched', (s) => String(s.units)],
  ['Units done', (s) => String(s.unitsDone)],
  ['Anchors tracked', (s) => String(s.anchors)],
  ['Days practised', (s) => String(s.sessions)],
  ['Field tasks done', (s) => String(s.fieldTasks)],
];

function formatDate(value) {
  const time = Date.parse(value ?? '');
  if (Number.isNaN(time)) return 'not yet';
  return new Date(time).toISOString().slice(0, 10);
}

/** Every count in the summary is a measured quantity, so it is monospace. */
function renderSummary() {
  if (!el.summary) return;
  const counts = summarise(store.read());
  const rows = [];
  for (const [label, read] of SUMMARY_ROWS) {
    const term = document.createElement('dt');
    term.textContent = label;
    const value = document.createElement('dd');
    value.className = 'value';
    value.textContent = read(counts);
    rows.push(term, value);
  }
  el.summary.replaceChildren(...rows);
}

function renderCompare(comparison) {
  if (!el.compareBody) return;
  const rows = SUMMARY_ROWS.map(([label, read]) => {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = label;
    tr.append(th);
    for (const side of [comparison.mine, comparison.theirs, comparison.merged]) {
      const td = document.createElement('td');
      td.className = 'value';
      td.textContent = read(side);
      tr.append(td);
    }
    return tr;
  });
  el.compareBody.replaceChildren(...rows);
}

function say(message) {
  if (el.status) el.status.textContent = message;
}

function note(target, message, tone = 'plain') {
  if (!target) return;
  target.textContent = message;
  target.dataset.tone = tone;
}

/* ------------------------------------------------------------------------ */
/* The practice record                                                       */
/* ------------------------------------------------------------------------ */

/** A day, so `2026-08-20` rather than a locale's idea of what that is. */
function today() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

function cell(text, className = 'value') {
  const td = document.createElement('td');
  td.className = className;
  td.textContent = text;
  return td;
}

function renderRecord() {
  if (!el.recordBody) return;
  const rows = [...(store.read().sessions ?? [])];

  el.recordBody.replaceChildren(
    ...rows.map((row) => {
      const tr = document.createElement('tr');
      tr.dataset.day = row.date;

      const day = document.createElement('th');
      day.scope = 'row';
      day.textContent = row.date;
      tr.append(day);

      tr.append(cell(String(row.minutes ?? 0)));
      tr.append(cell(String(row.drills ?? 0)));
      /* A mean over no drills is not a small miss, it is no reading, and it
       * says so rather than printing a zero that would read as perfect. */
      tr.append(cell(typeof row.meanError === 'number' ? row.meanError.toFixed(3) : 'not scored'));
      return tr;
    }),
  );

  if (el.record) el.record.hidden = rows.length === 0;
  note(
    el.recordEmpty,
    rows.length === 0 ? 'No days recorded yet. Finishing a block writes one, and you can add one here.' : '',
  );

  /* Taking a day out is an action on the day in the form rather than a control
   * on every row. A fifth column of buttons pushed the drills and the mean
   * miss off the edge at 402px, and a table of counts is there to be read. */
  if (el.removeSession) el.removeSession.disabled = !rows.some((row) => row.date === el.recordDate?.value);
}

/**
 * Show what is already recorded for the day in the boxes.
 * Without this, opening the form on a day the course wrote and pressing save
 * would put two empty boxes over a real day's figures. The form corrects a
 * day, so it has to start from what that day says.
 */
function fillFromDay() {
  if (!el.recordDate) return;
  const row = (store.read().sessions ?? []).find((entry) => entry.date === el.recordDate.value);
  if (el.recordMinutes) el.recordMinutes.value = row ? String(row.minutes ?? 0) : '';
  if (el.recordDrills) el.recordDrills.value = row ? String(row.drills ?? 0) : '';
  if (el.removeSession) el.removeSession.disabled = row === undefined;
}

function onSaveDay() {
  const date = el.recordDate?.value ?? '';
  if (date === '') {
    note(el.recordNote, 'Pick the day before saving it.', 'error');
    return;
  }

  const typedMinutes = el.recordMinutes?.value ?? '';
  const typedDrills = el.recordDrills?.value ?? '';
  if (typedMinutes === '' && typedDrills === '') {
    note(el.recordNote, 'Say how long you practised, how many estimates you made, or both.', 'error');
    return;
  }

  const minutes = Number(typedMinutes === '' ? 0 : typedMinutes);
  const drills = Number(typedDrills === '' ? 0 : typedDrills);
  if (!Number.isFinite(minutes) || minutes < 0 || !Number.isFinite(drills) || drills < 0) {
    note(el.recordNote, 'Minutes and drills are counts, so neither can be negative.', 'error');
    return;
  }

  /* A mean miss describes the drills it was measured over, so it survives a
   * correction to the minutes and not a correction to the drill count. The
   * learner is not reporting an accuracy figure either way. */
  const existing = (store.read().sessions ?? []).find((row) => row.date === date);
  const meanError = existing && existing.drills === drills ? existing.meanError : null;

  /* What is typed becomes the day, rather than being added to it. A correction
   * that added itself to the figure it was correcting could not be used. */
  store.update((state) => {
    setSession(state, { date, minutes, drills, meanError });
  });
  store.flush();

  note(el.recordNote, `${date} now reads ${Math.round(minutes)} minutes and ${Math.round(drills)} drills.`);
  say(`Saved ${date}.`);
}

function onRemoveDay() {
  const date = el.recordDate?.value ?? '';
  if (date === '') return;
  store.update((state) => {
    removeSession(state, date);
  });
  store.flush();
  fillFromDay();
  note(el.recordNote, `${date} is out of the record.`);
  say(`Took ${date} out.`);
}

/* ------------------------------------------------------------------------ */
/* Field tasks                                                               */
/* ------------------------------------------------------------------------ */

/* BUILD.md section 6: a field task is performed away from the screen and
 * self-reported on return. This is the only place `fieldTasks` is written, so
 * without it the close of a session offers the same task every time. */

function renderFieldTasks() {
  if (!el.fieldList || fieldTasks.length === 0) return;
  const reported = store.read().fieldTasks ?? {};

  el.fieldList.replaceChildren(
    ...fieldTasks.map((task) => {
      const done = reported[task.id];

      const row = document.createElement('div');
      row.className = 'task-row';
      row.dataset.task = task.id;

      const title = document.createElement('p');
      title.className = 'task-row__title';
      title.textContent = task.title ?? task.id;

      const state = document.createElement('p');
      state.className = 'task-row__state value';
      state.textContent = done ? `Reported ${formatDate(done.completedAt)}` : 'Not reported';

      const label = document.createElement('label');
      label.className = 'field';
      const caption = document.createElement('span');
      caption.className = 'visually-hidden';
      caption.textContent = `What you found for: ${task.title ?? task.id}`;
      const box = document.createElement('textarea');
      box.className = 'note-box';
      box.rows = 2;
      box.dataset.testid = 'field-note';
      box.placeholder = 'What did you measure?';
      box.value = done?.note ?? '';
      label.append(caption, box);

      const actions = document.createElement('div');
      actions.className = 'panel__actions';

      const save = document.createElement('button');
      save.type = 'button';
      save.className = 'button button--secondary';
      save.dataset.testid = 'save-field-task';
      save.textContent = done ? 'Save this note' : 'Report this';
      save.addEventListener('click', () => onReportTask(task, box.value));
      actions.append(save);

      if (done) {
        const undo = document.createElement('button');
        undo.type = 'button';
        undo.className = 'button button--secondary';
        undo.dataset.testid = 'forget-field-task';
        undo.textContent = 'Not done after all';
        undo.addEventListener('click', () => onForgetTask(task));
        actions.append(undo);
      }

      row.append(title, state, label, actions);
      return row;
    }),
  );

  if (el.fieldPanel) el.fieldPanel.hidden = false;
}

function onReportTask(task, text) {
  store.update((state) => {
    recordFieldTask(state, task.id, text);
  });
  store.flush();
  note(el.fieldNote, `Reported: ${task.title ?? task.id}.`);
  say('Reported.');
}

function onForgetTask(task) {
  store.update((state) => {
    forgetFieldTask(state, task.id);
  });
  store.flush();
  note(el.fieldNote, `${task.title ?? task.id} is open again, and the course will offer it.`);
  say('Reopened.');
}

/* ------------------------------------------------------------------------ */
/* The export offer                                                          */
/* ------------------------------------------------------------------------ */

/* BUILD.md section 5: offer an export every 14 days of active use, dismissible
 * and never modal on launch. So it is a line inside the export panel, and
 * waving it away restarts the fortnight rather than switching it off. */

function renderOffer() {
  if (!el.offer) return;
  const state = store.read();
  const due = shouldOfferExport(state);
  el.offer.hidden = !due;
  if (!due) return;

  note(
    el.offerLine,
    state.lastExportedAt
      ? 'It has been a fortnight since you last saved a file. What is on this device is the only copy.'
      : 'You have been at this a fortnight and have not saved a file yet. What is on this device is the only copy.',
  );
}

function onDismissOffer() {
  store.update((state) => {
    state.exportPromptDismissedAt = new Date().toISOString();
  });
  store.flush();
  renderOffer();
  say('Put off for a fortnight.');
}

/* ------------------------------------------------------------------------ */
/* The session in progress                                                   */
/* ------------------------------------------------------------------------ */

function renderDiscard() {
  if (!el.discard) return;
  const live = hasActiveSession(store.read());
  el.discard.disabled = !live;
  if (!live) note(el.discardNote, 'There is no unfinished session on this device.');
}

function onDiscard() {
  const confirmed = globalThis.confirm(
    'Throw away the session in progress? The answers you have already given stay saved. Only your place in it goes.',
  );
  if (!confirmed) {
    say('Nothing changed.');
    return;
  }
  store.update((state) => {
    discardActiveSession(state);
  });
  store.flush();
  note(el.discardNote, 'Thrown away. The next session starts from the beginning.');
  say('Thrown away.');
}

/* ------------------------------------------------------------------------ */
/* Export                                                                    */
/* ------------------------------------------------------------------------ */

/**
 * Hand the file to the browser.
 * An object URL rather than a data URL, because a state with a long history
 * makes a data URL longer than some browsers will follow.
 */
function download(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  /* Revoked on the next frame rather than straight away: Safari has not always
   * finished reading the blob by the time the click handler returns. */
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function onExport() {
  const now = new Date();
  const state = store.update((current) => {
    current.lastExportedAt = now.toISOString();
    current.exportPromptDismissedAt = null;
    return current;
  });
  store.flush();

  const filename = exportFilename(now);
  download(filename, exportText(state), 'application/json');

  note(el.exportNote, `Saved as ${filename}.`);
  say(`Exported to ${filename}.`);
}

/* ------------------------------------------------------------------------ */
/* Import                                                                    */
/* ------------------------------------------------------------------------ */

function offerChoice(state, source) {
  incoming = state;
  renderCompare(describeIncoming(store.read(), state));
  if (el.compare) el.compare.hidden = false;

  /* Say so before the choice rather than after it. A merge keeps this
   * device's unfinished session and a replace takes the incoming one, and
   * which of those the learner wants is not something the counts can show. */
  const carries = hasActiveSession(state)
    ? ' It carries a session left part way through, which a replace would pick up and a merge would leave alone.'
    : '';
  note(el.importNote, `Read ${source}. Nothing has changed yet.${carries}`);
  say('Choose merge or replace.');
}

function clearChoice() {
  incoming = null;
  if (el.compare) el.compare.hidden = true;
  if (el.fileInput) el.fileInput.value = '';
}

async function onFileChosen(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const state = parseExport(await file.text());
    offerChoice(state, file.name);
  } catch (error) {
    clearChoice();
    note(el.importNote, error.message, 'error');
    say('That file could not be read.');
  }
}

function onMerge() {
  if (!incoming) return;
  const merged = mergeStates(store.read(), incoming);
  store.replace(merged);
  clearChoice();
  note(el.importNote, 'Merged. Nothing that was already done was undone.');
  say('Merged.');
}

function onReplace() {
  if (!incoming) return;
  const confirmed = globalThis.confirm(
    'Replace everything saved on this device with the imported state? What is here now will be gone.',
  );
  if (!confirmed) {
    say('Replace cancelled. Nothing changed.');
    return;
  }
  store.replace(incoming);
  clearChoice();
  note(el.importNote, 'Replaced. This device now holds what was imported.');
  say('Replaced.');
}

/* ------------------------------------------------------------------------ */
/* Restore code                                                              */
/* ------------------------------------------------------------------------ */

function onMakeCode() {
  const code = toRestoreCode(store.read());
  if (el.codeBox) el.codeBox.value = code;
  if (el.copyCode) el.copyCode.disabled = false;

  if (restoreCodeIsLong(code)) {
    note(
      el.codeNote,
      `This code is ${code.length} characters, which is long enough to get truncated by whatever you paste it into. Use the file export instead.`,
      'warn',
    );
  } else {
    note(el.codeNote, `${code.length} characters. Select all of it, including the end.`);
  }
  say('Restore code ready.');
}

async function onCopyCode() {
  const code = el.codeBox?.value ?? '';
  if (code === '') return;
  try {
    await navigator.clipboard.writeText(code);
    note(el.codeNote, 'Copied.');
    say('Copied.');
  } catch {
    /* Clipboard access is denied on an insecure host and in some embedded
     * browsers. Selecting the text is the fallback that always works. */
    el.codeBox?.select();
    note(el.codeNote, 'This browser blocked the copy. The code is selected, so copy it by hand.', 'warn');
  }
}

function onApplyCode() {
  const code = el.codeBox?.value ?? '';
  try {
    offerChoice(fromRestoreCode(code), 'the restore code');
    note(el.codeNote, 'Read. Choose merge or replace in the import panel above.');
  } catch (error) {
    note(el.codeNote, error.message, 'error');
    say('That code could not be read.');
  }
}

/* ------------------------------------------------------------------------ */
/* Reset                                                                     */
/* ------------------------------------------------------------------------ */

function onReset() {
  const confirmed = globalThis.confirm('Clear everything saved on this device and start again?');
  if (!confirmed) {
    say('Reset cancelled. Nothing changed.');
    return;
  }
  store.reset();
  clearChoice();
  note(el.resetNote, 'Cleared. This device is back to a first run state.');
  say('Cleared.');
}

/* ------------------------------------------------------------------------ */
/* Wiring                                                                    */
/* ------------------------------------------------------------------------ */

el.exportButton?.addEventListener('click', onExport);
el.dismissOffer?.addEventListener('click', onDismissOffer);
el.fileInput?.addEventListener('change', onFileChosen);
el.merge?.addEventListener('click', onMerge);
el.replace?.addEventListener('click', onReplace);
el.makeCode?.addEventListener('click', onMakeCode);
el.copyCode?.addEventListener('click', onCopyCode);
el.applyCode?.addEventListener('click', onApplyCode);
el.saveSession?.addEventListener('click', onSaveDay);
el.removeSession?.addEventListener('click', onRemoveDay);
el.reset?.addEventListener('click', onReset);
el.discard?.addEventListener('click', onDiscard);

/* Say plainly where the data is, and say so differently when the browser is
 * refusing storage, because in that case nothing here survives the tab. */
if (defaultStorage().kind === 'memory') {
  note(
    el.storageNote,
    'This browser is refusing local storage, so nothing is being saved between visits. Export a file before you close the tab.',
    'error',
  );
} else {
  note(el.storageNote, `Held in this browser under ${store.key}.`);
}

/* The form opens on today, which is the day being corrected almost every time
 * it is used, and fills from whatever that day already says. Both are reads,
 * so nothing is written by arriving on the page. */
if (el.recordDate && el.recordDate.value === '') el.recordDate.value = today();
el.recordDate?.addEventListener('change', fillFromDay);
fillFromDay();

/** Everything the state drives. One function, so nothing can be left stale. */
function renderAll() {
  renderSummary();
  renderRecord();
  renderFieldTasks();
  renderOffer();
  renderDiscard();
}

renderAll();
store.subscribe(renderAll);

/* The field tasks are the one part of this page that needs the course itself.
 * A content failure is loud in the console with the offending file and key,
 * per BUILD.md section 4, and silent on screen: the panel stays hidden and
 * everything else here, which is what the learner came for, keeps working. */
loadContent()
  .then((content) => {
    fieldTasks = [];
    for (const unitId of content.unitOrder) {
      for (const lesson of content.units.get(unitId)?.lessons ?? []) {
        if (lesson.type === 'field') fieldTasks.push(lesson);
      }
    }
    renderFieldTasks();
  })
  .catch((error) => {
    console.error(`gradation: the field tasks could not be read. ${error.message}`);
  });
