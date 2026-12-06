import type { TileFetcher } from '../features/map/tiles';

export interface FakeDownload {
  url: string;
  signal: AbortSignal;
  /** Answered, failed or aborted. */
  settled: boolean;
  /** The bytes arrive. */
  answer(): void;
  /** The transfer fails (network error, HTTP error). */
  fail(): void;
}

/** Stand-in for the network behind `TileScheduler`: every download waits until the test answers it. */
export class FakeTileNetwork {
  readonly downloads: FakeDownload[] = [];

  readonly fetch: TileFetcher = (url, signal) =>
    new Promise<Blob>((resolve, reject) => {
      const download: FakeDownload = {
        url,
        signal,
        settled: false,
        answer: () => {
          if (download.settled) return;
          download.settled = true;
          resolve(new Blob([url], { type: 'image/png' }));
        },
        fail: () => {
          if (download.settled) return;
          download.settled = true;
          reject(new TypeError('Failed to fetch'));
        },
      };
      signal.addEventListener('abort', () => {
        if (download.settled) return;
        download.settled = true;
        reject(new DOMException('The operation was aborted.', 'AbortError'));
      });
      this.downloads.push(download);
    });

  /** URLs downloaded, in request order. */
  get urls() {
    return this.downloads.map((d) => d.url);
  }

  /** Transfers still running. */
  get pending() {
    return this.downloads.filter((d) => !d.settled);
  }

  /** Transfers stopped by the page. */
  get aborted() {
    return this.downloads.filter((d) => d.signal.aborted);
  }

  /** The running transfer for `url`. */
  find(url: string) {
    const download = this.pending.find((d) => d.url === url);
    if (!download) throw new Error(`no download running for ${url}`);
    return download;
  }
}
