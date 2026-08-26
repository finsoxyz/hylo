// Playwright configuration for the smoke tests.
//
// The site is served under a subpath by tools/serve.mjs so that every run
// exercises the GitHub Pages project site layout described in BUILD.md
// section 4, not just the root case.
//
// Dev only. Never referenced by the site.

import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.HYLO_PORT ?? 4173);
const BASE_PATH = process.env.HYLO_BASE_PATH ?? '/gradation/'; // The live Pages repo name. Flip to '/hylo/' when the repo is renamed.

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
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: 'node tools/serve.mjs',
    url: `http://localhost:${PORT}${BASE_PATH}`,
    reuseExistingServer: !process.env.CI,
    timeout: 20_000,
    env: { HYLO_PORT: String(PORT), HYLO_BASE_PATH: BASE_PATH },
  },
});
