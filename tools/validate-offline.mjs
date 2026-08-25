#!/usr/bin/env node
// Offline support validator for Gradation.
//
// The precache list in sw.js is hand maintained, which is the one thing about
// offline support that rots quietly: a unit file added months from now is
// missing from the cache and nobody notices until a learner is on a plane.
// This script reads that list out of sw.js as text and compares it against the
// files actually on disk, in both directions.
//
// It also checks the web app manifest and the wiring in index.html, because
// both are single lines that are easy to drop in a refactor and produce no
// visible symptom until an install or an offline load is attempted.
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

const SW = 'sw.js';
const MANIFEST = 'manifest.webmanifest';
const INDEX = 'index.html';

// Every shipped file under these roots must appear in the precache list.
const SHIPPED_ROOTS = [INDEX, SW, MANIFEST, 'css', 'js', 'fonts', 'icons', 'content'];

// Extensions that are shipped assets. Anything else under a shipped root is
// documentation for whoever edits that directory, and does not belong in the
// cache: fonts/README.md explains where the woff2 files came from.
const ASSET_EXTENSIONS = ['.html', '.css', '.js', '.mjs', '.json', '.webmanifest', '.svg', '.woff2', '.png', '.ico'];

// Files that ship but must not be precached. A worker cannot usefully cache
// itself; the browser handles its own update check.
const NOT_PRECACHED = [SW];

// Precache entries with no file behind them. './' is the entry point as the
// browser asks for it, answered by index.html.
const VIRTUAL_ENTRIES = ['./'];

const PRECACHE_MARKERS = { start: '/* precache:begin */', end: '/* precache:end */' };

const MANIFEST_REQUIRED = [
  'name',
  'short_name',
  'start_url',
  'scope',
  'display',
  'icons',
  'background_color',
  'theme_color',
];

// ===========================================================================

const problems = [];

function fail(file, message) {
  problems.push({ file, message });
}

function collectFiles(rootRelative) {
  const full = join(ROOT, rootRelative);
  if (!existsSync(full)) return [];
  if (statSync(full).isFile()) return [rootRelative];
  const out = [];
  for (const entry of readdirSync(full)) {
    if (entry === 'node_modules' || entry.startsWith('.')) continue;
    out.push(...collectFiles(posix.join(rootRelative, entry)));
  }
  return out;
}

