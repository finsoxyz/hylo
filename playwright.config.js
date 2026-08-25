// Playwright configuration for the smoke tests.
//
// The site is served under a subpath by tools/serve.mjs so that every run
// exercises the GitHub Pages project site layout described in BUILD.md
// section 4, not just the root case.
//
// Dev only. Never referenced by the site.

import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.GRADATION_PORT ?? 4173);
const BASE_PATH = process.env.GRADATION_BASE_PATH ?? '/gradation/';

// Where a chromium build keeps its binary, per platform.
const BROWSER_BINARIES = [
  ['chrome-linux', 'chrome'],
  ['chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'],
  ['chrome-win', 'chrome.exe'],
];

/**
 * A chromium already on this machine, or undefined to let Playwright use the
 * one it manages itself.
 *
 * This exists for environments that pre-install browsers into a shared
 * directory and cannot reach the download server. Playwright pins an exact
 * build number per release, so a pre-installed build that does not match the
 * pinned one is ignored and every browser test fails to launch, with no way to
 * fetch the right one. Preferring the newest build that is actually present
 * gets the suite running.
 *
 * It returns undefined whenever PLAYWRIGHT_BROWSERS_PATH is unset, which is
 * the ordinary case on a development machine, so nothing changes there.
 * GRADATION_CHROMIUM overrides the search with an explicit path.
 */
function localChromium() {
  const explicit = process.env.GRADATION_CHROMIUM;
  if (explicit) return existsSync(explicit) ? explicit : undefined;

  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (!root || root === '0' || !existsSync(root)) return undefined;

  // Newest build first. Compared as numbers, since 1194 and 1234 are the same
  // length today and will not be forever.
  const builds = readdirSync(root)
    .filter((name) => /^chromium-\d+$/.test(name))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));

  for (const build of builds) {
    for (const binary of BROWSER_BINARIES) {
      const candidate = join(root, build, ...binary);
      if (existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

const executablePath = localChromium();

export default defineConfig({
  testDir: 'tests',
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  timeout: 30_000,
  use: {
    baseURL: `http://localhost:${PORT}${BASE_PATH}`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // Spread, so that with no local build found this is the plain default.
        ...(executablePath ? { launchOptions: { executablePath } } : {}),
      },
    },
  ],
  webServer: {
    command: 'node tools/serve.mjs',
    url: `http://localhost:${PORT}${BASE_PATH}`,
    reuseExistingServer: !process.env.CI,
    timeout: 20_000,
    env: { GRADATION_PORT: String(PORT), GRADATION_BASE_PATH: BASE_PATH },
  },
});
