import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

// Some antivirus web shields (e.g. Avast) set SSLKEYLOGFILE to a named pipe. Every browser
// opens it at startup, and parallel browsers then stall on network I/O. Not needed for tests.
delete process.env.SSLKEYLOGFILE;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // Local default 1: antivirus web shields (Avast/AVG…) on Windows stall parallel browsers. Override with PW_WORKERS.
  workers: process.env.PW_WORKERS ? Number(process.env.PW_WORKERS) : process.env.CI ? 2 : 1,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}/`,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    geolocation: { latitude: 45.764, longitude: 4.8357 },
    permissions: ['geolocation'],
    // Network is mocked with page.route; a service worker would bypass those mocks.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    // Primary target: Safari iOS home-screen web app.
    { name: 'iphone-webkit', use: { ...devices['iPhone 14'] } },
    { name: 'android-chromium', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    // Production build served as plain static files, like GitHub Pages.
    // Supabase env forced empty → local in-browser accounts.
    command: `npx vite build && node scripts/serve-dist.mjs`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: { ...(process.env as Record<string, string>), VITE_BASE: '/', VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '', PORT: String(PORT) },
  },
});
