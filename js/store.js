/* The persistence layer.
 *
 * BUILD.md section 5. One versioned key in localStorage, `hylo.state.v1`,
 * written on every state changing interaction and debounced to 400ms. Nothing
 * is written on a read.
 *
 * This module is the only place in the shipped site that touches localStorage.
 * Every other module goes through `read`, `update` and `subscribe`. That rule
 * is what makes the schema droppable onto a server backed store later: the
 * adapter at the bottom of this file is the seam, and swapping it is the whole
 * of the change.
 *
 * The shape below is BUILD.md section 5, plus two fields the export prompt in
 * that same section needs and the sketch does not carry. See NOTES.md, step 3.
 */

/* One key, versioned. CLAUDE.md rule 6: changing the shape of this key means
 * writing a migration, not renaming the key and hoping. */
export const STATE_KEY = 'hylo.state.v1';
export const STATE_VERSION = 1;

/* Keys this course wrote under its previous name, newest first. The shape did
 * not change with the rename, only the prefix, so a legacy value is carried
 * across verbatim and then handed to the ordinary migrate and normalise path.
 *
 * The old key is left where it is rather than deleted. A learner who opens an
 * older copy of the site, or who reverts, still finds their progress, and the
 * cost of leaving it is a few kilobytes that nothing reads. */
export const LEGACY_STATE_KEYS = ['gradation.state.v1'];

/* Long enough that a burst of dial movements collapses into one write, short
 * enough that a tab closed straight after an answer keeps it. BUILD.md 5. */
const WRITE_DEBOUNCE_MS = 400;

/* BUILD.md section 5: offer an export every 14 days of active use. */
const EXPORT_PROMPT_DAYS = 14;

/* ------------------------------------------------------------------------ */
/* The schema                                                                */
/* ------------------------------------------------------------------------ */

/* Every top level branch, with the type it must hold. `load` uses this to
 * repair a state that is missing a branch rather than letting the first read
 * of `state.anchors` return undefined somewhere deep in the scheduler. */
const BRANCHES = {
  settings: 'object',
  tiers: 'object',
  units: 'object',
  anchors: 'object',
  strategies: 'object',
  sessions: 'array',
  fieldTasks: 'object',
};

export function createDefaultState(now = new Date()) {
  const stamp = now.toISOString();
  return {
    version: STATE_VERSION,
    createdAt: stamp,
    lastSeenAt: stamp,
    settings: {
      mode: 'auto',
      dailyTargetMinutes: 10,
      reducedMotion: false,
      /* The two desktop rails, open until the learner puts one away. They are
       * settings rather than a key of their own because this module is the
       * only place in the shipped site that touches localStorage, and because
       * `normalise` merges the defaults over whatever a stored state carries:
       * a state written before these existed reads back with both rails open
       * rather than as undefined. */
      railLeft: true,
      railRight: true,
    },
    /* The aviation tier unlocks alongside core, not after it. BUILD.md 6. */
    tiers: { core: 'active', aviation: 'active', extended: 'locked' },
    units: {},
    anchors: {},
    strategies: {},
    sessions: [],
    fieldTasks: {},
    /* Beyond the section 5 sketch. The export offer has to know when the
     * learner last exported and when they last waved it away, and neither
     * belongs in `settings`, which holds learner chosen preferences. */
    lastExportedAt: null,
    exportPromptDismissedAt: null,
  };
}

/* Migrations from an older stored version to the current one, keyed by the
 * version being left. At v1 there is nothing to migrate and the map is empty;
 * the mechanism is here so that the first shape change is an entry in this
 * object rather than a decision about what to do with existing learners.
 *
 * Each entry takes the old state and returns the next version up. They are
 * applied in sequence, so 1 to 2 to 3 needs two small functions rather than
 * one that has to know about every past shape. */
const MIGRATIONS = {
  // 1: (state) => ({ ...state, version: 2 }),
};

/* ------------------------------------------------------------------------ */
/* Normalising what came back off disk                                       */
/* ------------------------------------------------------------------------ */

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Bring a parsed state up to the current version, or explain why it cannot be.
 * Returns `{ state, notes }` and throws on a version this build cannot read.
 */
export function migrate(parsed) {
  if (!isPlainObject(parsed)) {
    throw new Error('the stored state is not an object');
  }

  let state = parsed;
  const notes = [];
  let version = Number(state.version);

  if (!Number.isInteger(version) || version < 1) {
    throw new Error(`the stored state carries no usable version, found ${JSON.stringify(parsed.version)}`);
  }

  /* Newer than this build. Refuse rather than guess: a state written by a
   * later version may carry fields this one would drop on the next write,
   * and a silent downgrade loses progress the learner cannot get back. */
  if (version > STATE_VERSION) {
    throw new Error(
      `the stored state is version ${version} and this build reads version ${STATE_VERSION}. Update the site before opening this file.`,
    );
  }

  while (version < STATE_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) {
      throw new Error(`no migration from version ${version} to version ${version + 1}`);
    }
    state = step(state);
    notes.push(`state moved from version ${version} to version ${version + 1}`);
    version = Number(state.version);
  }

  return { state, notes };
}

