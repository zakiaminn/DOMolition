import { defineConfig, devices } from '@playwright/test';

const isCI = !!process.env.CI;

// The tests run against dist/domolition.global.js, so build first. `npm test` does both.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  // No retries: a test that only passes sometimes should be seen.
  retries: 0,
  // Effects take 2 to 9 seconds, and longer on a machine that can't keep 60fps.
  timeout: 60_000,
  reporter: isCI ? [['list'], ['github']] : 'list',
  projects: [
    {
      name: 'chromium',
      // Locally this uses the Chrome you already have. CI installs Playwright's own Chromium.
      use: { ...devices['Desktop Chrome'], channel: isCI ? undefined : 'chrome' },
    },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
