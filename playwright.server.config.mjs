import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: 'server-live.spec.mjs',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:8788',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node tools/serve.mjs',
    url: 'http://127.0.0.1:8788',
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      PORT: '8788',
      LAJUR_SERVE_PUBLIC: '1',
      LAJUR_SERVE_API: '1',
      DATABASE_URL: process.env.E2E_DATABASE_URL ?? '',
    },
  },
});
