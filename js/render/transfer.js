/* The transfer screen.
 *
 * BUILD.md sections 5 and 11. Export to a file, import one back with a choice
 * of merge or replace, a restore code for moving without file handling, and a
 * plain explanation of where the data lives.
 *
 * This module does the browser side only: clicks, downloads, the file reader,
 * the clipboard. The serialising and the merge rules are in js/transfer.js,
 * and the storage is behind js/store.js. Nothing here touches localStorage.
 *
 * It is a standalone page for now. The router arrives at build step 7, and
 * this becomes a route then without the panel itself changing.
 */

import { defaultStorage, store, summarise } from '../store.js';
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
  status: document.querySelector('[data-status]'),
};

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
  renderSummary();
}

/* ------------------------------------------------------------------------ */
/* Import                                                                    */
/* ------------------------------------------------------------------------ */

function offerChoice(state, source) {
  incoming = state;
  renderCompare(describeIncoming(store.read(), state));
  if (el.compare) el.compare.hidden = false;
  note(el.importNote, `Read ${source}. Nothing has changed yet.`);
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
  renderSummary();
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
  renderSummary();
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
  renderSummary();
  note(el.resetNote, 'Cleared. This device is back to a first run state.');
  say('Cleared.');
}

/* ------------------------------------------------------------------------ */
/* Wiring                                                                    */
/* ------------------------------------------------------------------------ */

el.exportButton?.addEventListener('click', onExport);
el.fileInput?.addEventListener('change', onFileChosen);
el.merge?.addEventListener('click', onMerge);
el.replace?.addEventListener('click', onReplace);
el.makeCode?.addEventListener('click', onMakeCode);
el.copyCode?.addEventListener('click', onCopyCode);
el.applyCode?.addEventListener('click', onApplyCode);
el.reset?.addEventListener('click', onReset);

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

renderSummary();
store.subscribe(renderSummary);
