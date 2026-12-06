/**
 * Shared pieces of the map benchmarks: real Plan IGN tiles (tiles/, © IGN, Etalab 2.0) served
 * through a shared-bandwidth link model, and an in-page sampler of blank / blurry map area.
 */
import type { Page, Request, Route } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TILE_DIR = fileURLToPath(new URL('./tiles/', import.meta.url));
const TILES = readdirSync(TILE_DIR)
  .filter((f) => f.endsWith('.png'))
  .map((f) => readFileSync(join(TILE_DIR, f)));

export interface NetProfile {
  name: string;
  /** Link throughput, bytes per ms. */
  bytesPerMs: number;
  /** Server latency range (ms) before the first byte; measured on data.geopf.fr: ~80-450 ms. */
  ttfb: [number, number];
}
export const PROFILES: Record<string, NetProfile> = {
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
export class SimulatedLink {
  private active: Transfer[] = [];
  /** By request, not URL: both layers may fetch the same tile (underlay at zoom z = crisp at z - 1). */
  private pending = new Map<Request, Transfer>();
  private last = performance.now();
  private timer: NodeJS.Timeout | undefined;
  private served = new Set<string>();
  requests = 0;
  /** URLs that went to the network (cache hits excluded), in request order. */
  readonly log: string[] = [];
  cacheHits = 0;
  cancels = 0;
  bytes = 0;

  /**
   * `imageCancels: false` models WebKit (iOS Safari): an <img> whose src Leaflet swaps out keeps
   * downloading until the end, only a fetch() abort stops the transfer. Chromium stops both.
   */
  constructor(
    private profile: NetProfile,
    private options: { imageCancels?: boolean } = {},
  ) {}

  get busy() {
    return this.pending.size > 0;
  }

  async handle(route: Route) {
    const request = route.request();
    const url = request.url();
    const body = TILES[hash(url) % TILES.length]!;
    const respond = () =>
      route.fulfill({ body, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } }).catch(() => undefined);
    if (this.served.has(url)) {
      this.cacheHits += 1;
      setTimeout(respond, 8);
      return;
    }
    this.requests += 1;
    this.log.push(url);
    const transfer: Transfer = { remaining: body.length, cancelled: false, done: () => undefined };
    this.pending.set(request, transfer);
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
    this.pending.delete(request);
    this.bytes += body.length - Math.max(0, transfer.remaining);
    if (transfer.cancelled) return;
    this.served.add(url);
    await respond();
  }

  /** The page dropped the request (Leaflet pruned a loading tile): its stream stops using the link. */
  cancel(request: Request) {
    if (request.resourceType() === 'image' && this.options.imageCancels === false) return;
    const transfer = this.pending.get(request);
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
export function startSampler(page: Page) {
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

export async function stopSampler(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as { __cov: { t: number; blank: number; low: number }[]; __covStop: boolean };
    w.__covStop = true;
    return w.__cov;
  });
}

/** Area-time integrals over a sample window, in "% of the map × seconds". */
export function integrate(samples: { t: number; blank: number; low: number }[]) {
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
