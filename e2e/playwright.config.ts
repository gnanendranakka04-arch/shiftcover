import { existsSync } from 'node:fs'
import { defineConfig, devices } from '@playwright/test'

// Local runs read TEST_DATABASE_URL from the root .env; CI sets it directly.
if (existsSync('../.env')) process.loadEnvFile('../.env')

const API_PORT = 4100
const WEB_PORT = 8090
export const API_URL = `http://127.0.0.1:${API_PORT}`
export const WEB_URL = `http://127.0.0.1:${WEB_PORT}`

const testDatabaseUrl = process.env.TEST_DATABASE_URL
if (!testDatabaseUrl) throw new Error('TEST_DATABASE_URL is not set. Copy .env.example to .env.')

export default defineConfig({
  testDir: './tests',
  // The tests share one database and reset it, so they run one at a time.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 860 },
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
  },
  projects: [
    { name: 'e2e', testIgnore: /screenshots\.spec\.ts/ },
    { name: 'screenshots', testMatch: /screenshots\.spec\.ts/ },
  ],
  webServer: [
    {
      // Creates, migrates and seeds the `_test` database, then starts the real API against it.
      command: 'node ../apps/api/src/db/test-db-cli.ts && node ../apps/api/src/server.ts',
      url: `${API_URL}/health`,
      timeout: 60_000,
      reuseExistingServer: false,
      env: {
        NODE_ENV: 'test',
        DATABASE_URL: testDatabaseUrl,
        TEST_DATABASE_URL: testDatabaseUrl,
        API_HOST: '127.0.0.1',
        API_PORT: String(API_PORT),
        CORS_ORIGINS: WEB_URL,
        DEMO_SIGN_IN: 'true',
        LOG_LEVEL: 'warn',
      },
    },
    {
      command: 'node serve-web.mjs',
      url: WEB_URL,
      timeout: 300_000,
      reuseExistingServer: false,
      env: { E2E_API_URL: API_URL, E2E_WEB_PORT: String(WEB_PORT) },
    },
  ],
})