function isAsset(path) {
  const lower = path.toLowerCase();
  return ASSET_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** The precache array in sw.js, read as text rather than executed. */
function readPrecache(text) {
  const start = text.indexOf(PRECACHE_MARKERS.start);
  const end = text.indexOf(PRECACHE_MARKERS.end);
  if (start === -1 || end === -1 || end < start) {
    fail(SW, `the precache list must sit between ${PRECACHE_MARKERS.start} and ${PRECACHE_MARKERS.end} so this check can read it`);
    return null;
  }

  const block = text.slice(start + PRECACHE_MARKERS.start.length, end);
  const open = block.indexOf('[');
  const close = block.lastIndexOf(']');
  if (open === -1 || close === -1) {
    fail(SW, 'no array literal found between the precache markers');
    return null;
  }

  const literal = block.slice(open, close + 1).replace(/'/g, '"');
  try {
    const list = JSON.parse(literal);
    if (!Array.isArray(list) || list.some((entry) => typeof entry !== 'string')) {
      fail(SW, 'the precache list must hold plain strings only');
      return null;
    }
    return list;
  } catch (error) {
    fail(SW, `the precache list could not be parsed as plain string literals. ${error.message}`);
    return null;
  }
}

/** './css/base.css' becomes 'css/base.css'. */
function toRepoPath(entry) {
  return entry.replace(/^\.\//, '');
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

function checkPrecache() {
  if (!existsSync(join(ROOT, SW))) {
    fail(SW, 'does not exist. BUILD.md section 4 puts the service worker at the repository root');
    return;
  }

  const list = readPrecache(readTextFile(join(ROOT, SW)));
  if (list === null) return;

  const seen = new Set();
  for (const entry of list) {
    if (!entry.startsWith('./')) {
      fail(SW, `precache entry "${entry}" is not relative. A leading slash breaks the Pages subpath deploy`);
      continue;
    }
    if (seen.has(entry)) fail(SW, `precache entry "${entry}" is listed twice`);
    seen.add(entry);
    if (VIRTUAL_ENTRIES.includes(entry)) continue;
    if (!existsSync(join(ROOT, toRepoPath(entry)))) {
      fail(SW, `precache entry "${entry}" has no file on disk`);
    }
  }

  const shipped = SHIPPED_ROOTS.flatMap(collectFiles).filter(isAsset);
  for (const path of shipped) {
    if (NOT_PRECACHED.includes(path)) continue;
    if (!seen.has(`./${path}`)) {
      fail(SW, `${path} ships but is not in the precache list, so it is unavailable offline`);
    }
  }

  console.log(`offline: ${list.length} precache entries, ${shipped.length} shipped assets`);
}

function checkManifest() {
  const full = join(ROOT, MANIFEST);
  if (!existsSync(full)) {
    fail(MANIFEST, 'does not exist. BUILD.md section 4 puts it at the repository root');
    return;
  }

  let manifest;
  try {
    manifest = JSON.parse(readTextFile(full));
  } catch (error) {
    fail(MANIFEST, `is not valid JSON. ${error.message}`);
    return;
  }

  for (const key of MANIFEST_REQUIRED) {
    if (manifest[key] === undefined) fail(MANIFEST, `is missing "${key}"`);
  }

  for (const key of ['start_url', 'scope', 'id']) {
    const value = manifest[key];
    if (typeof value === 'string' && value.startsWith('/')) {
      fail(MANIFEST, `"${key}" is "${value}". It must be relative, a leading slash breaks the Pages subpath deploy`);
    }
  }

  const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
  if (icons.length === 0) fail(MANIFEST, 'declares no icon');
  for (const icon of icons) {
    const src = icon?.src;
    if (typeof src !== 'string') {
      fail(MANIFEST, 'an icon carries no src');
      continue;
    }
    if (src.startsWith('/')) {
      fail(MANIFEST, `icon src "${src}" must be relative`);
      continue;
    }
    if (!existsSync(join(ROOT, toRepoPath(src)))) fail(MANIFEST, `icon src "${src}" has no file on disk`);
  }
}

function checkIndex() {
  const full = join(ROOT, INDEX);
  if (!existsSync(full)) {
    fail(INDEX, 'does not exist');
    return;
  }
  const text = readTextFile(full);
  if (!/rel=["']manifest["'][^>]*href=["']\.\/manifest\.webmanifest["']/.test(text)) {
    fail(INDEX, 'does not link ./manifest.webmanifest');
  }
  if (!text.includes('./js/register-sw.js')) {
    fail(INDEX, 'does not load ./js/register-sw.js, so no service worker is ever registered');
  }
}

function checkRegistration() {
  const path = 'js/register-sw.js';
  const full = join(ROOT, path);
  if (!existsSync(full)) {
    fail(path, 'does not exist');
    return;
  }
  const text = readTextFile(full);
  if (!/register\(\s*["']\.\/sw\.js["']/.test(text)) {
    fail(path, "must register './sw.js'. BUILD.md section 4: an absolute registration silently fails on a project site");
  }
  if (!text.includes("location.protocol !== 'file:'")) {
    fail(path, 'must skip registration on file://, where there is no service worker and opening index.html from disk has to keep working');
  }
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

checkPrecache();
checkManifest();
checkIndex();
checkRegistration();

if (problems.length > 0) {
  console.log(`\n${problems.length} problem${problems.length === 1 ? '' : 's'}:\n`);
  for (const problem of problems) console.log(`  ${problem.file}: ${problem.message}`);
  console.log('');
  process.exit(1);
}

console.log('offline: ok');
