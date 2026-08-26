#!/usr/bin/env node
// Content validator for Gradation.
//
// The schema below is derived from docs/BUILD.md: section 6 (content model),
// section 7 (bracketing references), section 12 (per-unit minimums) and
// section 12c (the structural elements a serious course carries). Each rule
// cites the section it comes from so a later session can change the schema
// without reverse engineering the checks.
//
// Every failure is collected and reported. The run never stops at the first one.
//
// Usage:
//   node tools/validate-content.mjs            report unverified anchors as warnings
//   node tools/validate-content.mjs --strict   treat unverified anchors as failures
//
// Dev only. Never imported by the site.

import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTextFile } from './patterns.mjs';
// The renderer's own registry, so the list of drawings it can build has one
// home. js/visuals/registry.js holds data and touches no DOM, which is what
// makes it importable here. A kind added to the content without a line in that
// file fails this check rather than rendering nothing at all.
import { knownKinds } from '../js/visuals/registry.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

const SCHEMA = {
  // BUILD.md section 4. Content lives at the repository root, as data, not code.
  contentDir: 'content',
  manifestFile: 'manifest.json',

  // BUILD.md section 6. The aviation tier is exempt from the imperial rules
  // (section 3, rule 5); the linter reads the same list.
  tiers: ['core', 'aviation', 'extended'],
  imperialExemptTiers: ['aviation'],

  // BUILD.md section 6, "unit zero". Foundation units teach only. No drills,
  // no anchors, no scheduling.
  foundationTier: 'foundation',
  foundationAllowedLessons: ['explain', 'explore'],

  lessonTypes: ['explain', 'anchor', 'strategy', 'explore', 'drill', 'band', 'field', 'review'],

  // BUILD.md section 12c. Structural elements every unit carries.
  requiredUnitFields: ['id', 'tier', 'title', 'objectives', 'estimatedMinutes', 'summary', 'furtherReading', 'lessons'],

  objectivesMin: 2,
  objectivesMax: 4,

  // BUILD.md section 12 and CLAUDE.md rule 4.
  minExplainSegments: 2,
  minStrategyLessons: 1,
  minWorkedExampleSteps: 2,

  // BUILD.md section 6. Never more than five anchors in one anchor lesson.
  anchorsPerLessonMin: 3,
  anchorsPerLessonMax: 5,

  // BUILD.md section 6, "strategy" lesson type.
  strategyNames: ['chunking', 'subdivision', 'unit-iteration', 'personal-referent', 'bracketing'],

  // BUILD.md section 7. Exactly two references, one below and one above.
  referencesPerDrill: 2,

  // BUILD.md section 6. The marker for a figure that could not be sourced.
  unverifiedSource: 'UNVERIFIED',

  // BUILD.md section 6, "interactive explorations". The same five names the
  // registry in js/explore/index.js holds. An `explore` lesson names one of
  // these and carries the data that explorer draws from, so the content stays
  // hand editable and no copy lives in a module.
  explorerIds: [
    'scale-traveller',
    'temperature-scrubber',
    'prefix-ladder',
    'chunking-demonstrator',
    'sandbox',
  ],

  // What each explorer cannot be built without, and the least of it that is
  // worth putting on screen. The sandbox is absent on purpose: it draws its
  // questions from the unit's own drills and carries no data of its own.
  explorerData: {
    'scale-traveller': { field: 'objects', min: 6, needs: ['label', 'value', 'unit'] },
    'temperature-scrubber': { field: 'bands', min: 5, needs: ['label', 'from', 'to', 'feel', 'wear', 'where'] },
    'prefix-ladder': { field: 'examples', min: 5, needs: ['unit', 'text'] },
    'chunking-demonstrator': { field: 'targets', min: 2, needs: ['label', 'value', 'unit'] },
  },
};

