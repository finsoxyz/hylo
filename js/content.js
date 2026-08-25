/* The content loader.
 *
 * BUILD.md section 4: content is data, not code, and a lesson must be editable
 * by hand in JSON without touching a JS file. This module reads the manifest,
 * reads every unit it names, and hands back an index the session flow can walk.
 * It validates what it depends on and fails loudly in the console with the
 * offending file and key, as that section asks.
 *
 * It does not duplicate `tools/validate-content.mjs`. That script is the full
 * schema check and runs in `npm run check`; this one checks only what the
 * running site would otherwise crash on, so a hand edit made at midnight names
 * itself rather than throwing somewhere three modules away.
 *
 * Every path is relative. A leading slash breaks the Pages subpath deploy.
 */

import { parseUnit, rangesFor, toBaseUnit } from './ranges.js';

const CONTENT_BASE = './content/';
const MANIFEST = 'manifest.json';

/* Lesson types the session flow can put on screen. `review` is scheduler
 * driven and arrives with the review screen; `explore` is one of the five
 * interactive explorations and is reachable from the unit page rather than
 * from inside a session. */
const TEACHING_TYPES = ['explain', 'anchor', 'strategy', 'band'];

class ContentError extends Error {
  constructor(file, key, message) {
    super(`${file}: ${key}: ${message}`);
    this.name = 'ContentError';
    this.file = file;
    this.key = key;
  }
}

async function readJson(path) {
  let response;
  try {
    response = await fetch(path);
  } catch (error) {
    throw new ContentError(path, '-', `could not be read. ${error.message}`);
  }
  if (!response.ok) throw new ContentError(path, '-', `could not be read. The server answered ${response.status}.`);
  try {
    return await response.json();
  } catch (error) {
    throw new ContentError(path, '-', `is not valid JSON. ${error.message}`);
  }
}

function qualify(unitId, id) {
  return String(id).includes('.') ? String(id) : `${unitId}.${id}`;
}

function isRealNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/* ------------------------------------------------------------------------ */
/* One unit                                                                  */
/* ------------------------------------------------------------------------ */

function indexAnchors(unit, file, into) {
  for (const lesson of unit.lessons) {
    if (lesson.type !== 'anchor') continue;
    for (const anchor of lesson.anchors ?? []) {
      const id = qualify(unit.id, anchor.id);
      if (!isRealNumber(anchor.value)) throw new ContentError(file, id, 'anchor value is not a number');
      into.set(id, {
        id,
        unitId: unit.id,
        label: anchor.label ?? id,
        value: anchor.value,
        unit: anchor.unit,
        note: anchor.note ?? '',
      });
    }
  }
}

function resolveReference(reference, unit, file, where, anchors) {
  if (typeof reference === 'string' || typeof reference?.anchor === 'string') {
    const id = qualify(unit.id, typeof reference === 'string' ? reference : reference.anchor);
    const anchor = anchors.get(id);
    if (!anchor) throw new ContentError(file, where, `names anchor "${id}", which is not defined anywhere`);
    return { anchorId: id, label: anchor.label, value: anchor.value, unit: anchor.unit };
  }
  if (isRealNumber(reference?.value) && typeof reference?.unit === 'string') {
    return { anchorId: null, label: reference.label ?? '', value: reference.value, unit: reference.unit };
  }
  throw new ContentError(file, where, 'reference must be an anchor id or an object with a value and a unit');
}

function buildDrill(lesson, index, unit, file, anchors) {
  const where = `lessons[${index}]`;
  const answer = lesson.answer;
  if (!isRealNumber(answer?.value) || typeof answer?.unit !== 'string') {
    throw new ContentError(file, where, 'drill needs an answer with a numeric value and a unit');
  }
  if (!Array.isArray(lesson.references) || lesson.references.length !== 2) {
    throw new ContentError(file, where, 'drill needs exactly two bracketing references');
  }

  const answerScale = parseUnit(answer.unit);
  const references = lesson.references
    .map((reference, position) => resolveReference(reference, unit, file, `${where}.references[${position}]`, anchors))
    .map((reference) => {
      const base = toBaseUnit(reference.value, reference.unit);
      return { ...reference, base, inAnswerUnit: base / answerScale.factor };
    })
    .sort((a, b) => a.base - b.base);

  const [smaller, larger] = references;

  return {
    id: qualify(unit.id, lesson.id ?? `${where}`),
    unitId: unit.id,
    tier: unit.tier,
    question: lesson.question ?? '',
    answer: { value: answer.value, unit: answer.unit },
    answerBase: toBaseUnit(answer.value, answer.unit),
    /* The symbol the dial works in for this drill, and the factor between it
     * and the answer as written. Both are decimal prefix moves inside one
     * unit; nothing here crosses between systems. */
    baseUnit: answerScale.base,
    answerFactor: answerScale.factor,
    references: [smaller, larger],
    /* The anchor this drill trains, which is the one the correction panel
     * points at: the reference below the answer, the one that can be copied
     * along the thing being judged. */
    anchorId: smaller.anchorId ?? larger.anchorId ?? null,
  };
}

