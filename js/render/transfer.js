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
 * It was a standalone page through steps 3 to 7 and is a route from step 8, so
 * the markup that was in `transfer.html` is built here instead. The panels,
 * the copy and the handlers are unchanged; only where the nodes come from is
 * different.
 */

import { toHash } from '../router.js';
import { defaultStorage, summarise } from '../store.js';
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
import { button, el, link } from './dom.js';
import { sectionHead } from './chips.js';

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

/* ------------------------------------------------------------------------ */
/* The markup                                                                */
/* ------------------------------------------------------------------------ */

/* Five panels of identical grey label over serif heading is a screen you have
 * to read before you can navigate it. A mark per section is one the eye can
 * jump around, and on this screen the difference between saving a file and
 * clearing the device is worth seeing from the top. */
function panel(sectionLabel, title, id, mark) {
  const node = el('section', 'panel');
  node.setAttribute('aria-labelledby', id);
  const heading = el('h2', 'panel__title', title);
  heading.id = id;
  node.append(sectionHead(sectionLabel, mark), heading);
  return node;
}

function build() {
  const head = el('header', 'stack transfer-head');
  head.dataset.viewHead = '';
  head.tabIndex = -1;
  head.append(el('h1', 'transfer-title', 'Transfer'));
  head.append(el(
    'p',
    'prose',
    'Your progress is kept in this browser, on this device, under a single key. It survives closing the tab and restarting the machine. It does not survive clearing site data, and it does not follow you to another browser or another phone. Everything on this screen exists so that it can.',
  ));
  const back = el('p', 'transfer-back');
  back.append(link('Back to today', toHash('today')));
  head.append(back);

  /* ---- What is saved here ---- */
  const state = panel('On this device', 'What is saved here', 'state-heading', 'archive');
  const summary = el('dl', 'summary');
  summary.dataset.summary = '';
  const storageNote = el('p', 'panel__note');
  storageNote.dataset.storageNote = '';
  state.append(summary, storageNote);

  /* ---- Export ---- */
  const exportPanel = panel('Export', 'Save a file', 'export-heading', 'download');
  exportPanel.append(el(
    'p',
    'prose',
    "Writes everything above to a JSON file named with today's date. Keep it somewhere that is backed up. It is plain text, so you can open it and read it.",
  ));
  const exportButton = button('Download the file', { testid: 'export-file' });
  const exportActions = el('div', 'panel__actions');
  exportActions.append(exportButton);
  const exportNote = el('p', 'panel__note');
  exportNote.dataset.exportNote = '';
  exportPanel.append(exportActions, exportNote);

  /* ---- Import ---- */
  const importPanel = panel('Import', 'Read a file back', 'import-heading', 'upload');
  importPanel.append(el(
    'p',
    'prose',
    'Choose a file you exported before. Nothing changes until you pick merge or replace, and you will see what each one would do first.',
  ));

  const fileLabel = el('label', 'button button--secondary file-button', 'Choose a file');
  const fileInput = el('input', 'visually-hidden');
  fileInput.type = 'file';
  fileInput.accept = 'application/json,.json';
  fileInput.dataset.testid = 'import-file';
  fileLabel.append(fileInput);
  const importActions = el('div', 'panel__actions');
  importActions.append(fileLabel);
  const importNote = el('p', 'panel__note');
  importNote.dataset.importNote = '';
  importPanel.append(importActions, importNote);

  const compare = el('div', 'compare');
  compare.dataset.compare = '';
  compare.hidden = true;
  const table = el('table', 'compare__table');
  const caption = el('caption', 'section-label', 'What each choice does');
  const thead = el('thead');
  const headRow = el('tr');
  for (const label of ['Counts', 'Here now', 'In the file', 'After a merge']) {
    const cell = el('th', '', label);
    cell.scope = 'col';
    headRow.append(cell);
  }
  thead.append(headRow);
  const tbody = el('tbody');
  tbody.dataset.compareBody = '';
  table.append(caption, thead, tbody);
  compare.append(table);
  compare.append(el(
    'p',
    'prose',
    'A merge takes the further along of the two for every unit and anchor, so nothing you have already done is undone. A replace throws away what is on this device and keeps only the file.',
  ));
  const mergeButton = button('Merge', { testid: 'apply-merge' });
  const replaceButton = button('Replace', { testid: 'apply-replace', variant: 'button--secondary' });
  const compareActions = el('div', 'panel__actions');
  compareActions.append(mergeButton, replaceButton);
  compare.append(compareActions);
  importPanel.append(compare);

  /* ---- Restore code ---- */
  const codePanel = panel('Restore code', 'Move without a file', 'code-heading', 'key');
  codePanel.append(el(
    'p',
    'prose',
    'The same saved state as a block of text. Copy it on one device, paste it on the next. It is quicker than handling a file and it fits in a note or a message to yourself.',
  ));
  const makeCode = button('Make a code', { testid: 'make-code', variant: 'button--secondary' });
  const copyCode = button('Copy', { testid: 'copy-code', variant: 'button--secondary' });
  copyCode.disabled = true;
  const codeActions = el('div', 'panel__actions');
  codeActions.append(makeCode, copyCode);

  const codeField = el('label', 'field');
  codeField.append(el('span', 'section-label', 'Code'));
  const codeBox = el('textarea', 'code-box');
  codeBox.rows = 5;
  codeBox.spellcheck = false;
  codeBox.autocapitalize = 'off';
  codeBox.autocomplete = 'off';
  codeBox.dataset.testid = 'restore-code';
  codeBox.placeholder = 'Paste a code here to restore it, or make one to carry away.';
  codeField.append(codeBox);

  const codeNote = el('p', 'panel__note');
  codeNote.dataset.codeNote = '';
  const applyCode = button('Restore from this code', { testid: 'apply-code' });
  const applyActions = el('div', 'panel__actions');
  applyActions.append(applyCode);
  codePanel.append(codeActions, codeField, codeNote, applyActions);

  /* ---- Reset ---- */
  const resetPanel = panel('Reset', 'Start again', 'reset-heading', 'reset');
  resetPanel.append(el(
    'p',
    'prose',
    'Clears everything saved on this device and returns the course to a first run state. Export a file first if you may want any of it back.',
  ));
  const resetButton = button('Clear this device', { testid: 'reset-state', variant: 'button--secondary' });
  const resetActions = el('div', 'panel__actions');
  resetActions.append(resetButton);
  const resetNote = el('p', 'panel__note');
  resetNote.dataset.resetNote = '';
  resetPanel.append(resetActions, resetNote);

  const status = el('p', 'status-line');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.dataset.status = '';

  return {
    nodes: [head, state, exportPanel, importPanel, codePanel, resetPanel, status],
    ui: {
      summary,
      storageNote,
      exportButton,
      exportNote,
      fileInput,
      importNote,
      compare,
      compareBody: tbody,
      merge: mergeButton,
      replace: replaceButton,
      makeCode,
      copyCode,
      codeBox,
      codeNote,
      applyCode,
      reset: resetButton,
      status,
    },
  };
}

