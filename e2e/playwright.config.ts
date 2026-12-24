import { defineConfig } from '@playwright/test';

/**
 * Real-browser tests: Chromium + the built extension + website + backend + Postgres, and a stand-in mail server.
 * The extension is hardcoded to localhost:3000 (website) and localhost:3001 (API), so those ports are fixed.
 * Set E2E_REUSE=1 to run against servers you already started (test users are created in that database). The API must
 * then have been started with the env values below.
 * Set E2E_WEBSITE_URL and E2E_API_URL to test a live site: see docs/TEST_PLAN.md.
 */
const reuse = process.env.E2E_REUSE === '1';
const live = !!process.env.E2E_WEBSITE_URL;

export default defineConfig({
    testDir: './tests',
    timeout: live ? 120_000 : 60_000,
    expect: { timeout: live ? 25_000 : 12_000 },
    grepInvert: live ? /@email/ : undefined, // there is no stand-in mail server to read
    fullyParallel: true,
    workers: process.env.CI ? 2 : 4,
    reporter: [['list'], ['html', { open: 'never' }]],
    webServer: live ? undefined : [
        {
            command: 'node mail-catcher.mjs',
            url: 'http://localhost:8025',
            reuseExistingServer: reuse,
        },
        {
            command: 'npm run db:create-tables && npx ts-node src/server.ts',
            cwd: '../taskspace-backend',
            url: 'http://localhost:3001/health',
            env: {
                PORT: '3001',
                DB_NAME: process.env.DB_NAME ?? 'taskspace_e2e',
                RATE_LIMIT_MAX: '100000',
                EMAIL_RATE_LIMIT_MAX: '1000',
                SMTP_URL: 'smtp://localhost:2525',
                EMAIL_FROM: 'TaskSpace <taskspace@test.local>',
            },
            reuseExistingServer: reuse,
            timeout: 120_000,
        },
        {
            command: 'npx next dev -p 3000',
            cwd: '../taskspace-website',
            url: 'http://localhost:3000/login',
            reuseExistingServer: reuse,
            timeout: 120_000,
        },
    ],
});
