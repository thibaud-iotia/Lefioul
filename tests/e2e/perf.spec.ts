/**
 * Runtime performance on a production build (Chromium only: exposes LCP/longtask entries).
 * Budgets target a mid-range phone; CPU is throttled 4× through CDP.
 */
import { test, expect, mockNetwork } from './fixtures/app';

test.skip(({ browserName }) => browserName !== 'chromium', 'Performance APIs (LCP, longtask, CDP) are Chromium-only');

const KB = 1024;

async function collectVitals(page: import('@playwright/test').Page) {
  return page.evaluate(
    () =>
      new Promise<{ lcp: number; cls: number; longTasks: number }>((resolve) => {
        let lcp = 0;
        let cls = 0;
        let longTasks = 0;
        new PerformanceObserver((l) => l.getEntries().forEach((e) => (lcp = Math.max(lcp, e.startTime)))).observe({ type: 'largest-contentful-paint', buffered: true });
        new PerformanceObserver((l) =>
          l.getEntries().forEach((e) => {
            const shift = e as PerformanceEntry & { value: number; hadRecentInput: boolean };
            if (!shift.hadRecentInput) cls += shift.value;
          }),
        ).observe({ type: 'layout-shift', buffered: true });
        new PerformanceObserver((l) => l.getEntries().forEach((e) => (longTasks += Math.max(0, e.duration - 50)))).observe({ type: 'longtask', buffered: true });
        setTimeout(() => resolve({ lcp, cls, longTasks }), 1500);
      }),
  );
}

test('login screen: small initial JS, no Leaflet/Supabase on the critical path', async ({ page, app: _app }) => {
  const scripts: { url: string; size: number }[] = [];
  page.on('response', async (res) => {
    if (res.request().resourceType() === 'script') scripts.push({ url: res.url(), size: (await res.body()).length });
  });
  await page.goto('./');
  await expect(page.getByTestId('auth-screen')).toBeVisible();
  await page.waitForLoadState('networkidle');

  const total = scripts.reduce((sum, s) => sum + s.size, 0);
  expect(total, `JS loaded: ${scripts.map((s) => s.url.split('/').pop()).join(', ')}`).toBeLessThan(420 * KB); // uncompressed
  expect(scripts.some((s) => /leaflet/i.test(s.url))).toBe(false);
  expect(scripts.some((s) => /supabase/i.test(s.url))).toBe(false);
});

test('home screen web vitals (warm relaunch, 4× CPU throttling)', async ({ page, app }) => {
  await app.ready();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  await page.reload();
  await expect(page.getByTestId('hero-cheapest')).toBeVisible();
  const vitals = await collectVitals(page);

  expect(vitals.lcp, 'Largest Contentful Paint').toBeLessThan(2500);
  expect(vitals.cls, 'Cumulative Layout Shift').toBeLessThan(0.1);
  expect(vitals.longTasks, 'Total blocking time (long tasks > 50 ms)').toBeLessThan(600);
});

test('cache: tab switches within TTL never refetch prices', async ({ page, app, api }) => {
  await app.ready();
  await expect(page.getByTestId('hero-cheapest')).toBeVisible();
  const afterHome = api.stationRequests;
  expect(afterHome).toBe(1);

  for (const tab of ['Liste', 'Carte', 'Favoris', 'Accueil', 'Liste'] as const) {
    await app.tab(tab).click();
  }
  await expect(page.getByTestId('station-item').first()).toBeVisible();
  expect(api.stationRequests).toBe(afterHome);
});

test('cache: relaunch paints from the persisted cache with the price API down', async ({ page, app }) => {
  await app.ready();
  await expect(page.getByTestId('hero-cheapest')).toContainText('1,66');

  // Relaunch with the price API unreachable: prices come from the localStorage cache layer.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await mockNetwork(page);
  await page.route('https://data.economie.gouv.fr/**', (route) => route.abort('internetdisconnected'));
  await page.reload();
  await expect(page.getByTestId('hero-cheapest')).toContainText('1,66');
});

test('list: 100 stations render and scroll without long tasks', async ({ page, app }) => {
  // Serve 100 stations for this test.
  await page.route('https://data.economie.gouv.fr/**', (route) =>
    route.fulfill({
      json: {
        results: Array.from({ length: 100 }, (_, i) => ({
          id: 69100000 + i,
          adresse: `${i} Rue Test`,
          ville: 'Lyon',
          geom: { lat: 45.764 + (i % 10) * 0.004, lon: 4.8357 + Math.floor(i / 10) * 0.004 },
          horaires_automate_24_24: 'Oui',
          gazole_prix: 1.6 + (i % 30) / 100,
          gazole_maj: new Date().toISOString(),
        })),
      },
    }),
  );
  await app.ready();
  await app.tab('Liste').click();
  await expect(page.getByTestId('station-item')).toHaveCount(100);

  const vitals = await page.evaluate(async () => {
    let longTasks = 0;
    new PerformanceObserver((l) => l.getEntries().forEach((e) => (longTasks += Math.max(0, e.duration - 50)))).observe({ type: 'longtask' });
    for (let y = 0; y < 6000; y += 600) {
      window.scrollTo(0, y);
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    }
    await new Promise((r) => setTimeout(r, 300));
    return { longTasks };
  });
  expect(vitals.longTasks).toBeLessThan(100);
});