/**
 * Fill in anything a state is missing and drop anything of the wrong type.
 * A hand edited export, an interrupted write, or a field this build added
 * since the file was made all land here rather than as an undefined read
 * three modules away.
 */
export function normalise(state, now = new Date()) {
  const base = createDefaultState(now);
  const out = { ...base, ...state, version: STATE_VERSION };
  const repairs = [];

  for (const [key, kind] of Object.entries(BRANCHES)) {
    const value = out[key];
    const ok = kind === 'array' ? Array.isArray(value) : isPlainObject(value);
    if (!ok) {
      out[key] = base[key];
      if (value !== undefined) {
        repairs.push(`${key} was not ${kind === 'array' ? 'an array' : 'an object'} and was reset`);
      }
    }
  }

  out.settings = { ...base.settings, ...out.settings };
  out.tiers = { ...base.tiers, ...out.tiers };

  if (typeof out.createdAt !== 'string') out.createdAt = base.createdAt;
  if (typeof out.lastSeenAt !== 'string') out.lastSeenAt = base.lastSeenAt;
  if (out.lastExportedAt !== null && typeof out.lastExportedAt !== 'string') out.lastExportedAt = null;
  if (out.exportPromptDismissedAt !== null && typeof out.exportPromptDismissedAt !== 'string') {
    out.exportPromptDismissedAt = null;
  }

  return { state: out, repairs };
}

/* ------------------------------------------------------------------------ */
/* The store                                                                 */
/* ------------------------------------------------------------------------ */

/**
 * Build a store over a storage adapter.
 * Exported so a test can drive one against a fake adapter without a browser,
 * and so the eventual server backed store is a second adapter rather than a
 * second store.
 */
