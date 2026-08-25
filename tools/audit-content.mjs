#!/usr/bin/env node
// Content audit for Gradation.
//
// BUILD.md section 14 carries acceptance criteria that no per-file schema check
// can decide, because they are properties of the course rather than of a unit:
// the balance between teaching and practice, the number of lessons a tier
// carries, and whether all twenty units exist. This script decides those.
//
// It is deliberately separate from tools/validate-content.mjs. That script
// answers "is this file well formed"; this one answers "is the course
// finished". A unit file can be perfectly valid and the course still be half
// drills.
//
// Usage:
//   node tools/audit-content.mjs             report and fail on a broken rule
//   node tools/audit-content.mjs --report    print the tables, never fail
//
// Dev only. Never imported by the site.

import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTextFile } from './patterns.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// ===========================================================================
// Configuration
// ===========================================================================

const CONTENT_DIR = 'content';
const MANIFEST_FILE = 'manifest.json';

// BUILD.md section 12. What counts as teaching and what counts as practice when
// the two are weighed against each other:
//
//   "Count the explain, strategy and explore content against the drill and
//    review content before declaring the tier complete."
//
// `anchor`, `band` and `field` are named in neither list. They are reported
// below but excluded from the ratio, because inventing a side for them would be
// this script deciding something the specification deliberately did not.
const TEACHING_TYPES = ['explain', 'strategy', 'explore'];
const PRACTICE_TYPES = ['drill', 'review'];
const OTHER_TYPES = ['anchor', 'band', 'field'];
const ALL_TYPES = [...TEACHING_TYPES, ...PRACTICE_TYPES, ...OTHER_TYPES];

// BUILD.md section 12, "across the course". Twenty units in total, not ten.
const TIER_TARGETS = {
  core: { units: 7, lessons: 45 },
  aviation: { units: 7, lessons: 30 },
  extended: { units: 6, lessons: 20 },
};

// BUILD.md section 6, "unit zero". The foundation sequence is not a tier and
// carries no drills, so it is held to a count rather than to a ratio.
const FOUNDATION_MIN_UNITS = 1;

// BUILD.md section 6, "interactive explorations". The same five ids the
// registry in js/explore/index.js holds and tools/validate-content.mjs checks.
// Repeated here so the report can print who claims what; the failure for an
// unclaimed one belongs to the validator and is not duplicated.
const EXPLORER_IDS = [
  'scale-traveller',
  'temperature-scrubber',
  'prefix-ladder',
  'chunking-demonstrator',
  'sandbox',
];

// ===========================================================================

const reportOnly = process.argv.includes('--report');
const failures = [];

function fail(scope, message) {
  failures.push({ scope, message });
}

function rel(path) {
  return relative(ROOT, path).split(sep).join(posix.sep);
}

function listJsonFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...listJsonFiles(full));
    else if (entry.toLowerCase().endsWith('.json')) out.push(full);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Load
// ---------------------------------------------------------------------------

const contentDir = join(ROOT, CONTENT_DIR);

if (!existsSync(contentDir)) {
  console.log(`audit: no content found (${CONTENT_DIR}/ does not exist yet)`);
  process.exit(0);
}

const manifestPath = join(contentDir, MANIFEST_FILE);
const unitFiles = listJsonFiles(contentDir).filter((f) => f !== manifestPath);

if (unitFiles.length === 0) {
  console.log(`audit: no content found (${CONTENT_DIR}/ holds no unit files yet)`);
  process.exit(0);
}

function loadJson(path) {
  try {
    return JSON.parse(readTextFile(path));
  } catch {
    // A malformed file is tools/validate-content.mjs's failure to report, with
    // the parser message. Skipping it here keeps one broken file from producing
    // the same error twice in one run of npm run check.
    return null;
  }
}

const units = [];
for (const path of unitFiles) {
  const unit = loadJson(path);
  if (unit === null || typeof unit !== 'object' || Array.isArray(unit)) continue;
  units.push({ file: rel(path), unit });
}

const manifest = existsSync(manifestPath) ? loadJson(manifestPath) : null;

// ---------------------------------------------------------------------------
// Count
// ---------------------------------------------------------------------------

