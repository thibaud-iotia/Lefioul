import { test, expect } from './fixtures/app';
import type { Page, Request } from '@playwright/test';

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
async function mapTilesSettled(page: Page, timeout?: number) {
  const screen = page.getByTestId('map-screen');
  await expect(screen.locator('.tiles-crisp .leaflet-tile-loaded').first()).toBeAttached({ timeout });
  await expect(screen.locator('.leaflet-tile:not(.leaflet-tile-loaded)')).toHaveCount(0, { timeout });
}

/**
 * Turns off the home screen's preload of the map tiles by emulating Data Saver
 * (`navigator.connection.saveData`), for tests that measure a cold opening of the map tab.
 */
async function disableTilePreload(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'connection', { configurable: true, get: () => ({ saveData: true }) });
  });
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

/** Map tab tiles answered after `ms`, as a slow mobile link would: records request order and concurrency. */
async function slowTiles(page: Page, ms: number) {
  const log = { urls: [] as string[], pending: 0, maxPending: 0 };
  const seen = new Set<string>();
  await page.route(TILE, async (route) => {
    const url = route.request().url();
    // Tiles already loaded (home preview) skip the queue, like real cache hits: not counted.
    const fresh = !seen.has(url);
    seen.add(url);
    if (fresh) {
      log.urls.push(url);
      log.pending += 1;
      log.maxPending = Math.max(log.maxPending, log.pending);
    }
    await new Promise((r) => setTimeout(r, ms));
    if (fresh) log.pending -= 1;
    await route
      .fulfill({ body: PNG_1x1, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } })
      .catch(() => undefined);
  });
  return log;
}

const PNG_1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const zoomOf = (url: string) => Number(new URL(url).searchParams.get('TILEMATRIX'));

test.describe('Carte · file de téléchargement des tuiles', () => {
  test.beforeEach(async ({ app, page }) => {
    await disableTilePreload(page);
    await app.ready();
    const preview = page.getByTestId('home-screen').getByTestId('map');
    await expect(preview.locator('.leaflet-tile:not(.leaflet-tile-loaded)')).toHaveCount(0);
  });

  test('on a slow link, tiles go by priority: low-res on screen, crisp on screen, then the prefetch ring', async ({ page, app }) => {
    const log = await slowTiles(page, 500);
    await app.tab('Carte').click();
    await mapTilesSettled(page);
    // Map tab at zoom 14: underlay tiles are TILEMATRIX=14, crisp retina tiles TILEMATRIX=15.
    const zooms = log.urls.map(zoomOf);
    expect(zooms.slice(0, 4)).toEqual([14, 14, 14, 14]);
    // Stock Leaflet requests the whole underlay (prefetch ring included) before any crisp tile;
    // the queue sends the on-screen crisp tiles before the off-screen ring.
    expect(zooms.lastIndexOf(14), 'last underlay request').toBeGreaterThan(zooms.indexOf(15));
  });

  test('a handful of downloads at a time instead of the whole screen at once', async ({ page, app }) => {
    // 500 ms per tile: neither fast nor slow for the adaptive limit, which stays at its minimum (6).
    const log = await slowTiles(page, 500);
    await app.tab('Carte').click();
    await mapTilesSettled(page);
    expect(log.urls.length).toBeGreaterThan(12);
    expect(log.maxPending).toBeGreaterThan(1);
    expect(log.maxPending, 'tile downloads in flight at once').toBeLessThanOrEqual(6);
  });
});

test.describe('Carte · dézoom rapide', () => {
  /**
   * Tile downloads answered after `ms`, recording which ones finished and which the page cancelled.
   * A URL already served answers at once and isn't recorded: a real browser reads it from its HTTP
   * cache (Playwright routing turns that cache off). So do <img> requests: the map's queue fetches
   * tiles, and only points an image straight at a URL it has already loaded.
   */
  async function trackTiles(page: Page, ms: number) {
    const log = { finished: [] as string[], cancelled: [] as string[] };
    const served = new Set<string>();
    const downloads = new WeakSet<Request>();
    await page.route(TILE, async (route) => {
      const url = route.request().url();
      if (!served.has(url) && route.request().resourceType() !== 'image') {
        downloads.add(route.request());
        await new Promise((r) => setTimeout(r, ms));
      }
      served.add(url);
      await route.fulfill({ body: PNG_1x1, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } }).catch(() => undefined);
    });
    page.on('requestfinished', (r) => downloads.has(r) && log.finished.push(r.url()));
    page.on('requestfailed', (r) => downloads.has(r) && log.cancelled.push(r.url()));
    return log;
  }

  test.beforeEach(async ({ app, page }) => {
    await disableTilePreload(page);
    await app.ready();
    await app.tab('Carte').click();
    await mapTilesSettled(page);
  });

  test('tiles of the levels the map leaves are cancelled, not downloaded to the end (iOS kept them all)', async ({ page }) => {
    // Slow tiles: none of a level arrives before the next zoom step (~350 ms).
    const log = await trackTiles(page, 1000);
    const host = page.getByTestId('map-screen').getByTestId('map');
    await host.focus();
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Minus'); // zoom 14 → 10, one animated step at a time
      // Leaflet ignores a zoom key during the zoom animation: wait for its end.
      const pane = host.locator('.leaflet-map-pane');
      await expect(pane).toHaveClass(/leaflet-zoom-anim/, { timeout: 1000 }).catch(() => undefined);
      await expect(pane).not.toHaveClass(/leaflet-zoom-anim/);
      await page.waitForTimeout(100);
    }
    await mapTilesSettled(page, 30_000);
    // Zooming out, the final level is the lowest: underlay at TILEMATRIX z, crisp retina tiles at z + 1.
    const finalZoom = Math.min(...log.finished.map(zoomOf));
    const final = new Set([finalZoom, finalZoom + 1]);
    expect(finalZoom, 'final zoom').toBeLessThanOrEqual(11);
    expect(log.cancelled.length, 'tile downloads cancelled').toBeGreaterThan(0);
    expect(log.finished.filter((u) => !final.has(zoomOf(u))), 'tiles of left levels downloaded to the end').toEqual([]);
  });

  test('a fast pinch out ends with the whole map loaded at the new zoom', async ({ page }, info) => {
    test.skip(info.project.name !== 'android-chromium', 'pinch gestures need Chromium (CDP)');
    const log = await trackTiles(page, 300);
    const box = (await page.getByTestId('map-screen').getByTestId('map').boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.synthesizePinchGesture', {
      x: box.x + box.width / 2,
      y: box.y + box.height * 0.4,
      scaleFactor: 0.3, // 14 → 12 (CDP ignores smaller factors)
      relativeSpeed: 2500,
      gestureSourceType: 'touch',
    });
    await mapTilesSettled(page, 20_000);
    expect(log.finished.length).toBeGreaterThan(0);
    // Nothing starts while the fingers move: no download for a level the pinch only crossed.
    expect(log.cancelled, 'downloads started then stopped during the pinch').toEqual([]);
    expect(log.finished.length, 'tile downloads for the pinch').toBeLessThanOrEqual(60);
  });
});