export function createStore({ storage = defaultStorage(), key = STATE_KEY, clock = () => new Date() } = {}) {
  let state = null;
  let status = null;
  let timer = null;
  /* Whether the state in memory differs from what is on disk. BUILD.md
   * section 5 says never write on a read, and `flush` on pagehide would break
   * that rule on every page the learner merely opened: it would write a state
   * nothing had changed, and on a fresh visit that means creating the key
   * before the learner has done anything at all. So a write needs a change to
   * have happened first. */
  let dirty = false;
  const listeners = new Set();

  function report() {
    if (!status) return;
    /* Loud in the console with the offending key, quiet in the interface.
     * BUILD.md section 4 asks for exactly this on content, and a state reset
     * deserves the same, since to the learner it reads as lost work with no
     * explanation. */
    if (status.error) {
      console.error(
        `hylo: could not read ${key}. ${status.error} A fresh state was started, and the unreadable value is kept at ${key}.recovered.`,
      );
    }
    for (const note of status.notes) console.info(`hylo: ${note}`);
    for (const repair of status.repairs) console.warn(`hylo: ${key} ${repair}`);
  }

  /* Nothing under the current key. Before starting fresh, look for a value the
   * course wrote under an earlier name and adopt it. Returns the raw string and
   * the key it came from, or null when there is genuinely nothing to carry. */
  function adopt() {
    for (const legacy of LEGACY_STATE_KEYS) {
      if (legacy === key) continue;
      let found = null;
      try {
        found = storage.getItem(legacy);
      } catch {
        /* A storage that refuses this read is a storage that has nothing to
         * give us. Fall through to the next key and then to a fresh state. */
        continue;
      }
      if (found !== null && found !== '') return { raw: found, from: legacy };
    }
    return null;
  }

  function load() {
    const notes = [];
    let raw = storage.getItem(key);

    if (raw === null || raw === '') {
      const carried = adopt();
      if (carried === null) {
        state = createDefaultState(clock());
        status = { fresh: true, error: null, notes, repairs: [] };
        return state;
      }
      raw = carried.raw;
      notes.push(`progress was carried across from ${carried.from}.`);
      /* Write it under the new key straight away rather than waiting for the
       * first change. A learner who opens the course and closes it again has
       * still been migrated, and the next load takes the ordinary path. */
      try {
        storage.setItem(key, raw);
      } catch {
        /* Storage is full or refusing writes. The state below is still correct
         * for this session, and the adoption simply runs again next time. */
      }
    }

    try {
      const migrated = migrate(JSON.parse(raw));
      notes.push(...migrated.notes);
      const cleaned = normalise(migrated.state, clock());
      state = cleaned.state;
      status = { fresh: false, error: null, notes, repairs: cleaned.repairs };
      return state;
    } catch (error) {
      /* Keep the unreadable value rather than overwriting it. It may be
       * recoverable by hand, and the learner has no other copy. */
      try {
        storage.setItem(`${key}.recovered`, raw);
      } catch {
        /* Storage is full or refusing writes. The console message is then the
         * only record, which still beats throwing here. */
      }
      state = createDefaultState(clock());
      status = { fresh: true, error: error.message, notes, repairs: [] };
      return state;
    }
  }

  function ensure() {
    if (state === null) {
      load();
      report();
    }
    return state;
  }

  function writeNow() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (state === null || !dirty) return;
    try {
      storage.setItem(key, JSON.stringify(state));
      dirty = false;
    } catch (error) {
      console.error(
        `hylo: could not write ${key}. ${error.message} Progress this session is held in memory only. Export it from the transfer screen to keep it.`,
      );
    }
  }

  function schedule() {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      writeNow();
    }, WRITE_DEBOUNCE_MS);
  }

  function announce() {
    for (const listener of listeners) {
      try {
        listener(state);
      } catch (error) {
        console.error(`hylo: a state listener threw. ${error.message}`);
      }
    }
  }

  return {
    key,

    /** The current state. A read never writes. BUILD.md section 5. */
    read() {
      return ensure();
    },

    /** How the last load went: fresh, migrated, repaired, or failed. */
    status() {
      ensure();
      return { ...status };
    },

    /**
     * Apply a change. The function may mutate the state it is handed or
     * return a replacement. Either way the write is debounced and listeners
     * hear about it straight away, so the interface never waits on storage.
     */
    update(change) {
      const current = ensure();
      const next = change(current);
      state = next === undefined ? current : next;
      state.lastSeenAt = clock().toISOString();
      dirty = true;
      schedule();
      announce();
      return state;
    },

    /** Replace the whole state, as an import does. Written immediately. */
    replace(next) {
      const cleaned = normalise(next, clock());
      state = cleaned.state;
      status = { fresh: false, error: null, notes: [], repairs: cleaned.repairs };
      dirty = true;
      writeNow();
      announce();
      return state;
    },

    /** Back to a first run state. The settings screen, and the tests. */
    reset() {
      state = createDefaultState(clock());
      status = { fresh: true, error: null, notes: [], repairs: [] };
      dirty = true;
      writeNow();
      announce();
      return state;
    },

    /** Write any pending change now. Called on pagehide. */
    flush() {
      writeNow();
    },

    /** True while a change is waiting to be written. The tests read this. */
    isPending() {
      return dirty;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/* ------------------------------------------------------------------------ */
/* Storage adapters                                                          */
/* ------------------------------------------------------------------------ */

/** A store that keeps everything in a Map. Used when localStorage refuses. */
export function memoryStorage() {
  const map = new Map();
  return {
    kind: 'memory',
    getItem: (name) => (map.has(name) ? map.get(name) : null),
    setItem: (name, value) => void map.set(name, value),
    removeItem: (name) => void map.delete(name),
  };
}

/**
 * localStorage when it works, an in memory Map when it does not.
 * Private browsing, a storage quota of zero, and some `file://` cases throw on
 * the first write rather than on access, so the probe writes.
 */
export function defaultStorage() {
  try {
    const probe = `${STATE_KEY}.probe`;
    globalThis.localStorage.setItem(probe, '1');
    globalThis.localStorage.removeItem(probe);
    return {
      kind: 'local',
      getItem: (name) => globalThis.localStorage.getItem(name),
      setItem: (name, value) => globalThis.localStorage.setItem(name, value),
      removeItem: (name) => globalThis.localStorage.removeItem(name),
    };
  } catch {
    console.warn(
      'hylo: this browser is refusing local storage, so progress will not survive a reload. Export it from the transfer screen to keep it.',
    );
    return memoryStorage();
  }
}

/* ------------------------------------------------------------------------ */
/* The shared instance                                                       */
/* ------------------------------------------------------------------------ */

export const store = createStore();

/* A tab closed inside the debounce window would otherwise lose the last
 * answer. `pagehide` fires on close, on navigation and on the phone back
 * gesture; `visibilitychange` covers a tab backgrounded and then discarded. */
if (typeof document !== 'undefined') {
  globalThis.addEventListener?.('pagehide', () => store.flush());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') store.flush();
  });
}

/* ------------------------------------------------------------------------ */
/* Derived reads                                                             */
/* ------------------------------------------------------------------------ */

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whether to offer an export. BUILD.md section 5: every 14 days of active
 * use, dismissible, and never modal on launch. Dismissing restarts the count,
 * so waving it away buys another fortnight rather than switching it off.
 */
export function shouldOfferExport(state, now = new Date()) {
  const since = state.lastExportedAt ?? state.exportPromptDismissedAt ?? state.createdAt;
  const last = Date.parse(since);
  if (Number.isNaN(last)) return false;
  const dismissed = Date.parse(state.exportPromptDismissedAt ?? '');
  const from = Number.isNaN(dismissed) ? last : Math.max(last, dismissed);
  return now.getTime() - from >= EXPORT_PROMPT_DAYS * DAY_MS;
}

/** A short count of what a state holds, for the transfer screen summary. */
export function summarise(state) {
  const units = Object.values(state.units ?? {});
  return {
    createdAt: state.createdAt,
    lastSeenAt: state.lastSeenAt,
    units: units.length,
    unitsDone: units.filter((unit) => unit.status === 'done').length,
    anchors: Object.keys(state.anchors ?? {}).length,
    sessions: (state.sessions ?? []).length,
    fieldTasks: Object.keys(state.fieldTasks ?? {}).length,
  };
}
