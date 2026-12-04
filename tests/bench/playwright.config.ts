import { defineConfig, devices } from '@playwright/test';

// Opt-in map benchmark (npm run bench:map): Chromium only (CDP CPU throttling), one worker, prints numbers.
const PORT = 4174;
delete process.env.SSLKEYLOGFILE;

export default defineConfig({
  testDir: '.',
  testMatch: /.*\.bench\.ts/,
  workers: 1,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.BENCH_URL ?? `http://127.0.0.1:${PORT}/`,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    geolocation: { latitude: 45.764, longitude: 4.8357 },
    permissions: ['geolocation'],
    serviceWorkers: 'block',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  },
  webServer: process.env.BENCH_URL
    ? undefined
    : {
        command: `npx vite build && node scripts/serve-dist.mjs`,
        cwd: '../..',
        url: `http://127.0.0.1:${PORT}/`,
        reuseExistingServer: false,
        timeout: 180_000,
        env: { ...(process.env as Record<string, string>), VITE_BASE: '/', VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '', PORT: String(PORT) },
      },
});
