import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  // The time zone that the backend uses by default (EVENT_TIME_ZONE).
  use: { baseURL: 'http://127.0.0.1:4173', timezoneId: 'Europe/Warsaw', trace: 'on-first-retry' },
  webServer: { command: 'node scripts/e2e-server.mjs', url: 'http://127.0.0.1:4173', reuseExistingServer: false, timeout: 60_000 },
});
