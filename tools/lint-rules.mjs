#!/usr/bin/env node
// Rules linter for Gradation.
//
// A text scan over the shipped source tree, enforcing the product and technical
// rules in CLAUDE.md and docs/BUILD.md that a grep can actually decide.
//
// Configuration sits at the top of this file. Everything you are likely to want
// to change, above all which paths may carry imperial units, is in one block.
//
// Dev only. Never imported by the site.

import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BANNED_VOCAB_RE,
  EM_DASH_RE,
  IMPERIAL_TOKEN_RE,
  lineAt,
  offsetToLineCol,
  readTextFile,
} from './patterns.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// ===========================================================================
// Configuration
// ===========================================================================

// What gets scanned. These are the shipped files. tools/, tests/, docs/ and
// node_modules/ are deliberately absent: they do not ship, and docs/DESIGN.md
// carries an em dash in its own title.
const SCAN_ROOTS = [
  'index.html',
  'sw.js',
  'manifest.webmanifest',
  'css',
  'js',
  'content',
];

// Imperial units are permitted only here.
//
//   1. The error-contingent feedback module, which is the one place BUILD.md
//      section 3 allows an imperial equivalent to surface at all.
//   2. The aviation tier, exempt under BUILD.md section 3, rule 5, because feet,
//      knots and inches of mercury are the real operating environment there.
//
// Paths are prefixes, relative to the repository root, written with forward
// slashes. Change this list to move the feedback module.
const IMPERIAL_ALLOWED_PATHS = [
  'js/render/diagnostic.js',
  'content/aviation/',
];

// Which extensions are read as text.
const TEXT_EXTENSIONS = ['.html', '.htm', '.css', '.js', '.mjs', '.json', '.webmanifest', '.svg', '.txt'];

// A localStorage key must end in a version suffix: gradation.state.v1.
const VERSIONED_KEY_RE = /\.v\d+$/;

// Escape hatch. A line carrying `gradation-lint-disable-line <rule-id>` skips
// that rule on that line; without a rule id it skips every rule on that line.
// Suppressions are counted in the summary so they cannot accumulate unseen.
const SUPPRESSION_RE = /gradation-lint-disable-line(?:\s+([a-z-]+))?/g;

// ===========================================================================

const RULES = {
  EM_DASH: 'em-dash',
  BANNED_WORD: 'banned-word',
  IMPERIAL: 'imperial',
  ABSOLUTE_PATH: 'absolute-path',
  STORAGE_KEY: 'storage-key',
};

const findings = [];
let suppressed = 0;
let filesScanned = 0;

function rel(path) {
  return relative(ROOT, path).split(sep).join(posix.sep);
}

function collectFiles(rootRelative) {
  const full = join(ROOT, rootRelative);
  if (!existsSync(full)) return [];
  if (statSync(full).isFile()) return [full];
  const out = [];
  for (const entry of readdirSync(full)) {
    if (entry === 'node_modules' || entry.startsWith('.')) continue;
    out.push(...collectFiles(posix.join(rootRelative, entry)));
  }
  return out;
}

function isTextFile(path) {
  const lower = path.toLowerCase();
  return TEXT_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** Rule ids suppressed on each 1-based line of a file. */
function suppressionsByLine(text) {
  const map = new Map();
  text.split('\n').forEach((line, index) => {
    for (const match of line.matchAll(SUPPRESSION_RE)) {
      const lineNumber = index + 1;
      if (!map.has(lineNumber)) map.set(lineNumber, new Set());
      map.get(lineNumber).add(match[1] ?? '*');
    }
  });
  return map;
}

// ---------------------------------------------------------------------------
// Locating user-facing text
// ---------------------------------------------------------------------------
//
// The banned vocabulary rule applies to copy the learner reads, not to code.
// "order" appears legitimately in sortOrder and in "order of magnitude" written
// in a comment; flagging those would train people to ignore the linter.

/** Ranges of JS string and template literal contents, comments excluded. */
function jsStringRanges(text) {
  const ranges = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];

    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      const start = i + 1;
      i += 1;
      while (i < text.length) {
        if (text[i] === '\\') {
          i += 2;
          continue;
        }
        if (text[i] === quote) break;
        if (quote !== '`' && text[i] === '\n') break;
        i += 1;
      }
      ranges.push([start, i]);
      i += 1;
      continue;
    }
    i += 1;
  }
  return ranges;
}

/** Ranges of JSON string values, keys excluded. */
function jsonValueRanges(text) {
  const ranges = [];
  const stringRe = /"((?:[^"\\]|\\.)*)"/g;
  for (const match of text.matchAll(stringRe)) {
    const after = text.slice(match.index + match[0].length);
    const isKey = /^\s*:/.test(after);
    if (!isKey) ranges.push([match.index + 1, match.index + match[0].length - 1]);
  }
  return ranges;
}

/** Ranges of HTML text nodes and reader-visible attribute values. */
function htmlTextRanges(text) {
  const ranges = [];
  const skipTags = ['script', 'style'];
  let i = 0;
  let textStart = 0;
  while (i < text.length) {
    if (text[i] !== '<') {
      i += 1;
      continue;
    }
    if (i > textStart) ranges.push([textStart, i]);

    if (text.startsWith('<!--', i)) {
      const end = text.indexOf('-->', i);
      i = end === -1 ? text.length : end + 3;
      textStart = i;
      continue;
    }

    const tagEnd = text.indexOf('>', i);
    if (tagEnd === -1) break;
    const tag = text.slice(i, tagEnd + 1);
    const nameMatch = /^<\/?\s*([a-zA-Z][\w-]*)/.exec(tag);
    const tagName = nameMatch ? nameMatch[1].toLowerCase() : '';

    const attrRe = /\b(title|alt|aria-label|placeholder|content|value)\s*=\s*("([^"]*)"|'([^']*)')/g;
    for (const attr of tag.matchAll(attrRe)) {
      const quoted = attr[2];
      const offset = i + attr.index + attr[0].length - quoted.length + 1;
      ranges.push([offset, offset + quoted.length - 2]);
    }

    i = tagEnd + 1;
    if (skipTags.includes(tagName) && !tag.endsWith('/>')) {
      const closing = new RegExp(`</\\s*${tagName}\\s*>`, 'i');
      const rest = text.slice(i);
      const closeMatch = closing.exec(rest);
      i = closeMatch ? i + closeMatch.index + closeMatch[0].length : text.length;
    }
    textStart = i;
  }
  if (textStart < text.length) ranges.push([textStart, text.length]);
  return ranges;
}