function buildUnit(raw, file) {
  if (raw === null || typeof raw !== 'object') throw new ContentError(file, '-', 'unit file must hold a JSON object');
  if (typeof raw.id !== 'string' || raw.id === '') throw new ContentError(file, 'id', 'must be a non-empty string');
  if (!Array.isArray(raw.lessons)) throw new ContentError(file, 'lessons', 'must be an array');

  const anchors = new Map();
  indexAnchors(raw, file, anchors);

  const lessons = [];
  const drills = [];
  raw.lessons.forEach((lesson, index) => {
    if (lesson?.type === 'drill') {
      drills.push(buildDrill(lesson, index, raw, file, anchors));
      return;
    }
    lessons.push({
      ...lesson,
      id: qualify(raw.id, lesson?.id ?? `lesson-${index}`),
      unitId: raw.id,
      teaching: TEACHING_TYPES.includes(lesson?.type),
    });
  });

  /* The chip set is per unit and per the symbol its answers are written on, so
   * a unit carrying answers on two symbols gets two sets and neither is built
   * from the other. */
  const spans = new Map();
  for (const drill of drills) {
    const span = spans.get(drill.baseUnit) ?? { low: Infinity, high: -Infinity, symbols: new Set() };
    span.low = Math.min(span.low, drill.answerBase);
    span.high = Math.max(span.high, drill.answerBase);
    /* The symbol the answers on this family carry. When every one of them
     * agrees, the chips take that symbol too, so a pressure unit quoted in hPa
     * throughout gets a dial in hPa rather than in the family's base symbol.
     * When they disagree there is no single right answer and each chip picks
     * its own rung. */
    span.symbols.add(drill.answer.unit);
    spans.set(drill.baseUnit, span);
  }
  const ranges = new Map();
  for (const [unitSymbol, span] of spans) {
    const symbol = span.symbols.size === 1 ? [...span.symbols][0] : null;
    ranges.set(unitSymbol, rangesFor({ unitSymbol, low: span.low, high: span.high, symbol }));
  }
  for (const drill of drills) {
    drill.ranges = ranges.get(drill.baseUnit);
  }

  return {
    id: raw.id,
    tier: raw.tier,
    title: raw.title,
    objectives: raw.objectives ?? [],
    estimatedMinutes: raw.estimatedMinutes,
    summary: raw.summary ?? '',
    furtherReading: raw.furtherReading ?? [],
    /* The terms this unit introduces, gathered by js/render/glossary.js.
     * BUILD.md section 12c asks for a glossary of every term and symbol, and
     * keeping the definitions beside the unit that teaches them is what stops
     * the two drifting apart. */
    glossary: Array.isArray(raw.glossary) ? raw.glossary : [],
    lessons,
    drills,
    anchors,
    file,
  };
}

/* ------------------------------------------------------------------------ */
/* The whole course                                                          */
/* ------------------------------------------------------------------------ */

/* BUILD.md section 6, "unit zero". The foundation sequence is listed in the
 * manifest as a sibling of the tiers rather than as one of them, because it is
 * not a tier: it carries no drills, no anchors and no scheduling, and a learner
 * works through it once. `tools/validate-content.mjs` reads the same array and
 * rejects "foundation" as a key inside `tiers`. */
const FOUNDATION_TIER = 'foundation';

/**
 * Read the manifest and every unit it lists.
 *
 * Returns `{ tiers, foundation, units, unitOrder, drills, anchors }`. `drills`
 * is the flat list in manifest order, which is what the scheduler draws a block
 * from.
 *
 * Foundation units land in `units`, so `#/unit/<id>` resolves them and the unit
 * page paints them, but deliberately not in `unitOrder` or `drills`. Those two
 * are what the scheduler and `js/progress.js` walk, and a unit with no drills
 * can never be marked done: counted among the rest it would sit in "units done"
 * as an unreachable remainder for the life of the course.
 */
export async function loadContent({ base = CONTENT_BASE } = {}) {
  const manifestPath = `${base}${MANIFEST}`;
  const manifest = await readJson(manifestPath);

  if (manifest?.tiers === null || typeof manifest?.tiers !== 'object') {
    throw new ContentError(manifestPath, 'tiers', 'manifest needs a tiers object');
  }

  const tiers = [];
  const wanted = [];
  for (const [tierId, tier] of Object.entries(manifest.tiers)) {
    const unitIds = Array.isArray(tier) ? tier : tier?.units;
    if (!Array.isArray(unitIds)) throw new ContentError(manifestPath, `tiers.${tierId}`, 'needs a units array');
    tiers.push({ id: tierId, title: tier?.title ?? tierId, units: [...unitIds] });
    for (const unitId of unitIds) wanted.push({ tierId, unitId, path: `${base}${tierId}/${unitId}.json` });
  }

  const foundationIds = manifest.foundation ?? [];
  if (!Array.isArray(foundationIds)) {
    throw new ContentError(manifestPath, 'foundation', 'must be an array of unit ids');
  }
  const foundationWanted = foundationIds.map((unitId) => ({
    unitId,
    path: `${base}${FOUNDATION_TIER}/${unitId}.json`,
  }));

  const [loaded, foundationLoaded] = await Promise.all([
    Promise.all(wanted.map(async (entry) => buildUnit(await readJson(entry.path), entry.path))),
    Promise.all(foundationWanted.map(async (entry) => buildUnit(await readJson(entry.path), entry.path))),
  ]);

  const units = new Map();
  const anchors = new Map();
  const drills = [];
  for (const unit of loaded) {
    units.set(unit.id, unit);
    for (const [id, anchor] of unit.anchors) anchors.set(id, anchor);
    drills.push(...unit.drills);
  }
  for (const unit of foundationLoaded) units.set(unit.id, unit);

  return {
    tiers,
    foundation: foundationLoaded.map((unit) => unit.id),
    units,
    unitOrder: loaded.map((unit) => unit.id),
    drills,
    anchors,
  };
}

export { ContentError };
