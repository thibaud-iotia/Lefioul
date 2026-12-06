/**
 * Map zoom-out benchmark (opt-in, see mapPan.bench.ts for the link model). Opens the map tab,
 * waits until it is fully loaded, then zooms out fast with real pinch gestures (CDP), as a thumb
 * flicking the map out to see the whole region, and samples the visible map every frame.
 *
 *   npm run bench:map -- mapZoom              this benchmark only
 *   BENCH_NET=wifi,5g,4g,slow                 link profiles (default: all)
 *   BENCH_RUNS=3                              runs per profile (default: 2)
 *   BENCH_ENGINE=webkit,chromium              how aborted tile downloads behave (default: both):
 *                                             WebKit (iOS) finishes an abandoned <img> download
 *
 * Per run: finalZoom, coveredMs / sharpMs (from the end of the gesture until no blank / fully
 * crisp), blank and blurry (% of the map × seconds after the gesture), requests during and after
 * the gesture, `stale` (requests for zoom levels the map only passed through), cancels, kB.
 */
import { test, expect } from '@playwright/test';
import { mockNetwork, AppPage } from '../e2e/fixtures/app';
import { PROFILES, SimulatedLink, integrate, startSampler, stopSampler } from './lib';

const selected = process.env.BENCH_NET ? process.env.BENCH_NET.split(',') : Object.keys(PROFILES);
const RUNS = Number(process.env.BENCH_RUNS ?? 2);
const ENGINES = (process.env.BENCH_ENGINE ?? 'webkit,chromium').split(',');
const zoomOf = (url: string) => Number(new URL(url).searchParams.get('TILEMATRIX'));

test.use({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });

for (const key of selected) {
  const profile = PROFILES[key]!;
  for (const engine of ENGINES)
  for (let run = 1; run <= RUNS; run++) {
    test(`map zoom-out · ${profile.name} · ${engine} · run ${run}`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.addInitScript(() => {
        // No home preload: the run starts from the map tab's own first screen.
        Object.defineProperty(Navigator.prototype, 'connection', { configurable: true, get: () => ({ saveData: true }) });
      });
      await mockNetwork(page);
      const link = new SimulatedLink(profile, { imageCancels: engine !== 'webkit' });
      await page.route(/data\.geopf\.fr\/wmts/, (r) => link.handle(r));
      page.on('requestfailed', (r) => {
        if (/data\.geopf\.fr\/wmts/.test(r.url())) link.cancel(r);
      });
      const app = new AppPage(page);
      await app.ready();
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 2 });

      await app.tab('Carte').click();
      const screen = page.getByTestId('map-screen');
      await expect(screen.locator('.tiles-crisp .leaflet-tile-loaded').first()).toBeAttached({ timeout: 30_000 });
      const idleSince = { t: Date.now() };
      await expect
        .poll(() => {
          if (link.busy) idleSince.t = Date.now();
          return Date.now() - idleSince.t;
        }, { timeout: 30_000, intervals: [50] })
        .toBeGreaterThan(400);

      const box = (await screen.getByTestId('map').boundingBox())!;
      const before = { requests: link.requests, bytes: link.bytes, cancels: link.cancels, urls: link.log.length };
      // Three quick pinches out (×0.3 each, ~5 zoom levels), the fingers moving fast. Each one
      // waits for the previous one's snap animation (Leaflet ignores a pinch that starts during it).
      for (let i = 0; i < 3; i++) {
        if (i) await page.waitForTimeout(300);
        await cdp.send('Input.synthesizePinchGesture', {
          x: box.x + box.width / 2,
          y: box.y + box.height * 0.4,
          scaleFactor: 0.3,
          relativeSpeed: 2500,
          gestureSourceType: 'touch',
        });
      }
      const afterGesture = { requests: link.requests };
      await startSampler(page);
      const sharp = await page
        .waitForFunction(() => {
          const s = (window as unknown as { __cov: { blank: number; low: number }[] }).__cov;
          const last = s[s.length - 1];
          return s.length > 5 && last && last.blank === 0 && last.low === 0;
        }, undefined, { timeout: 20_000 })
        .then(() => true, () => false);
      const zoom = integrate(await stopSampler(page));

      const zoomUrls = link.log.slice(before.urls);
      // Tiles show downloaded bytes (blob: URLs): the last requests tell the final level (crisp = zoom + 1).
      const finalZoom = Math.max(...zoomUrls.slice(-8).map(zoomOf)) - 1;
      if (!sharp) {
        const diag = await screen.getByTestId('map').evaluate((host) => {
          const view = host.getBoundingClientRect();
          const imgs = Array.from(host.querySelectorAll<HTMLImageElement>('img.leaflet-tile'));
          const vis = imgs.filter((img) => {
            const r = img.getBoundingClientRect();
            return r.right > view.left && r.left < view.right && r.bottom > view.top && r.top < view.bottom;
          });
          return {
            imgs: imgs.length,
            visible: vis.length,
            visibleUnloaded: vis.filter((i) => !i.classList.contains('leaflet-tile-loaded')).length,
            visibleFaded: vis.filter((i) => Number(i.style.opacity || '1') < 0.5).length,
            visibleNoSrc: vis.filter((i) => !i.getAttribute('src')).length,
            levels: Array.from(host.querySelectorAll<HTMLElement>('.leaflet-tile-container')).map((c) => `${c.closest('.leaflet-layer')!.className.match(/tiles-\w+/)![0]}:${c.style.zIndex}:${c.children.length}`),
          };
        });
        console.log('[diag]', JSON.stringify({ ...diag, linkBusy: link.busy }));
      }
      const finalLevels = new Set([finalZoom, finalZoom + 1]);
      const row = {
        profile: profile.name,
        engine,
        run,
        finalZoom,
        sharp,
        coveredMs: zoom.coveredMs,
        sharpMs: zoom.crispMs,
        blank: +zoom.blank.toFixed(1),
        blurry: +zoom.low.toFixed(1),
        reqDuring: afterGesture.requests - before.requests,
        reqAfter: link.requests - afterGesture.requests,
        stale: zoomUrls.filter((u) => !finalLevels.has(zoomOf(u))).length,
        cancels: link.cancels - before.cancels,
        kB: Math.round((link.bytes - before.bytes) / 1024),
      };
      console.log('[bench]', JSON.stringify(row));
    });
  }
}