function userFacingRanges(path, text) {
  const lower = path.toLowerCase();
  if (lower.endsWith('.json') || lower.endsWith('.webmanifest')) return jsonValueRanges(text);
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return jsStringRanges(text);
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return htmlTextRanges(text);
  return [[0, text.length]];
}

function inRanges(ranges, offset) {
  return ranges.some(([start, end]) => offset >= start && offset < end);
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

function isImperialAllowed(relPath) {
  return IMPERIAL_ALLOWED_PATHS.some((allowed) => relPath === allowed || relPath.startsWith(allowed));
}

function scan(fullPath) {
  const relPath = rel(fullPath);
  const text = readTextFile(fullPath);
  const suppressions = suppressionsByLine(text);
  filesScanned += 1;

  const record = (rule, offset, excerpt) => {
    const { line, col } = offsetToLineCol(text, offset);
    const onLine = suppressions.get(line);
    if (onLine && (onLine.has('*') || onLine.has(rule))) {
      suppressed += 1;
      return;
    }
    findings.push({ file: relPath, line, col, rule, excerpt: excerpt ?? lineAt(text, offset) });
  };

  // Rule 1. No em dash anywhere, comments included. CLAUDE.md rule 8.
  EM_DASH_RE.lastIndex = 0;
  for (const match of text.matchAll(EM_DASH_RE)) {
    record(RULES.EM_DASH, match.index, lineAt(text, match.index));
  }

  // Rule 2. Banned vocabulary, user-facing strings only. CLAUDE.md rule 9.
  const ranges = userFacingRanges(relPath, text);
  BANNED_VOCAB_RE.lastIndex = 0;
  for (const match of text.matchAll(BANNED_VOCAB_RE)) {
    if (!inRanges(ranges, match.index)) continue;
    record(RULES.BANNED_WORD, match.index, `"${match[0]}" in user-facing copy`);
  }

  // Rule 3. Imperial units outside the allowed paths. BUILD.md section 3.
  if (!isImperialAllowed(relPath)) {
    IMPERIAL_TOKEN_RE.lastIndex = 0;
    for (const match of text.matchAll(IMPERIAL_TOKEN_RE)) {
      record(RULES.IMPERIAL, match.index, `"${match[0]}" in ${lineAt(text, match.index)}`);
    }
  }

  // Rule 4. Leading slash in src, href, or an import. CLAUDE.md rule 5.
  const absolutePatterns = [
    /\b(?:src|href)\s*=\s*["']\/(?!\/)/g,
    /\bfrom\s*["']\/(?!\/)/g,
    /\bimport\s*\(\s*["']\/(?!\/)/g,
    /^\s*import\s+["']\/(?!\/)/gm,
    /\burl\(\s*["']?\/(?!\/)/g,
  ];
  for (const pattern of absolutePatterns) {
    for (const match of text.matchAll(pattern)) {
      record(RULES.ABSOLUTE_PATH, match.index, `${lineAt(text, match.index)} (a leading slash breaks the Pages subpath deploy)`);
    }
  }

  // Rule 5. Unversioned localStorage keys. CLAUDE.md rule 6, BUILD.md section 5.
  const storagePatterns = [
    /localStorage\s*\.\s*(?:get|set|remove)Item\s*\(\s*(["'`])([^"'`]*)\1/g,
    /localStorage\s*\[\s*(["'`])([^"'`]*)\1\s*\]/g,
  ];
  for (const pattern of storagePatterns) {
    for (const match of text.matchAll(pattern)) {
      const key = match[2];
      if (VERSIONED_KEY_RE.test(key)) continue;
      record(RULES.STORAGE_KEY, match.index, `localStorage key "${key}" carries no version suffix, expected something like "${key}.v1"`);
    }
  }
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

const files = SCAN_ROOTS.flatMap(collectFiles).filter(isTextFile);

for (const file of files) {
  try {
    scan(file);
  } catch (error) {
    findings.push({ file: rel(file), line: 0, col: 0, rule: 'unreadable', excerpt: error.message });
  }
}

if (files.length === 0) {
  console.log('rules: nothing to scan yet (no shipped source files found)');
  process.exit(0);
}

console.log(`rules: scanned ${filesScanned} file${filesScanned === 1 ? '' : 's'}${suppressed > 0 ? `, ${suppressed} suppression${suppressed === 1 ? '' : 's'} in use` : ''}`);

if (findings.length > 0) {
  findings.sort((a, b) => (a.file === b.file ? a.line - b.line : a.file.localeCompare(b.file)));
  console.log(`\n${findings.length} finding${findings.length === 1 ? '' : 's'}:\n`);
  let currentFile = null;
  for (const finding of findings) {
    if (finding.file !== currentFile) {
      currentFile = finding.file;
      console.log(`  ${currentFile}`);
    }
    console.log(`    ${finding.file}:${finding.line}:${finding.col}  ${finding.rule}  ${finding.excerpt}`);
  }
  console.log('');
  process.exit(1);
}

console.log('rules: ok');
