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
import { test, expect, type Page, type Route } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mockNetwork, AppPage } from '../e2e/fixtures/app';

const TILE_DIR = fileURLToPath(new URL('./tiles/', import.meta.url));
const TILES = readdirSync(TILE_DIR)
  .filter((f) => f.endsWith('.png'))
  .map((f) => readFileSync(join(TILE_DIR, f)));

interface NetProfile {
  name: string;
  /** Link throughput, bytes per ms. */
  bytesPerMs: number;
  /** Server latency range (ms) before the first byte; measured on data.geopf.fr: ~80-450 ms. */
  ttfb: [number, number];
}
const PROFILES: Record<string, NetProfile> = {
  wifi: { name: 'Wi-Fi fibre 100 Mbit/s', bytesPerMs: (100e6 / 8) / 1000, ttfb: [60, 300] },
  '5g': { name: '5G 50 Mbit/s', bytesPerMs: (50e6 / 8) / 1000, ttfb: [70, 350] },
  '4g': { name: '4G 15 Mbit/s', bytesPerMs: (15e6 / 8) / 1000, ttfb: [80, 400] },
  slow: { name: '4G faible 4 Mbit/s', bytesPerMs: (4e6 / 8) / 1000, ttfb: [120, 500] },
};

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Processor-sharing link: every transfer past its server latency gets an equal share of the
 * bandwidth. A URL served once is then a cache hit (Playwright routing disables the HTTP cache,
 * a real browser would answer from it).
 */
class SimulatedLink {
  private active: Transfer[] = [];
  private pending = new Map<string, Transfer>();
  private last = performance.now();
  private timer: NodeJS.Timeout | undefined;
  private served = new Set<string>();
  requests = 0;
  cacheHits = 0;
  cancels = 0;
  bytes = 0;

  constructor(private profile: NetProfile) {}

  get busy() {
    return this.pending.size > 0;
  }

  async handle(route: Route) {
    const url = route.request().url();
    const body = TILES[hash(url) % TILES.length]!;
    const respond = () =>
      route.fulfill({ body, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } }).catch(() => undefined);
    if (this.served.has(url)) {
      this.cacheHits += 1;
      setTimeout(respond, 8);
      return;
    }
    this.requests += 1;
    const transfer: Transfer = { remaining: body.length, cancelled: false, done: () => undefined };
    this.pending.set(url, transfer);
    const [lo, hi] = this.profile.ttfb;
    await new Promise((r) => setTimeout(r, lo + ((hash(url + 'ttfb') % 1000) / 1000) * (hi - lo)));
    if (!transfer.cancelled) {
      await new Promise<void>((done) => {
        transfer.done = done;
        this.advance();
        this.active.push(transfer);
        this.schedule();
      });
    }
    this.pending.delete(url);
    this.bytes += body.length - Math.max(0, transfer.remaining);
    if (transfer.cancelled) return;
    this.served.add(url);
    await respond();
  }

  /** The page dropped the request (Leaflet pruned a loading tile): its stream stops using the link. */
  cancel(url: string) {
    const transfer = this.pending.get(url);
    if (!transfer || transfer.cancelled) return;
    this.cancels += 1;
    this.advance();
    transfer.cancelled = true;
    if (this.active.includes(transfer)) {
      this.active = this.active.filter((t) => t !== transfer);
      transfer.done();
    }
    this.schedule();
  }

  private advance() {
    const now = performance.now();
    const share = this.active.length ? ((now - this.last) * this.profile.bytesPerMs) / this.active.length : 0;
    this.last = now;
    for (const t of this.active) t.remaining -= share;
    const finished = this.active.filter((t) => t.remaining <= 0.5);
    this.active = this.active.filter((t) => t.remaining > 0.5);
    for (const t of finished) t.done();
  }

  private schedule() {
    clearTimeout(this.timer);
    if (!this.active.length) return;
    const min = Math.min(...this.active.map((t) => t.remaining));
    const wait = (min * this.active.length) / this.profile.bytesPerMs;
    this.timer = setTimeout(() => {
      this.advance();
      this.schedule();
    }, Math.max(1, wait));
  }
}

interface Transfer {
  remaining: number;
  cancelled: boolean;
  done: () => void;
}

/** In-page sampler: every frame, classifies a grid of points of the visible map. */
function startSampler(page: Page) {
  return page.evaluate(() => {
    const host = document.querySelector('[data-testid="map-screen"] [data-testid="map"]') as HTMLElement;
    const w = window as unknown as { __cov: { t: number; blank: number; low: number }[]; __covStop: boolean };
    w.__cov = [];
    w.__covStop = false;
    const NX = 16;
    const NY = 24;
    const frame = () => {
      if (w.__covStop) return;
      const view = host.getBoundingClientRect();
      const top = document.querySelector('.map-screen__top')!.getBoundingClientRect().bottom;
      const sheet = document.querySelector('.sheet');
      const bottom = sheet ? sheet.getBoundingClientRect().top : view.bottom;
      const crisp: DOMRect[] = [];
      const low: DOMRect[] = [];
      host.querySelectorAll<HTMLImageElement>('img.leaflet-tile-loaded').forEach((img) => {
        if (Number(img.style.opacity || '1') < 0.5) return;
        const layer = img.closest('.leaflet-layer');
        (layer?.classList.contains('tiles-crisp') ? crisp : low).push(img.getBoundingClientRect());
      });
      let blank = 0;
      let lowOnly = 0;
      for (let i = 0; i < NX; i++) {
        for (let j = 0; j < NY; j++) {
          const x = view.left + ((i + 0.5) * view.width) / NX;
          const y = top + ((j + 0.5) * (bottom - top)) / NY;
          const hit = (r: DOMRect) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;
          if (crisp.some(hit)) continue;
          if (low.some(hit)) lowOnly += 1;
          else blank += 1;
        }
      }
      w.__cov.push({ t: performance.now(), blank: blank / (NX * NY), low: lowOnly / (NX * NY) });
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

async function stopSampler(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as { __cov: { t: number; blank: number; low: number }[]; __covStop: boolean };
    w.__covStop = true;
    return w.__cov;
  });
}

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

/** Area-time integrals over a sample window, in "% of the map × seconds". */
function integrate(samples: { t: number; blank: number; low: number }[]) {
  const t0 = samples[0]?.t ?? 0;
  const covered = samples.find((s) => s.blank === 0);
  const crisp = samples.find((s) => s.blank === 0 && s.low === 0);
  let blank = 0;
  let low = 0;
  let peak = 0;
  for (let i = 1; i < samples.length; i++) {
    const dt = (samples[i]!.t - samples[i - 1]!.t) / 1000;
    blank += samples[i - 1]!.blank * dt * 100;
    low += samples[i - 1]!.low * dt * 100;
    peak = Math.max(peak, samples[i]!.blank);
  }
  return {
    blank,
    low,
    peak: peak * 100,
    coveredMs: covered ? Math.round(covered.t - t0) : -1,
    crispMs: crisp ? Math.round(crisp.t - t0) : -1,
  };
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
        if (/data\.geopf\.fr\/wmts/.test(r.url())) link.cancel(r.url());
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
