#!/usr/bin/env node
// npm run check
//
// Runs the content validator, the rules linter and the Playwright smoke tests
// in sequence and exits non-zero if any of them fail. All three run even when
// an earlier one fails, so one broken content file does not hide a linter
// finding on the other side of the repository.
//
// BUILD.md section 13, step 0: this is what turns the rules in that document
// into a loop that cannot be exited while violating them.
//
// Dev only. Never imported by the site.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const INDEX = fileURLToPath(new URL('../index.html', import.meta.url));
const SW = fileURLToPath(new URL('../sw.js', import.meta.url));
const PLAYWRIGHT = fileURLToPath(new URL('../node_modules/@playwright/test/package.json', import.meta.url));

const passthrough = process.argv.slice(2);

/** Why the browser tests cannot run yet, or null when they can. */
function testsBlocker() {
  if (!existsSync(PLAYWRIGHT)) return 'Playwright is not installed. Run npm install, then npx playwright install chromium';
  if (!existsSync(INDEX)) return 'index.html does not exist yet';
  return null;
}

/** Why the offline check cannot run yet, or null when it can. */
function offlineBlocker() {
  if (!existsSync(SW)) return 'sw.js does not exist yet';
  return null;
}

const steps = [
  { name: 'content', command: process.execPath, args: ['tools/validate-content.mjs', ...passthrough] },
  // The section 14 criteria no per-file check can decide: the balance between
  // teaching and practice, the lesson count each tier carries, and whether all
  // twenty units exist. It runs after the validator so a malformed file is
  // reported once, by the script that can name the parser error.
  { name: 'audit', command: process.execPath, args: ['tools/audit-content.mjs'] },
  { name: 'rules', command: process.execPath, args: ['tools/lint-rules.mjs'] },
  // The precache list in sw.js is hand maintained. This compares it against
  // the files on disk so a unit added later cannot fall out of the cache
  // unnoticed. It skips with a reason until the service worker exists.
  { name: 'offline', command: process.execPath, args: ['tools/validate-offline.mjs'], blocker: offlineBlocker },
  // Every spec file under tests/ gates itself on the part of the site it
  // walks, and prints the reason when it skips. So this step runs as soon as
  // there is a page to load, and a spec covering a built part of the site is
  // not held back by a spec covering a part that does not exist yet.
  //
  // npx is a shell script on Windows, so this one step needs a shell. The node
  // steps must not use one: the interpreter path contains a space.
  { name: 'tests', command: 'npx', args: ['playwright', 'test'], shell: true, blocker: testsBlocker },
];

const results = [];

for (const step of steps) {
  const blocked = step.blocker ? step.blocker() : null;
  if (blocked) {
    results.push({ name: step.name, status: 'skipped', note: blocked });
    console.log(`\n=== ${step.name} (skipped: ${blocked}) ===`);
    continue;
  }

  console.log(`\n=== ${step.name} ===`);
  const run = spawnSync(step.command, step.args, { cwd: ROOT, stdio: 'inherit', shell: step.shell === true });
  const failed = run.status !== 0;
  results.push({
    name: step.name,
    status: failed ? 'fail' : 'pass',
    note: run.error ? run.error.message : '',
  });
}

console.log('\n=== summary ===');
for (const result of results) {
  const label = result.status.padEnd(7);
  console.log(`  ${label} ${result.name}${result.note ? `  (${result.note})` : ''}`);
}

const failed = results.filter((r) => r.status === 'fail');
if (failed.length > 0) {
  console.log(`\ncheck failed: ${failed.map((r) => r.name).join(', ')}\n`);
  process.exit(1);
}

console.log('\ncheck passed\n');