test.describe('Carte · données mobiles', () => {
  test('first opening of the map stays within a tile budget', async ({ page, app }) => {
    await disableTilePreload(page);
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

test.describe('Carte · zones pas encore chargées', () => {
  test('show the map paper colour, not the striped placeholder', async ({ app, page }) => {
    await app.ready();
    await app.tab('Carte').click();
    const host = page.getByTestId('map-screen').getByTestId('map');
    await expect(host).toHaveClass(/leaflet-container/);
    const style = await host.evaluate((el) => {
      const probe = document.createElement('div');
      probe.style.background = 'var(--map-paper)';
      document.body.appendChild(probe);
      const paper = getComputedStyle(probe).backgroundColor;
      probe.remove();
      const cs = getComputedStyle(el);
      return { image: cs.backgroundImage, color: cs.backgroundColor, paper };
    });
    expect(style.image).toBe('none');
    expect(style.color).toBe(style.paper);
    expect(style.paper).not.toBe('rgba(0, 0, 0, 0)');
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

test.describe('Carte · préchargement depuis l’accueil', () => {
  /** Tile URLs requested while on the home screen, each answered after 60 ms (a fast link). */
  async function recordHomeTiles(page: Page) {
    const log = { home: new Set<string>(), onHome: true, last: Date.now() };
    await page.route(TILE, async (route) => {
      if (log.onHome) {
        log.home.add(route.request().url());
        log.last = Date.now();
      }
      await new Promise((r) => setTimeout(r, 60));
      await route.fulfill({ body: PNG_1x1, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } }).catch(() => undefined);
    });
    return log;
  }

  /** Stays on home past the preload's idle deadline, until no tile was requested for a while. */
  async function settleOnHome(log: { last: number }) {
    const since = Date.now();
    await expect
      .poll(() => Date.now() - since >= 5000 && Date.now() - log.last >= 1500, { timeout: 20_000, intervals: [250] })
      .toBe(true);
  }

  /** URLs of the map tab's tiles that intersect the visible map (prefetch ring excluded). */
  async function visibleMapTiles(page: Page) {
    return page.getByTestId('map-screen').getByTestId('map').evaluate((host) => {
      const view = host.getBoundingClientRect();
      return Array.from(host.querySelectorAll('img.leaflet-tile'))
        .filter((img) => {
          const r = img.getBoundingClientRect();
          return r.right > view.left && r.left < view.right && r.bottom > view.top && r.top < view.bottom;
        })
        .map((img) => img.getAttribute('src')!);
    });
  }

  test('home fetches the map tab tiles once idle: every visible tile of the map was already loaded', async ({ page, app }) => {
    const log = await recordHomeTiles(page);
    await app.ready();
    await settleOnHome(log);
    log.onHome = false;
    await app.tab('Carte').click();
    await mapTilesSettled(page);
    const visible = await visibleMapTiles(page);
    // Low-res (zoom 14) and crisp retina (zoom 15) layers alike.
    expect(new Set(visible.map(zoomOf))).toEqual(new Set([14, 15]));
    expect(visible.filter((url) => !log.home.has(url)), 'visible map tiles not preloaded').toEqual([]);
  });

  test('Data Saver: home loads its preview only, not the map tab tiles', async ({ page, app }) => {
    await disableTilePreload(page);
    const log = await recordHomeTiles(page);
    await app.ready();
    await settleOnHome(log);
    log.onHome = false;
    await app.tab('Carte').click();
    await mapTilesSettled(page);
    const missing = (await visibleMapTiles(page)).filter((url) => !log.home.has(url));
    expect(missing.length).toBeGreaterThan(0);
  });
});
