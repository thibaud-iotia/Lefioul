import { test, expect } from './fixtures/app';
import type { Page } from '@playwright/test';

const TILE = /data\.geopf\.fr\/wmts/;

/** Counts base-map tile requests from now on. */
function countTiles(page: Page) {
  const counter = { n: 0 };
  page.on('request', (r) => {
    if (TILE.test(r.url())) counter.n += 1;
  });
  return counter;
}

/** Waits until every tile of the map tab is in the DOM and loaded (`networkidle` resolves at once once reached). */
async function mapTilesSettled(page: Page) {
  const screen = page.getByTestId('map-screen');
  await expect(screen.locator('.tiles-crisp .leaflet-tile-loaded').first()).toBeAttached();
  await expect(screen.locator('.leaflet-tile:not(.leaflet-tile-loaded)')).toHaveCount(0);
}

async function mapCenter(page: Page) {
  const box = (await page.getByTestId('map-screen').getByTestId('map').boundingBox())!;
  // Upper half: clear of the bottom sheet, below the filter bar.
  return { x: box.x + box.width / 2, y: box.y + box.height * 0.4 };
}

test.describe('Carte · chargement des tuiles', () => {
  test.beforeEach(async ({ app, page }) => {
    await app.ready();
    await app.tab('Carte').click();
    await mapTilesSettled(page);
  });

  test('tiles keep loading while the finger is still dragging (not only on release)', async ({ page }) => {
    const tiles = countTiles(page);
    const { x, y } = await mapCenter(page);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 250, y - 250, { steps: 12 });
    // Finger still down: Leaflet's mobile default (updateWhenIdle) would wait for the release.
    await expect.poll(() => tiles.n, { timeout: 2000 }).toBeGreaterThan(0);
    await page.mouse.up();
  });

  test('retina screens get a cheap low-res underlay that also prefetches around the viewport', async ({ page }) => {
    const layers = page.getByTestId('map-screen').locator('.leaflet-tile-pane .leaflet-layer');
    await expect(layers).toHaveCount(2);

    const underlay = page.getByTestId('map-screen').locator('.tiles-underlay img');
    const crisp = page.getByTestId('map-screen').locator('.tiles-crisp img');
    await expect(underlay.first()).toBeAttached();
    await expect(crisp.first()).toBeAttached();
    // Underlay = 256 px CSS tiles (¼ of the requests); crisp layer = 128 px CSS tiles at zoom + 1.
    expect(await underlay.first().evaluate((i) => (i as HTMLElement).style.width)).toBe('256px');
    expect(await crisp.first().evaluate((i) => (i as HTMLElement).style.width)).toBe('128px');
    // Underlay sits below the crisp layer.
    const z = await layers.evaluateAll((els) => els.map((e) => ({ under: e.classList.contains('tiles-underlay'), z: Number((e as HTMLElement).style.zIndex) })));
    expect(z.find((l) => l.under)!.z).toBeLessThan(z.find((l) => !l.under)!.z);

    // Prefetch: some underlay tiles lie entirely outside the visible map, ready before a pan reveals them.
    const offscreen = await page.getByTestId('map-screen').getByTestId('map').evaluate((host) => {
      const view = host.getBoundingClientRect();
      return Array.from(host.querySelectorAll('.tiles-underlay img')).filter((img) => {
        const r = img.getBoundingClientRect();
        return r.right <= view.left || r.left >= view.right || r.bottom <= view.top || r.top >= view.bottom;
      }).length;
    });
    expect(offscreen).toBeGreaterThan(0);
  });
});

test.describe('Carte · données mobiles', () => {
  test('first opening of the map stays within a tile budget', async ({ page, app }) => {
    await app.ready();
    // Home preview fully loaded first, so its tiles aren't counted.
    const preview = page.getByTestId('home-screen').getByTestId('map');
    await expect(preview.locator('.leaflet-tile-loaded').first()).toBeAttached();
    await expect(preview.locator('.leaflet-tile:not(.leaflet-tile-loaded)')).toHaveCount(0);
    const tiles = countTiles(page);
    await app.tab('Carte').click();
    await mapTilesSettled(page);
    console.log(`[tile budget] ${test.info().project.name}: ${tiles.n} tile requests`);
    expect(tiles.n).toBeGreaterThan(0);
    // Phone screen: crisp retina grid (~24-32 tiles) + low-res underlay with its prefetch ring (~20).
    // Tiles the home preview already fetched may come from the memory cache (Chromium), hence an upper bound only.
    expect(tiles.n, 'tile requests to open the map').toBeLessThanOrEqual(60);
  });
});

test.describe('Static map previews', () => {
  test('home preview loads only the crisp layer: no underlay, no prefetch', async ({ app, page }) => {
    await app.ready();
    const preview = page.getByTestId('home-screen').getByTestId('map');
    await expect(preview.locator('.leaflet-tile-loaded').first()).toBeAttached();
    await expect(preview.locator('.leaflet-layer')).toHaveCount(1);
    await expect(preview.locator('.tiles-underlay')).toHaveCount(0);
  });
});