/* ------------------------------------------------------------------------ */
/* The screen                                                                */
/* ------------------------------------------------------------------------ */

/**
 * Paint the transfer screen into `mount` and wire it to the store.
 * Returns a teardown that drops the store subscription, so leaving the route
 * does not leave a listener redrawing a screen nobody is on.
 */
export function mountTransfer({ mount, store }) {
  const { nodes, ui } = build();

  /* The state waiting on a merge or replace decision, or null. */
  let incoming = null;

  /** Every count in the summary is a measured quantity, so it is monospace. */
  function renderSummary() {
    const counts = summarise(store.read());
    const rows = [];
    for (const [label, read] of SUMMARY_ROWS) {
      rows.push(el('dt', '', label), el('dd', 'value', read(counts)));
    }
    ui.summary.replaceChildren(...rows);
  }

  function renderCompare(comparison) {
    const rows = SUMMARY_ROWS.map(([label, read]) => {
      const tr = el('tr');
      const th = el('th', '', label);
      th.scope = 'row';
      tr.append(th);
      for (const side of [comparison.mine, comparison.theirs, comparison.merged]) {
        tr.append(el('td', 'value', read(side)));
      }
      return tr;
    });
    ui.compareBody.replaceChildren(...rows);
  }

  function say(message) {
    ui.status.textContent = message;
  }

  function note(target, message, tone = 'plain') {
    target.textContent = message;
    target.dataset.tone = tone;
  }

  /* ---- Export ---- */

  /**
   * Hand the file to the browser.
   * An object URL rather than a data URL, because a state with a long history
   * makes a data URL longer than some browsers will follow.
   */
  function download(filename, text, type) {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const anchor = el('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    /* Revoked on the next frame rather than straight away: Safari has not
     * always finished reading the blob by the time the handler returns. */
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

    note(ui.exportNote, `Saved as ${filename}.`);
    say(`Exported to ${filename}.`);
    renderSummary();
  }

  /* ---- Import ---- */

  function offerChoice(state, source) {
    incoming = state;
    renderCompare(describeIncoming(store.read(), state));
    ui.compare.hidden = false;
    note(ui.importNote, `Read ${source}. Nothing has changed yet.`);
    say('Choose merge or replace.');
  }

  function clearChoice() {
    incoming = null;
    ui.compare.hidden = true;
    ui.fileInput.value = '';
  }

  async function onFileChosen(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const state = parseExport(await file.text());
      offerChoice(state, file.name);
    } catch (error) {
      clearChoice();
      note(ui.importNote, error.message, 'error');
      say('That file could not be read.');
    }
  }

  function onMerge() {
    if (!incoming) return;
    const merged = mergeStates(store.read(), incoming);
    store.replace(merged);
    clearChoice();
    renderSummary();
    note(ui.importNote, 'Merged. Nothing that was already done was undone.');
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
    note(ui.importNote, 'Replaced. This device now holds what was imported.');
    say('Replaced.');
  }

  /* ---- Restore code ---- */

  function onMakeCode() {
    const code = toRestoreCode(store.read());
    ui.codeBox.value = code;
    ui.copyCode.disabled = false;

    if (restoreCodeIsLong(code)) {
      note(
        ui.codeNote,
        `This code is ${code.length} characters, which is long enough to get truncated by whatever you paste it into. Use the file export instead.`,
        'warn',
      );
    } else {
      note(ui.codeNote, `${code.length} characters. Select all of it, including the end.`);
    }
    say('Restore code ready.');
  }

  async function onCopyCode() {
    const code = ui.codeBox.value ?? '';
    if (code === '') return;
    try {
      await navigator.clipboard.writeText(code);
      note(ui.codeNote, 'Copied.');
      say('Copied.');
    } catch {
      /* Clipboard access is denied on an insecure host and in some embedded
       * browsers. Selecting the text is the fallback that always works. */
      ui.codeBox.select();
      note(ui.codeNote, 'This browser blocked the copy. The code is selected, so copy it by hand.', 'warn');
    }
  }

  function onApplyCode() {
    const code = ui.codeBox.value ?? '';
    try {
      offerChoice(fromRestoreCode(code), 'the restore code');
      note(ui.codeNote, 'Read. Choose merge or replace in the import panel above.');
    } catch (error) {
      note(ui.codeNote, error.message, 'error');
      say('That code could not be read.');
    }
  }

  /* ---- Reset ---- */

  function onReset() {
    const confirmed = globalThis.confirm('Clear everything saved on this device and start again?');
    if (!confirmed) {
      say('Reset cancelled. Nothing changed.');
      return;
    }
    store.reset();
    clearChoice();
    renderSummary();
    note(ui.resetNote, 'Cleared. This device is back to a first run state.');
    say('Cleared.');
  }

  /* ---- Wiring ---- */

  ui.exportButton.addEventListener('click', onExport);
  ui.fileInput.addEventListener('change', onFileChosen);
  ui.merge.addEventListener('click', onMerge);
  ui.replace.addEventListener('click', onReplace);
  ui.makeCode.addEventListener('click', onMakeCode);
  ui.copyCode.addEventListener('click', onCopyCode);
  ui.applyCode.addEventListener('click', onApplyCode);
  ui.reset.addEventListener('click', onReset);

  /* Say plainly where the data is, and say so differently when the browser is
   * refusing storage, because in that case nothing here survives the tab. */
  if (defaultStorage().kind === 'memory') {
    note(
      ui.storageNote,
      'This browser is refusing local storage, so nothing is being saved between visits. Export a file before you close the tab.',
      'error',
    );
  } else {
    note(ui.storageNote, `Held in this browser under ${store.key}.`);
  }

  renderSummary();
  const unsubscribe = store.subscribe(renderSummary);

  mount.replaceChildren(...nodes);

  return () => unsubscribe();
}
