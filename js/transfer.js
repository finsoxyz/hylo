/* Backup and transfer.
 *
 * BUILD.md section 5. Three ways out of a device and back into another one:
 * a downloaded JSON file, the same file read back with a choice of merge or
 * replace, and a base64 restore code for a quick move without file handling.
 *
 * Everything here is pure. No DOM, no storage, no clipboard. The screen module
 * at js/render/transfer.js does the talking to the browser, and this file can
 * be driven straight from a test.
 */

import { STATE_VERSION, migrate, normalise, summarise } from './store.js';

/* BUILD.md section 5. Past this length a restore code is unwieldy to select,
 * paste and carry between devices, and the file is the better route. */
export const RESTORE_CODE_WARN_LENGTH = 8000;

/* ------------------------------------------------------------------------ */
/* Serialising                                                               */
/* ------------------------------------------------------------------------ */

/** `gradation-2026-08-24.json`, dated so a folder of them sorts by itself. */
export function exportFilename(now = new Date()) {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `gradation-${yyyy}-${mm}-${dd}.json`;
}

/**
 * The text of an export file.
 * Indented, because the learner may well open it, and a wall of one line JSON
 * gives them no way to see that their progress is really in there.
 */
export function exportText(state) {
  return `${JSON.stringify(state, null, 2)}\n`;
}

/**
 * Read an export file back.
 * Returns the state, ready to hand to the store. Throws with a message
 * written to be shown to the learner as it stands.
 */
export function parseExport(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`That file is not readable JSON. ${error.message}`);
  }
  const migrated = migrate(parsed);
  return normalise(migrated.state).state;
}

/* ------------------------------------------------------------------------ */
/* The restore code                                                          */
/* ------------------------------------------------------------------------ */

/* btoa and atob work on bytes, not on characters, and throw on anything above
 * U+00FF. A field task note is free text the learner typed, so it can hold an
 * accented letter or an emoji. Going through TextEncoder means the code
 * survives whatever they wrote. */

