import { defineConfig } from '@playwright/test';

// The time zone that the backend uses by default (EVENT_TIME_ZONE), for the tests and for the browser.
const timezoneId = 'Europe/Warsaw';
process.env.TZ = timezoneId;

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  use: { baseURL: 'http://127.0.0.1:4173', timezoneId, trace: 'on-first-retry' },
  webServer: { command: 'node scripts/e2e-server.mjs', url: 'http://127.0.0.1:4173', reuseExistingServer: false, timeout: 60_000 },
});
