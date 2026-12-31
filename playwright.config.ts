import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  // Few enough for a small computer.
  workers: 2,
  // Some tests follow two people from sign-up on, which a busy computer needs time for. Each single step
  // still has to finish within the usual 5 seconds.
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:5190',
    // Recording takes as long as the test itself. On your own computer, add "--trace on" when you need it.
    trace: process.env.CI ? 'retain-on-failure' : 'off',
  },
  projects: [
    { name: 'computer', use: { ...devices['Desktop Chrome'], locale: 'en-KE' } },
    { name: 'phone', use: { ...devices['Pixel 7'], locale: 'en-KE' } },
  ],
  webServer: {
    command: 'node e2e/server.ts',
    url: 'http://localhost:5190/api/health',
    timeout: 150_000,
    // "node e2e/server.ts" in another window makes repeated runs much faster.
    reuseExistingServer: !process.env.CI,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
  },
});