/** Words in every string a lesson carries, however deeply nested. */
function wordsIn(value) {
  if (typeof value === 'string') return value.trim().split(/\s+/).filter(Boolean).length;
  if (Array.isArray(value)) return value.reduce((sum, item) => sum + wordsIn(item), 0);
  if (value !== null && typeof value === 'object') {
    return Object.values(value).reduce((sum, item) => sum + wordsIn(item), 0);
  }
  return 0;
}

function emptyCounts() {
  return Object.fromEntries(ALL_TYPES.map((type) => [type, 0]));
}

function tally(lessons) {
  const counts = emptyCounts();
  let teachingWords = 0;
  let practiceWords = 0;
  for (const lesson of lessons) {
    const type = lesson?.type;
    if (!ALL_TYPES.includes(type)) continue;
    counts[type] += 1;
    if (TEACHING_TYPES.includes(type)) teachingWords += wordsIn(lesson);
    if (PRACTICE_TYPES.includes(type)) practiceWords += wordsIn(lesson);
  }
  const teaching = TEACHING_TYPES.reduce((sum, type) => sum + counts[type], 0);
  const practice = PRACTICE_TYPES.reduce((sum, type) => sum + counts[type], 0);
  const other = OTHER_TYPES.reduce((sum, type) => sum + counts[type], 0);
  return {
    counts,
    teaching,
    practice,
    other,
    total: teaching + practice + other,
    teachingWords,
    practiceWords,
  };
}

const perUnit = units.map(({ file, unit }) => ({
  file,
  id: typeof unit.id === 'string' ? unit.id : file,
  tier: unit.tier,
  ...tally(Array.isArray(unit.lessons) ? unit.lessons : []),
}));

const byTier = new Map();
for (const row of perUnit) {
  if (!byTier.has(row.tier)) byTier.set(row.tier, []);
  byTier.get(row.tier).push(row);
}