function bytesToBase64(bytes) {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function base64ToBytes(code) {
  const binary = atob(code);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * State as a base64 block, no line breaks.
 * Compact rather than indented: the code is for pasting, not for reading, and
 * every space in it is a character the learner has to carry.
 */
export function toRestoreCode(state) {
  const bytes = new TextEncoder().encode(JSON.stringify(state));
  return bytesToBase64(bytes);
}

/** Read a restore code back. Whitespace anywhere in it is ignored. */
export function fromRestoreCode(code) {
  const cleaned = String(code).replace(/\s+/g, '');
  if (cleaned === '') throw new Error('The restore code is empty.');
  let json;
  try {
    json = new TextDecoder().decode(base64ToBytes(cleaned));
  } catch {
    throw new Error('That restore code is damaged. Copy it again from the device it came from, making sure the whole block is selected.');
  }
  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('That restore code decoded, but what came out is not a saved state.');
  }
  const migrated = migrate(parsed);
  return normalise(migrated.state).state;
}

/** Whether a code is long enough that the file is the better route. */
export function restoreCodeIsLong(code) {
  return code.length > RESTORE_CODE_WARN_LENGTH;
}

/* ------------------------------------------------------------------------ */
/* Merging                                                                   */
/* ------------------------------------------------------------------------ */

/* The one rule this whole section follows:
 *
 *   A merge never takes progress away, and never turns an imperial reveal
 *   back on.
 *
 * Both halves matter. The first is obvious. The second is a product rule:
 * BUILD.md section 3, rules 2 and 4 say an imperial equivalent appears at most
 * once per anchor and never again once a unit is done. If merging a stale
 * backup could reset `imperialShown` to false, a learner could bring the
 * reveal back for an anchor that has already had it, simply by importing an
 * old file. So every sticky flag is merged with a logical or, and every count
 * with a maximum. The safe direction is always the more advanced one.
 */

const UNIT_STATUS_RANK = { untouched: 0, learning: 1, done: 2 };

function laterOf(a, b) {
  const ta = Date.parse(a ?? '');
  const tb = Date.parse(b ?? '');
  if (Number.isNaN(ta)) return Number.isNaN(tb) ? null : b;
  if (Number.isNaN(tb)) return a;
  return ta >= tb ? a : b;
}

function earlierOf(a, b) {
  const ta = Date.parse(a ?? '');
  const tb = Date.parse(b ?? '');
  if (Number.isNaN(ta)) return Number.isNaN(tb) ? null : b;
  if (Number.isNaN(tb)) return a;
  return ta <= tb ? a : b;
}

function maxNumber(a, b, fallback = 0) {
  const na = Number.isFinite(a) ? a : fallback;
  const nb = Number.isFinite(b) ? b : fallback;
  return Math.max(na, nb);
}

function mergeUnit(mine, theirs) {
  if (!mine) return { ...theirs };
  if (!theirs) return { ...mine };

  const rankMine = UNIT_STATUS_RANK[mine.status] ?? 0;
  const rankTheirs = UNIT_STATUS_RANK[theirs.status] ?? 0;
  const ahead = rankTheirs > rankMine ? theirs : mine;

  /* The accuracy window is a sequence, so it is taken whole from one side
   * rather than interleaved. Two devices produce two genuine histories, and
   * splicing them would invent a run of drills that never happened. The more
   * advanced side wins, and a longer window breaks a tie. */
  const mineRoll = Array.isArray(mine.rollingAccuracy) ? mine.rollingAccuracy : [];
  const theirsRoll = Array.isArray(theirs.rollingAccuracy) ? theirs.rollingAccuracy : [];
  let rolling;
  if (rankTheirs !== rankMine) {
    rolling = ahead === theirs ? theirsRoll : mineRoll;
  } else {
    rolling = theirsRoll.length > mineRoll.length ? theirsRoll : mineRoll;
  }

  return {
    ...mine,
    ...theirs,
    status: rankTheirs > rankMine ? theirs.status : mine.status,
    /* Done is one way, so the first time it happened is the true date. */
    doneAt: earlierOf(mine.doneAt, theirs.doneAt),
    imperialRevealsUsed: maxNumber(mine.imperialRevealsUsed, theirs.imperialRevealsUsed),
    rollingAccuracy: [...rolling],
  };
}

function mergeAnchor(mine, theirs) {
  if (!mine) return { ...theirs };
  if (!theirs) return { ...mine };

  /* Scheduling state travels together. Ease and interval are two halves of
   * one SM-2 position, and taking ease from one device and interval from the
   * other produces a schedule neither device ever computed. The side with
   * more repetitions has seen more of the learner and wins both. */
  const ahead = (theirs.reps ?? 0) > (mine.reps ?? 0) ? theirs : mine;

  return {
    ...mine,
    ...theirs,
    introducedAt: earlierOf(mine.introducedAt, theirs.introducedAt),
    ease: ahead.ease,
    intervalDays: ahead.intervalDays,
    dueAt: laterOf(mine.dueAt, theirs.dueAt),
    reps: maxNumber(mine.reps, theirs.reps),
    lapses: maxNumber(mine.lapses, theirs.lapses),
    /* Sticky. BUILD.md section 3, rule 2: at most once per anchor, ever. */
    imperialShown: Boolean(mine.imperialShown) || Boolean(theirs.imperialShown),
  };
}

function mergeStrategy(mine, theirs) {
  if (!mine) return { ...theirs };
  if (!theirs) return { ...mine };
  return {
    ...mine,
    ...theirs,
    taught: Boolean(mine.taught) || Boolean(theirs.taught),
    reps: maxNumber(mine.reps, theirs.reps),
  };
}

function mergeFieldTask(mine, theirs) {
  if (!mine) return { ...theirs };
  if (!theirs) return { ...mine };
  return {
    ...mine,
    ...theirs,
    completedAt: earlierOf(mine.completedAt, theirs.completedAt),
    note: theirs.note || mine.note || '',
  };
}

function mergeByKey(mine = {}, theirs = {}, merger) {
  const out = {};
  for (const key of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    out[key] = merger(mine[key], theirs[key]);
  }
  return out;
}

function mergeSessions(mine = [], theirs = []) {
  /* One row per date. A day practised on two devices is still one day, and
   * the fuller record of it is the one to keep. */
  const byDate = new Map();
  for (const row of [...mine, ...theirs]) {
    if (!row || typeof row.date !== 'string') continue;
    const existing = byDate.get(row.date);
    if (!existing || (row.drills ?? 0) > (existing.drills ?? 0)) byDate.set(row.date, { ...row });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Whether a state records the learner having done anything at all. */
function hasProgress(state) {
  return (
    Object.keys(state.units ?? {}).length > 0 ||
    Object.keys(state.anchors ?? {}).length > 0 ||
    (state.sessions ?? []).length > 0
  );
}

/**
 * Which side's settings to keep.
 * The obvious rule, whichever device was used more recently, gets the common
 * case wrong: importing onto a new phone means the empty state on that phone
 * is the more recent one, and the learner's daily target and reduced motion
 * choice would be thrown away at exactly the moment they were trying to carry
 * them across. So a state that records nothing having been done contributes no
 * settings, and only when both sides are real does recency decide.
 */
function settingsSource(mine, theirs) {
  const mineReal = hasProgress(mine);
  const theirsReal = hasProgress(theirs);
  if (mineReal !== theirsReal) return mineReal ? mine : theirs;
  return laterOf(mine.lastSeenAt, theirs.lastSeenAt) === theirs.lastSeenAt ? theirs : mine;
}

function mergeTiers(mine = {}, theirs = {}) {
  const out = { ...mine, ...theirs };
  for (const key of Object.keys(out)) {
    /* Unlocking is one way. If either device has the tier open, it is open. */
    if (mine[key] === 'active' || theirs[key] === 'active') out[key] = 'active';
  }
  return out;
}

/**
 * Merge an incoming state into the one already on this device.
 * `mine` is what is here now, `theirs` is what arrived. Neither is mutated.
 */
export function mergeStates(mine, theirs) {
  return {
    version: STATE_VERSION,
    createdAt: earlierOf(mine.createdAt, theirs.createdAt),
    lastSeenAt: laterOf(mine.lastSeenAt, theirs.lastSeenAt),
    /* Settings are preferences rather than progress, so there is no safe way
     * to combine them value by value. One side wins whole. */
    settings: { ...settingsSource(mine, theirs).settings },
    tiers: mergeTiers(mine.tiers, theirs.tiers),
    units: mergeByKey(mine.units, theirs.units, mergeUnit),
    anchors: mergeByKey(mine.anchors, theirs.anchors, mergeAnchor),
    strategies: mergeByKey(mine.strategies, theirs.strategies, mergeStrategy),
    sessions: mergeSessions(mine.sessions, theirs.sessions),
    fieldTasks: mergeByKey(mine.fieldTasks, theirs.fieldTasks, mergeFieldTask),
    lastExportedAt: laterOf(mine.lastExportedAt, theirs.lastExportedAt),
    exportPromptDismissedAt: laterOf(mine.exportPromptDismissedAt, theirs.exportPromptDismissedAt),
  };
}

/**
 * What an incoming state would change, described before it is applied.
 * The screen shows this next to the merge and replace buttons so the choice is
 * made against real numbers rather than against a guess.
 */
export function describeIncoming(mine, theirs) {
  const merged = normalise(mergeStates(mine, theirs)).state;
  return {
    mine: summarise(mine),
    theirs: summarise(theirs),
    merged: summarise(merged),
  };
}