// Metric-first comparison factors, used only to check that a bracketing pair
// actually straddles its answer. This is an internal numeric table inside a dev
// script, not a conversion table in the product (BUILD.md section 3, rule 1).
// It is never imported by anything that ships.
const DIMENSIONS = {
  length: { nm: 1e-9, um: 1e-6, µm: 1e-6, mm: 1e-3, cm: 1e-2, m: 1, km: 1e3, Mm: 1e6, ft: 0.3048, in: 0.0254, NM: 1852, AU: 1.495978707e11 },
  mass: { mg: 1e-6, g: 1e-3, kg: 1, t: 1e3, tonne: 1e3, tonnes: 1e3, lb: 0.45359237 },
  volume: { mL: 1e-3, ml: 1e-3, L: 1, l: 1, m3: 1e3, 'm³': 1e3 },
  area: { cm2: 1e-4, 'cm²': 1e-4, m2: 1, 'm²': 1, ha: 1e4, hectare: 1e4, km2: 1e6, 'km²': 1e6 },
  speed: { 'm/s': 1, 'km/h': 1 / 3.6, kt: 1852 / 3600, kts: 1852 / 3600, knot: 1852 / 3600, knots: 1852 / 3600 },
  pressure: { Pa: 1, hPa: 100, kPa: 1000, MPa: 1e6, mb: 100, bar: 1e5, inHg: 3386.389 },
  // The extended tier. Energy on the joule, power on the watt, force on the
  // newton. The calorie is the thermochemical one, 4.184 J exactly, and the
  // food Calorie is a kilocalorie, which that unit spends a lesson on.
  energy: { J: 1, kJ: 1e3, MJ: 1e6, GJ: 1e9, Wh: 3600, kWh: 3.6e6, cal: 4.184, kcal: 4184 },
  power: { W: 1, kW: 1e3, MW: 1e6, GW: 1e9, hp: 745.6999 },
  force: { N: 1, kN: 1e3, MN: 1e6 },
  // Mass per unit volume, on the base kg per cubic metre. Aviation fuel is
  // quoted in kg/L and materials in g/cm3, and both are the same dimension.
  density: { 'kg/m3': 1, 'kg/m³': 1, 'kg/L': 1000, 'g/cm3': 1000, 'g/cm³': 1000, 'g/mL': 1000 },
  temperature: { '°C': 1, C: 1 },
  time: { s: 1, min: 60, h: 3600 },
  angle: { '°': 1, deg: 1 },
};

// ---------------------------------------------------------------------------
// Reporting
// ---------------------------------------------------------------------------

const strict = process.argv.includes('--strict');
const failures = [];
const warnings = [];

function fail(file, unitId, message) {
  failures.push({ file, unitId, message });
}

function warn(file, unitId, message) {
  if (strict) fail(file, unitId, message);
  else warnings.push({ file, unitId, message });
}

