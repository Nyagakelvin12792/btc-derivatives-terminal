import { defineConfig } from '@playwright/test';
export default defineConfig({
    testDir: './tests/ui', testMatch: 'jev-level-watch.pw.ts', workers: 1, timeout: 60_000,
    use: { baseURL: process.env.JEV_BASE_URL ?? 'http://127.0.0.1:3022', viewport: { width: 1440, height: 1000 },
        launchOptions: { ...(process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {}), args: ['--no-sandbox'] } },
});