function sumRows(rows) {
  const counts = emptyCounts();
  let teaching = 0;
  let practice = 0;
  let other = 0;
  let teachingWords = 0;
  let practiceWords = 0;
  for (const row of rows) {
    for (const type of ALL_TYPES) counts[type] += row.counts[type];
    teaching += row.teaching;
    practice += row.practice;
    other += row.other;
    teachingWords += row.teachingWords;
    practiceWords += row.practiceWords;
  }
  return {
    counts,
    teaching,
    practice,
    other,
    total: teaching + practice + other,
    teachingWords,
    practiceWords,
  };
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

// BUILD.md section 14: "Teaching content is at least half the total, counted
// against drill content." Held course wide and per tier rather than per unit.
// A single unit is allowed to run drill heavy: content/core/length.json carries
// six teaching lessons against eight drills and is right as written, because a
// unit whose references are taught in two anchor lessons should then drill
// them. The balance is a property of a tier, and that is where it is enforced.
function checkRatio(scope, totals) {
  if (totals.teaching + totals.practice === 0) return;
  if (totals.teaching < totals.practice) {
    fail(
      scope,
      `teaching content is below half: ${totals.teaching} teaching lessons `
      + `(${TEACHING_TYPES.join(', ')}) against ${totals.practice} practice lessons `
      + `(${PRACTICE_TYPES.join(', ')}). BUILD.md 12 and 14`,
    );
  }
}

const tierNames = Object.keys(TIER_TARGETS);
const courseRows = perUnit.filter((row) => tierNames.includes(row.tier));
const courseTotals = sumRows(courseRows);

checkRatio('course', courseTotals);

for (const [tierName, target] of Object.entries(TIER_TARGETS)) {
  const rows = byTier.get(tierName) ?? [];
  const totals = sumRows(rows);

  checkRatio(tierName, totals);

  if (rows.length !== target.units) {
    fail(tierName, `carries ${rows.length} units, BUILD.md 6 and 12 specify ${target.units}`);
  }
  if (totals.total < target.lessons) {
    fail(tierName, `carries ${totals.total} lessons, BUILD.md 12 sets a minimum of ${target.lessons}`);
  }
}

// BUILD.md section 6, unit zero. The foundation sequence exists and is listed
// in the manifest as a sibling of the tiers rather than as one of them.
const foundationRows = byTier.get('foundation') ?? [];
if (foundationRows.length < FOUNDATION_MIN_UNITS) {
  fail('foundation', `the foundation sequence has ${foundationRows.length} units, BUILD.md 6 requires it to exist`);
}
if (manifest && !Array.isArray(manifest.foundation)) {
  fail('foundation', `${rel(manifestPath)} has no foundation array listing the sequence`);
} else if (manifest && manifest.foundation.length !== foundationRows.length) {
  fail(
    'foundation',
    `the manifest lists ${manifest.foundation.length} foundation units and `
    + `${foundationRows.length} files carry tier "foundation"`,
  );
}

// BUILD.md section 14: the course map renders all twenty units, not a subset.
const expectedUnits = Object.values(TIER_TARGETS).reduce((sum, target) => sum + target.units, 0);
if (courseRows.length !== expectedUnits) {
  fail('course', `the three tiers carry ${courseRows.length} units, BUILD.md 12 specifies ${expectedUnits}`);
}

// Who claims which exploration. The failure for an unclaimed one lives in
// tools/validate-content.mjs; this is the report line.
const claims = new Map(EXPLORER_IDS.map((id) => [id, []]));
for (const { unit } of units) {
  for (const lesson of Array.isArray(unit.lessons) ? unit.lessons : []) {
    if (lesson?.type !== 'explore') continue;
    if (claims.has(lesson.explorer)) claims.get(lesson.explorer).push(unit.id);
  }
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

function pad(value, width) {
  return String(value).padEnd(width);
}

function padStart(value, width) {
  return String(value).padStart(width);
}

function ratioWord(totals) {
  if (totals.teaching + totals.practice === 0) return 'n/a';
  const share = totals.teaching / (totals.teaching + totals.practice);
  return `${Math.round(share * 100)}%`;
}

function tierTable(name, rows) {
  const totals = sumRows(rows);
  console.log(`\n  ${name}  (${rows.length} unit${rows.length === 1 ? '' : 's'}, ${totals.total} lessons)`);
  console.log(
    `    ${pad('unit', 18)}`
    + ALL_TYPES.map((type) => padStart(type.slice(0, 6), 8)).join('')
    + padStart('teach', 8)
    + padStart('drill', 8),
  );
  for (const row of [...rows].sort((a, b) => a.id.localeCompare(b.id))) {
    console.log(
      `    ${pad(row.id, 18)}`
      + ALL_TYPES.map((type) => padStart(row.counts[type], 8)).join('')
      + padStart(row.teaching, 8)
      + padStart(row.practice, 8),
    );
  }
  console.log(
    `    ${pad('', 18)}`
    + ALL_TYPES.map((type) => padStart(totals.counts[type], 8)).join('')
    + padStart(totals.teaching, 8)
    + padStart(totals.practice, 8),
  );
  console.log(
    `    teaching share ${ratioWord(totals)} by lesson, `
    + `${totals.teachingWords} teaching words against ${totals.practiceWords} practice words`,
  );
}

console.log(`audit: ${units.length} unit files, ${courseRows.length} of ${expectedUnits} course units`);

for (const tierName of [...tierNames, 'foundation']) {
  const rows = byTier.get(tierName) ?? [];
  if (rows.length === 0) {
    console.log(`\n  ${tierName}  (no units yet)`);
    continue;
  }
  tierTable(tierName, rows);
}

console.log(`\n  course total  ${courseTotals.total} lessons, teaching share ${ratioWord(courseTotals)}`);
console.log(`    ${courseTotals.teaching} teaching (${TEACHING_TYPES.join(', ')})`);
console.log(`    ${courseTotals.practice} practice (${PRACTICE_TYPES.join(', ')})`);
console.log(`    ${courseTotals.other} supporting (${OTHER_TYPES.join(', ')})`);

console.log('\n  explorations');
for (const [explorer, owners] of claims) {
  console.log(`    ${pad(explorer, 24)}${owners.length === 0 ? 'claimed by nothing' : owners.join(', ')}`);
}

if (failures.length > 0) {
  console.log(`\n${failures.length} audit failure${failures.length === 1 ? '' : 's'}:`);
  for (const entry of failures) console.log(`  [${entry.scope}] ${entry.message}`);
  if (!reportOnly) {
    console.log('');
    process.exit(1);
  }
  console.log('\naudit: --report given, not failing\n');
  process.exit(0);
}

console.log('\naudit: ok\n');