function rel(path) {
  return relative(ROOT, path).split(sep).join(posix.sep);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/* The specification behind one teaching visual.
 *
 * BUILD.md section 6: every explain segment carries a visual, drawn from this
 * object by js/visuals/. The kind has to be one the renderer knows, the note
 * has to say what the drawing must convey, and there have to be enough
 * labelled elements for a drawing to be made of. Two is the floor: a diagram
 * of one thing is a caption.
 */
const VISUAL_KINDS = new Set(knownKinds());
const MIN_VISUAL_ELEMENTS = 2;

function checkVisualSpec(file, id, index, spec) {
  const where = `lessons[${index}] visualSpec`;

  if (spec === null || typeof spec !== 'object' || Array.isArray(spec)) {
    fail(file, id, `${where} is missing (the drawing is built from it, BUILD.md 6)`);
    return;
  }

  if (!isNonEmptyString(spec.kind)) {
    fail(file, id, `${where}.kind must be a non-empty string`);
  } else if (!VISUAL_KINDS.has(spec.kind)) {
    fail(file, id, `${where}.kind "${spec.kind}" has no drawing in js/visuals/registry.js, so it would render as nothing. Add it there against one of the nine families.`);
  }

  if (!isNonEmptyString(spec.note)) {
    fail(file, id, `${where}.note must say what the drawing has to convey`);
  }

  if (!Array.isArray(spec.elements) || spec.elements.length < MIN_VISUAL_ELEMENTS) {
    fail(file, id, `${where}.elements must be an array of at least ${MIN_VISUAL_ELEMENTS} entries`);
    return;
  }

  spec.elements.forEach((element, position) => {
    if (element === null || typeof element !== 'object' || Array.isArray(element)) {
      fail(file, id, `${where}.elements[${position}] must be an object`);
      return;
    }
    /* `quantity` is the naming field on the map from a measured quantity to
     * the unit it is said in, where "altitude and flight levels" is the name
     * and there is no separate label. Either one names the element. */
    if (!isNonEmptyString(element.label) && !isNonEmptyString(element.quantity)) {
      fail(file, id, `${where}.elements[${position}] has no label or quantity, and one of them is what the drawing sets on the page`);
    }
    if (element.detail !== undefined && !isNonEmptyString(element.detail)) {
      fail(file, id, `${where}.elements[${position}].detail must be a non-empty string when present`);
    }
    if (element.unit !== undefined && !isNonEmptyString(element.unit)) {
      fail(file, id, `${where}.elements[${position}].unit must be a non-empty string when present`);
    }
    if (element.value !== undefined) {
      const pair = Array.isArray(element.value);
      const ok = pair
        ? element.value.length === 2 && element.value.every(isFiniteNumber)
        : isFiniteNumber(element.value);
      if (!ok) {
        fail(file, id, `${where}.elements[${position}].value must be a number, or a pair of numbers for a band`);
      }
    }
  });

  if (spec.monospaceValues !== undefined) {
    if (!Array.isArray(spec.monospaceValues) || !spec.monospaceValues.every(isNonEmptyString)) {
      fail(file, id, `${where}.monospaceValues must be an array of non-empty strings`);
    }
  }
}

function dimensionOf(unit) {
  for (const [name, table] of Object.entries(DIMENSIONS)) {
    if (Object.prototype.hasOwnProperty.call(table, unit)) return name;
  }
  return null;
}

/** Convert a {value, unit} pair to its dimension's base unit. Null if unknown. */
function toBase(value, unit) {
  const dimension = dimensionOf(unit);
  if (!dimension) return null;
  return { dimension, base: value * DIMENSIONS[dimension][unit] };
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

const contentDir = join(ROOT, SCHEMA.contentDir);

if (!existsSync(contentDir)) {
  console.log(`content: no content found (${SCHEMA.contentDir}/ does not exist yet)`);
  process.exit(0);
}

const manifestPath = join(contentDir, SCHEMA.manifestFile);
const unitFiles = listJsonFiles(contentDir).filter((f) => f !== manifestPath);

if (unitFiles.length === 0 && !existsSync(manifestPath)) {
  console.log(`content: no content found (${SCHEMA.contentDir}/ holds no unit files yet)`);
  process.exit(0);
}

function loadJson(path) {
  try {
    return { ok: true, data: JSON.parse(readTextFile(path)) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

let manifest = null;
if (!existsSync(manifestPath)) {
  fail(rel(manifestPath), '-', 'manifest is missing but unit files exist');
} else {
  const loaded = loadJson(manifestPath);
  if (!loaded.ok) fail(rel(manifestPath), '-', `not valid JSON: ${loaded.error}`);
  else manifest = loaded.data;
}

const units = [];
for (const path of unitFiles) {
  const loaded = loadJson(path);
  if (!loaded.ok) {
    fail(rel(path), '-', `not valid JSON: ${loaded.error}`);
    continue;
  }
  units.push({ path, file: rel(path), unit: loaded.data });
}

// ---------------------------------------------------------------------------
// Per-unit checks
// ---------------------------------------------------------------------------

const anchorIndex = new Map(); // fully qualified anchor id -> {value, unit, file}
const seenIds = new Map(); // unit id -> first file that used it
const claimedExplorers = new Set(); // explorer ids some unit puts on its page
const chunkingAnchors = []; // anchors a chunking demonstrator names, checked below

for (const { file, unit } of units) {
  const id = isNonEmptyString(unit?.id) ? unit.id : '-';

  if (unit === null || typeof unit !== 'object' || Array.isArray(unit)) {
    fail(file, id, 'unit file must contain a JSON object');
    continue;
  }

  for (const field of SCHEMA.requiredUnitFields) {
    if (!(field in unit)) fail(file, id, `missing required field "${field}"`);
  }

  if (!isNonEmptyString(unit.id)) fail(file, id, 'id must be a non-empty string');
  else if (seenIds.has(unit.id)) fail(file, id, `duplicate unit id, already used by ${seenIds.get(unit.id)}`);
  else seenIds.set(unit.id, file);

  const tier = unit.tier;
  const knownTiers = [...SCHEMA.tiers, SCHEMA.foundationTier];
  if (!knownTiers.includes(tier)) {
    fail(file, id, `tier must be one of ${knownTiers.join(', ')}, found ${JSON.stringify(tier)}`);
  }

  if (!isNonEmptyString(unit.title)) fail(file, id, 'title must be a non-empty string');
  if (!isNonEmptyString(unit.summary)) fail(file, id, 'summary must be a non-empty string (BUILD.md 12c, closing summary)');
  if (!isFiniteNumber(unit.estimatedMinutes) || unit.estimatedMinutes <= 0) {
    fail(file, id, 'estimatedMinutes must be a positive number (BUILD.md 12c, honest time estimate)');
  }

  const objectives = unit.objectives;
  if (!Array.isArray(objectives) || !objectives.every(isNonEmptyString)) {
    fail(file, id, 'objectives must be an array of non-empty strings');
  } else if (objectives.length < SCHEMA.objectivesMin || objectives.length > SCHEMA.objectivesMax) {
    fail(file, id, `objectives must number ${SCHEMA.objectivesMin} to ${SCHEMA.objectivesMax}, found ${objectives.length} (BUILD.md 12c)`);
  }

  const reading = unit.furtherReading;
  if (!Array.isArray(reading) || reading.length === 0) {
    fail(file, id, 'furtherReading must be a non-empty array (BUILD.md 12c, real sources, named and specific)');
  }

  const lessons = Array.isArray(unit.lessons) ? unit.lessons : [];
  if (!Array.isArray(unit.lessons)) fail(file, id, 'lessons must be an array');

  const byType = Object.fromEntries(SCHEMA.lessonTypes.map((t) => [t, []]));
  lessons.forEach((lesson, index) => {
    const where = `lessons[${index}]`;
    if (lesson === null || typeof lesson !== 'object') {
      fail(file, id, `${where} must be an object`);
      return;
    }
    if (!SCHEMA.lessonTypes.includes(lesson.type)) {
      fail(file, id, `${where} has unknown type ${JSON.stringify(lesson.type)}`);
      return;
    }
    byType[lesson.type].push({ lesson, index });
  });

  const isFoundation = tier === SCHEMA.foundationTier;

  if (isFoundation) {
    for (const [type, entries] of Object.entries(byType)) {
      if (entries.length > 0 && !SCHEMA.foundationAllowedLessons.includes(type)) {
        fail(file, id, `foundation units carry ${SCHEMA.foundationAllowedLessons.join(' and ')} lessons only, found "${type}" (BUILD.md 6, unit zero)`);
      }
    }
  }

  // BUILD.md section 12, CLAUDE.md rule 4. Two explain segments, each with a visual.
  if (byType.explain.length < SCHEMA.minExplainSegments) {
    fail(file, id, `needs at least ${SCHEMA.minExplainSegments} explain segments, found ${byType.explain.length} (CLAUDE.md rule 4)`);
  }
  for (const { lesson, index } of byType.explain) {
    if (!isNonEmptyString(lesson.prose)) fail(file, id, `lessons[${index}] explain segment has no prose`);
    if (!isNonEmptyString(lesson.visual)) fail(file, id, `lessons[${index}] explain segment has no visual (every explain segment carries an inline SVG)`);
    checkVisualSpec(file, id, index, lesson.visualSpec);
  }

  // BUILD.md section 6. A strategy lesson shows the mental steps.
  if (!isFoundation && byType.strategy.length < SCHEMA.minStrategyLessons) {
    fail(file, id, `needs at least ${SCHEMA.minStrategyLessons} strategy lesson with a worked example, found ${byType.strategy.length} (BUILD.md 12)`);
  }
  for (const { lesson, index } of byType.strategy) {
    if (!SCHEMA.strategyNames.includes(lesson.strategy)) {
      fail(file, id, `lessons[${index}] strategy must name one of ${SCHEMA.strategyNames.join(', ')}, found ${JSON.stringify(lesson.strategy)}`);
    }
    const example = lesson.workedExample;
    if (example === null || typeof example !== 'object') {
      fail(file, id, `lessons[${index}] strategy lesson has no workedExample (BUILD.md 6: a worked example, not a description)`);
      continue;
    }
    if (!Array.isArray(example.steps) || example.steps.filter(isNonEmptyString).length < SCHEMA.minWorkedExampleSteps) {
      fail(file, id, `lessons[${index}] workedExample needs at least ${SCHEMA.minWorkedExampleSteps} steps showing the mental operation`);
    }
    if (!isNonEmptyString(example.result)) {
      fail(file, id, `lessons[${index}] workedExample has no result`);
    }
  }

  // BUILD.md section 6. Anchors: numeric value, unit, and a source.
  for (const { lesson, index } of byType.anchor) {
    const anchors = Array.isArray(lesson.anchors) ? lesson.anchors : null;
    if (!anchors) {
      fail(file, id, `lessons[${index}] anchor lesson has no anchors array`);
      continue;
    }
    if (anchors.length < SCHEMA.anchorsPerLessonMin || anchors.length > SCHEMA.anchorsPerLessonMax) {
      fail(file, id, `lessons[${index}] carries ${anchors.length} anchors, the range is ${SCHEMA.anchorsPerLessonMin} to ${SCHEMA.anchorsPerLessonMax} (BUILD.md 6)`);
    }
    anchors.forEach((anchor, anchorIdx) => {
      const where = `lessons[${index}].anchors[${anchorIdx}]`;
      if (anchor === null || typeof anchor !== 'object') {
        fail(file, id, `${where} must be an object`);
        return;
      }
      const anchorId = isNonEmptyString(anchor.id) ? anchor.id : null;
      const label = anchorId ?? `${where}`;
      if (!anchorId) fail(file, id, `${where} has no id`);
      if (!isFiniteNumber(anchor.value)) fail(file, id, `anchor "${label}" value must be a finite number`);
      if (!isNonEmptyString(anchor.unit)) fail(file, id, `anchor "${label}" has no unit`);
      else if (!dimensionOf(anchor.unit)) fail(file, id, `anchor "${label}" uses unknown unit ${JSON.stringify(anchor.unit)}`);
      if (!isNonEmptyString(anchor.source)) {
        fail(file, id, `anchor "${label}" has no source field (BUILD.md 6: every anchor carries a source)`);
      } else if (anchor.source.trim() === SCHEMA.unverifiedSource) {
        warn(file, id, `anchor "${label}" is marked ${SCHEMA.unverifiedSource} and cannot ship`);
      }
      if (anchorId) {
        const qualified = anchorId.includes('.') ? anchorId : `${unit.id}.${anchorId}`;
        if (anchorIndex.has(qualified)) {
          fail(file, id, `duplicate anchor id "${qualified}", already defined in ${anchorIndex.get(qualified).file}`);
        } else {
          anchorIndex.set(qualified, { value: anchor.value, unit: anchor.unit, file });
        }
      }
    });
  }

  // BUILD.md section 6. An exploration names one of the five and carries what
  // that one needs to draw. The name is checked against the registry rather
  // than against a shape, because a lesson naming an explorer that does not
  // exist renders as an apology on the unit page and is invisible until
  // somebody opens it.
  for (const { lesson, index } of byType.explore) {
    const where = `lessons[${index}]`;
    if (!isNonEmptyString(lesson.id)) fail(file, id, `${where} explore lesson has no id`);
    if (!isNonEmptyString(lesson.title)) fail(file, id, `${where} explore lesson has no title`);
    if (!isNonEmptyString(lesson.intro)) {
      fail(file, id, `${where} explore lesson has no intro saying what it is for`);
    }
    if (!SCHEMA.explorerIds.includes(lesson.explorer)) {
      fail(file, id, `${where} names the exploration ${JSON.stringify(lesson.explorer)}, which is not one of ${SCHEMA.explorerIds.join(', ')} (BUILD.md 6)`);
      continue;
    }
    claimedExplorers.add(lesson.explorer);

    const shape = SCHEMA.explorerData[lesson.explorer];
    if (!shape) continue;
    const rows = lesson[shape.field];
    if (!Array.isArray(rows) || rows.length < shape.min) {
      fail(file, id, `${where} "${lesson.explorer}" needs at least ${shape.min} entries in "${shape.field}", found ${Array.isArray(rows) ? rows.length : 'none'}`);
      continue;
    }
    rows.forEach((row, rowIdx) => {
      for (const key of shape.needs) {
        const value = row?.[key];
        const ok = typeof value === 'number' ? isFiniteNumber(value) : isNonEmptyString(value);
        if (!ok) fail(file, id, `${where}.${shape.field}[${rowIdx}] has no usable "${key}"`);
      }
      if (isNonEmptyString(row?.unit) && shape.needs.includes('value') && !dimensionOf(row.unit)) {
        fail(file, id, `${where}.${shape.field}[${rowIdx}] uses unknown unit ${JSON.stringify(row.unit)}`);
      }
    });

    // The chunking demonstrator lays an anchor along its target, so the
    // anchors it names have to exist. They are resolved after every unit has
    // been read, below, because a unit may borrow one from another.
    if (lesson.explorer === 'chunking-demonstrator') {
      const named = Array.isArray(lesson.anchors) ? lesson.anchors : [];
      if (named.length === 0) fail(file, id, `${where} chunking demonstrator names no anchors to lay`);
      for (const anchorId of named) {
        chunkingAnchors.push({ file, id, where, anchorId: String(anchorId).includes('.') ? String(anchorId) : `${unit.id}.${anchorId}` });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Cross-unit checks
// ---------------------------------------------------------------------------

for (const { file, unit } of units) {
  const id = isNonEmptyString(unit?.id) ? unit.id : '-';
  const prerequisites = unit?.prerequisites;
  if (prerequisites === undefined) continue;
  if (!Array.isArray(prerequisites)) {
    fail(file, id, 'prerequisites must be an array of unit ids');
    continue;
  }
  for (const prerequisite of prerequisites) {
    if (!isNonEmptyString(prerequisite)) fail(file, id, 'prerequisite entries must be non-empty strings');
    else if (!seenIds.has(prerequisite)) fail(file, id, `prerequisite "${prerequisite}" does not name any unit`);
    else if (prerequisite === unit.id) fail(file, id, 'unit lists itself as a prerequisite');
  }
}

// BUILD.md section 6 and section 14. Every one of the five explorations has to
// be reachable from a unit page, which means some unit has to claim it. This
// turns that acceptance criterion into something the check decides rather than
// something a later session has to remember to look at.
if (units.length > 0) {
  for (const explorer of SCHEMA.explorerIds) {
    if (claimedExplorers.has(explorer)) continue;
    fail(rel(contentDir), '-', `no unit carries the "${explorer}" exploration, so it is built but unreachable (BUILD.md 14)`);
  }
}

for (const { file, id, where, anchorId } of chunkingAnchors) {
  if (!anchorIndex.has(anchorId)) {
    fail(file, id, `${where} chunking demonstrator names anchor "${anchorId}", which is not defined anywhere`);
  }
}

// BUILD.md section 7. Exactly two references, and they must straddle the answer.
for (const { file, unit } of units) {
  const id = isNonEmptyString(unit?.id) ? unit.id : '-';
  const lessons = Array.isArray(unit?.lessons) ? unit.lessons : [];

  lessons.forEach((lesson, index) => {
    if (lesson?.type !== 'drill') return;
    const where = `lessons[${index}]`;

    const answer = lesson.answer;
    if (answer === null || typeof answer !== 'object' || !isFiniteNumber(answer.value) || !isNonEmptyString(answer.unit)) {
      fail(file, id, `${where} drill needs an answer object with a numeric value and a unit`);
      return;
    }

    const references = lesson.references;
    if (!Array.isArray(references)) {
      fail(file, id, `${where} drill has no references array (BUILD.md 7: exactly two bracketing references)`);
      return;
    }
    if (references.length !== SCHEMA.referencesPerDrill) {
      fail(file, id, `${where} shows ${references.length} references, it must show exactly ${SCHEMA.referencesPerDrill} (BUILD.md 7: never a scannable list)`);
      return;
    }

    const resolved = references.map((reference, refIdx) => {
      if (isNonEmptyString(reference) || isNonEmptyString(reference?.anchor)) {
        const raw = isNonEmptyString(reference) ? reference : reference.anchor;
        const qualified = raw.includes('.') ? raw : `${unit.id}.${raw}`;
        const found = anchorIndex.get(qualified);
        if (!found) {
          fail(file, id, `${where} reference[${refIdx}] names anchor "${qualified}", which is not defined anywhere`);
          return null;
        }
        return { label: qualified, value: found.value, unit: found.unit };
      }
      if (isFiniteNumber(reference?.value) && isNonEmptyString(reference?.unit)) {
        return { label: reference.label ?? `reference[${refIdx}]`, value: reference.value, unit: reference.unit };
      }
      fail(file, id, `${where} reference[${refIdx}] must be an anchor id or an object with a value and a unit`);
      return null;
    });

    if (resolved.some((r) => r === null)) return;

    const answerBase = toBase(answer.value, answer.unit);
    if (!answerBase) {
      fail(file, id, `${where} answer uses unknown unit ${JSON.stringify(answer.unit)}`);
      return;
    }

    const bases = [];
    for (const reference of resolved) {
      const base = toBase(reference.value, reference.unit);
      if (!base) {
        fail(file, id, `${where} reference "${reference.label}" uses unknown unit ${JSON.stringify(reference.unit)}`);
        return;
      }
      if (base.dimension !== answerBase.dimension) {
        fail(file, id, `${where} reference "${reference.label}" measures ${base.dimension}, the answer measures ${answerBase.dimension}`);
        return;
      }
      bases.push({ ...reference, base: base.base });
    }

    const [first, second] = bases;
    const lower = first.base <= second.base ? first : second;
    const upper = first.base <= second.base ? second : first;

    if (!(lower.base < answerBase.base && answerBase.base < upper.base)) {
      fail(
        file,
        id,
        `${where} references do not straddle the answer: `
        + `${lower.label} ${lower.value} ${lower.unit} and ${upper.label} ${upper.value} ${upper.unit} `
        + `against an answer of ${answer.value} ${answer.unit} (BUILD.md 7, .claude/rules/content.md)`,
      );
    } else if (lower.base === upper.base) {
      fail(file, id, `${where} shows the same value twice as both references`);
    }
  });
}

// ---------------------------------------------------------------------------
// Manifest checks
// ---------------------------------------------------------------------------

if (manifest) {
  const listed = new Set();
  const tiers = manifest.tiers;
  if (tiers === null || typeof tiers !== 'object') {
    fail(rel(manifestPath), '-', 'manifest needs a tiers object');
  } else {
    for (const [tierName, tier] of Object.entries(tiers)) {
      if (!SCHEMA.tiers.includes(tierName)) {
        fail(rel(manifestPath), '-', `manifest lists unknown tier "${tierName}"`);
      }
      const tierUnits = Array.isArray(tier) ? tier : tier?.units;
      if (!Array.isArray(tierUnits)) {
        fail(rel(manifestPath), '-', `manifest tier "${tierName}" needs a units array`);
        continue;
      }
      for (const unitId of tierUnits) listed.add(unitId);
    }
  }
  if (Array.isArray(manifest.foundation)) {
    for (const unitId of manifest.foundation) listed.add(unitId);
  }

  for (const unitId of listed) {
    if (!seenIds.has(unitId)) fail(rel(manifestPath), unitId, 'manifest lists a unit with no content file');
  }
  for (const [unitId, file] of seenIds) {
    if (!listed.has(unitId)) fail(file, unitId, 'unit is not listed in the manifest');
  }
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

function report(entries, heading) {
  console.log(`\n${heading}`);
  const byFile = new Map();
  for (const entry of entries) {
    if (!byFile.has(entry.file)) byFile.set(entry.file, []);
    byFile.get(entry.file).push(entry);
  }
  for (const [file, list] of byFile) {
    console.log(`\n  ${file}`);
    for (const entry of list) console.log(`    [${entry.unitId}] ${entry.message}`);
  }
}

const unitCount = units.length;
console.log(`content: checked ${unitCount} unit${unitCount === 1 ? '' : 's'}, ${anchorIndex.size} anchors`);

if (warnings.length > 0) {
  report(warnings, `${warnings.length} warning${warnings.length === 1 ? '' : 's'} (pass --strict to fail on these):`);
}

if (failures.length > 0) {
  report(failures, `${failures.length} failure${failures.length === 1 ? '' : 's'}:`);
  console.log('');
  process.exit(1);
}

console.log('content: ok');
