import { test, expect } from './fixtures/app';
import { TITLES } from './fixtures/stations';

test.describe('1a · Carte + 2b · Bottom sheet', () => {
  test.beforeEach(async ({ app }) => {
    await app.ready();
    await app.tab('Carte').click();
    await expect(app.page.getByTestId('map-screen')).toBeVisible();
  });

  test('shows price pins and the two cheapest stations in the sheet', async ({ page }) => {
    await expect(page.locator('.price-pin')).toHaveCount(5);
    await expect(page.locator('.price-pin--best')).toHaveText('1,66');
    const rows = page.getByTestId('station-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('1,66');
  });

  test('base map comes from Plan IGN (keyless), never from CARTO', async ({ page }) => {
    // CARTO now serves an "API KEY REQUIRED" image to keyless requests.
    // The map tab shows downloaded tiles through blob: URLs: check what was requested instead.
    await expect(page.getByTestId('map-screen').locator('.leaflet-tile-loaded').first()).toBeAttached();
    const requested = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name));
    expect(requested.some((url) => /^https:\/\/data\.geopf\.fr\/wmts\?.*LAYER=GEOGRAPHICALGRIDSYSTEMS\.PLANIGNV2/.test(url))).toBe(true);
    expect(requested.filter((url) => url.includes('cartocdn'))).toEqual([]);
    await expect(page.locator('.leaflet-control-attribution')).toContainText('IGN');
  });

  test('IGN tiles load over CORS so the service worker can cache them', async ({ page }) => {
    const tile = page.locator('.leaflet-tile-pane img').first();
    await expect(tile).toHaveAttribute('crossorigin', '');
    await expect(tile).toHaveClass(/leaflet-tile-loaded/);
    expect(await tile.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  });
  test('tapping a pin opens the station sheet', async ({ page }) => {
    await page.locator('.price-pin', { hasText: '1,72' }).click();
    const sheet = page.getByTestId('station-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('heading', { name: TITLES.nearest })).toBeVisible();
    await expect(sheet).toContainText('24h/24');
    await expect(sheet.locator('.price-tile--active')).toContainText('Gazole1,72');
    await expect(sheet.getByRole('link', { name: 'Itinéraire' })).toHaveAttribute('href', /maps\.apple\.com/);

    await sheet.getByRole('button', { name: 'Fermer' }).click();
    await expect(sheet).toBeHidden();
  });

  test('sheet → full station page', async ({ page }) => {
    await page.getByTestId('station-row').first().click();
    await page.getByTestId('station-sheet').getByRole('button', { name: /historique/ }).click();
    await expect(page.getByTestId('station-screen')).toBeVisible();
  });

  test('"Ouvert" filter hides closed stations', async ({ page }) => {
    await page.getByRole('group', { name: 'Filtres' }).getByRole('button', { name: 'Ouvert' }).click();
    await expect(page.locator('.price-pin')).toHaveCount(4);
    await expect(page.locator('.price-pin--best')).toHaveText('1,72');
  });
});

test.describe('PWA build · no stale base map', () => {
  test('service worker caches IGN tiles under a new cache, never CARTO', async ({ request }) => {
    const sw = await (await request.get('sw.js')).text();
    expect(sw).toContain('data\\.geopf\\.fr');
    expect(sw).toContain('map-tiles-ign');
    expect(sw).not.toContain('cartocdn');
    // Old `map-tiles` cache (CARTO "API KEY REQUIRED" tiles) is no longer written to.
    expect(sw).not.toMatch(/cacheName:\s*"map-tiles"/);
  });

  test('tile cache is sized for retina maps and gives way when storage runs short', async ({ request }) => {
    const sw = await (await request.get('sw.js')).text();
    const tileRoute = sw.slice(sw.indexOf('map-tiles-ign'));
    expect(tileRoute).toMatch(/maxEntries:\s*2e3|maxEntries:\s*2000/);
    expect(tileRoute).toMatch(/purgeOnQuotaError:\s*(!0|true)/);
  });

  test('connection to the tile server is warmed up from the HTML (CORS, like the tiles)', async ({ request }) => {
    const html = await (await request.get('./')).text();
    expect(html).toMatch(/<link rel="preconnect" href="https:\/\/data\.geopf\.fr" crossorigin \/>/);
  });

  test('worker is registered by the app bundle (update checks + reload), not registerSW.js', async ({ request }) => {
    const html = await (await request.get('./')).text();
    expect(html).not.toContain('registerSW.js');
    expect((await request.get('registerSW.js')).status()).toBe(404);
  });

  test('a page whose lazy chunk vanished after a deploy reloads once', async ({ app, page }) => {
    await app.ready();
    const navigations: string[] = [];
    page.on('framenavigated', (f) => f === page.mainFrame() && navigations.push(f.url()));
    await page.evaluate(() => window.dispatchEvent(new Event('vite:preloadError')));
    await expect.poll(() => navigations.length).toBe(1);
    // Immediate repeat: guarded, no reload loop.
    await page.waitForLoadState('load');
    await page.evaluate(() => window.dispatchEvent(new Event('vite:preloadError')));
    await page.waitForTimeout(500);
    expect(navigations.length).toBe(1);
  });
});
