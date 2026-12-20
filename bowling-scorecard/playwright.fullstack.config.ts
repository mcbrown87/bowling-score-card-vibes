import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.BOWLING_PLAYWRIGHT_PORT ?? 3100);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests/e2e-fullstack',
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: {
    timeout: 15_000
  },
  outputDir: 'output/playwright/fullstack-results',
  reporter: [
    ['list'],
    ['html', { outputFolder: 'output/playwright/fullstack-report', open: 'never' }]
  ],
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure'
  },
  projects: [
    {
      name: 'fullstack-chromium',
      use: { ...devices['Desktop Chrome'] }
    }
  ],
  webServer: {
    command: `concurrently --kill-others --names app,worker "npm run dev -- --hostname 127.0.0.1 --port ${port}" "npm run queue:worker"`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
    gracefulShutdown: {
      signal: 'SIGTERM',
      timeout: 5_000
    }
  }
});
