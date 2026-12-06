/**
 * Map tile benchmark (opt-in, not part of the e2e suite). Opens the map tab, then pans it, on an
 * iPhone-sized retina viewport under a simulated mobile link, and samples every frame how much of
 * the visible map (between the search bar and the bottom sheet) is blank (no tile) or blurry
 * (low-res underlay only). Real Plan IGN tiles (tiles/, © IGN, Etalab 2.0) go through a
 * shared-bandwidth model (HTTP/2 streams share the link evenly) with per-tile server latency
 * measured on data.geopf.fr.
 *
 *   npm run bench:map                         builds dist/, serves it, prints one line per run
 *   BENCH_URL=http://127.0.0.1:4180/ ...      measure a build served elsewhere (compare builds)
 *   BENCH_NET=wifi,5g,4g,slow                 link profiles (default: all)
 *   BENCH_RUNS=3                              runs per profile (default: 2)
 *   BENCH_HOME=cold,preload                   home screen modes (default: both)
 *
 * Home modes: the run waits on the home screen until the link is quiet, then opens the map tab.
 * `preload` lets home preload the map tiles (src/features/map/tilePreload.ts); `cold` turns that off
 * (emulated Data Saver), i.e. the map tab downloads its first screen itself.
 *
 * Per run: homeReq / homeKB (preview + preload), openCoveredMs / openSharpMs (first open until no
 * blank / fully crisp), openBlank, panBlank, panBlurry (% of the map × seconds), panPeakBlank (%),
 * requests and kB downloaded.
 */
import { test, expect, type Page } from '@playwright/test';
import { mockNetwork, AppPage } from '../e2e/fixtures/app';
import { PROFILES, SimulatedLink, integrate, startSampler, stopSampler } from './lib';

/** Drag with a real-time profile: `ms` long, finger released at the end (Leaflet inertia applies). */
async function drag(page: Page, from: { x: number; y: number }, dx: number, dy: number, ms: number) {
  const steps = Math.max(2, Math.round(ms / 16));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  const t0 = Date.now();
  for (let i = 1; i <= steps; i++) {
    const target = t0 + (i * ms) / steps;
    const wait = target - Date.now();
    if (wait > 0) await page.waitForTimeout(wait);
    await page.mouse.move(from.x + (dx * i) / steps, from.y + (dy * i) / steps);
  }
  await page.mouse.up();
}

const selected = process.env.BENCH_NET ? process.env.BENCH_NET.split(',') : Object.keys(PROFILES);
const RUNS = Number(process.env.BENCH_RUNS ?? 2);
const HOME_MODES = (process.env.BENCH_HOME ?? 'cold,preload').split(',');

test.use({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });

for (const key of selected) {
  const profile = PROFILES[key]!;
  for (const home of HOME_MODES)
  for (let run = 1; run <= RUNS; run++) {
    test(`map tiles · ${profile.name} · home ${home} · run ${run}`, async ({ page }) => {
      test.setTimeout(120_000);
      if (home === 'cold') {
        await page.addInitScript(() => {
          Object.defineProperty(Navigator.prototype, 'connection', { configurable: true, get: () => ({ saveData: true }) });
        });
      }
      await mockNetwork(page);
      // Every tile goes through the simulated link, the home preview and preload included.
      const link = new SimulatedLink(profile);
      await page.route(/data\.geopf\.fr\/wmts/, (r) => link.handle(r));
      page.on('requestfailed', (r) => {
        if (/data\.geopf\.fr\/wmts/.test(r.url())) link.cancel(r);
      });
      const app = new AppPage(page);
      await app.ready();
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 2 });

      // On home past the preload's idle deadline, until the link has been quiet for a while.
      const onHome = { since: Date.now(), quiet: Date.now() };
      await expect
        .poll(() => {
          if (link.busy) onHome.quiet = Date.now();
          return Date.now() - onHome.since >= 5000 && Date.now() - onHome.quiet >= 1500;
        }, { timeout: 60_000, intervals: [100] })
        .toBe(true);
      const atHome = { requests: link.requests, bytes: link.bytes };

      await app.tab('Carte').click();
      const box = (await page.getByTestId('map-screen').getByTestId('map').boundingBox())!;
      await startSampler(page);
      // First open: until the visible map is fully crisp.
      await page.waitForFunction(() => {
        const s = (window as unknown as { __cov: { blank: number; low: number }[] }).__cov;
        const last = s[s.length - 1];
        return s.length > 5 && last && last.blank === 0 && last.low === 0;
      }, undefined, { timeout: 30_000 });
      const open = integrate(await stopSampler(page));

      // Pans start once the first screen and its prefetch ring are fully downloaded.
      const idleSince = { t: Date.now() };
      await expect
        .poll(() => {
          if (link.busy) idleSince.t = Date.now();
          return Date.now() - idleSince.t;
        }, { timeout: 30_000, intervals: [50] })
        .toBeGreaterThan(400);
      const before = { requests: link.requests, bytes: link.bytes };
      await startSampler(page);
      const c = { x: box.x + box.width / 2, y: box.y + box.height * 0.4 };
      // A realistic browsing sequence: short pans, a fling, a return to a seen area, a slow long drag.
      await drag(page, c, -260, 0, 260);
      await page.waitForTimeout(900);
      await drag(page, c, 0, -320, 300);
      await page.waitForTimeout(900);
      await drag(page, c, 340, 120, 180); // fling
      await page.waitForTimeout(1400);
      await drag(page, c, -150, 260, 400); // back towards seen tiles
      await page.waitForTimeout(1000);
      await drag(page, { x: c.x + 120, y: c.y + 150 }, -240, -300, 1500); // slow, long
      await page.waitForTimeout(2500);
      const pans = integrate(await stopSampler(page));

      const row = {
        profile: profile.name,
        home,
        run,
        homeReq: atHome.requests,
        homeKB: Math.round(atHome.bytes / 1024),
        openCoveredMs: open.coveredMs,
        openSharpMs: open.crispMs,
        openBlank: +open.blank.toFixed(1),
        openReq: before.requests - atHome.requests,
        openKB: Math.round((before.bytes - atHome.bytes) / 1024),
        panBlank: +pans.blank.toFixed(1),
        panPeakBlank: +pans.peak.toFixed(0),
        panBlurry: +pans.low.toFixed(1),
        panReq: link.requests - before.requests,
        panKB: Math.round((link.bytes - before.bytes) / 1024),
        cacheHits: link.cacheHits,
        cancels: link.cancels,
      };
      console.log('[bench]', JSON.stringify(row));
    });
  }
}
