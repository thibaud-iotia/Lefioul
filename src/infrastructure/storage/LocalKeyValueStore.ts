import type { KeyValueStore } from '../../ports';

/** localStorage-backed store. Never throws (private mode, quota exceeded…). */
export class LocalKeyValueStore implements KeyValueStore {
  constructor(
    private readonly prefix = 'lefioul',
    private readonly storage: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
  ) {}

  get<T>(key: string): T | undefined {
    try {
      const raw = this.storage?.getItem(this.k(key));
      return raw ? (JSON.parse(raw) as T) : undefined;
    } catch {
      return undefined;
    }
  }

  set<T>(key: string, value: T): void {
    try {
      this.storage?.setItem(this.k(key), JSON.stringify(value));
    } catch {
      /* quota or private mode: cache is best-effort */
    }
  }

  remove(key: string): void {
    try {
      this.storage?.removeItem(this.k(key));
    } catch {
      /* ignore */
    }
  }

  private k(key: string) {
    return `${this.prefix}:${key}`;
  }
}

/** In-memory store for tests. */
export class MemoryKeyValueStore implements KeyValueStore {
  private readonly map = new Map<string, string>();
  get<T>(key: string): T | undefined {
    const raw = this.map.get(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  }
  set<T>(key: string, value: T): void {
    this.map.set(key, JSON.stringify(value));
  }
  remove(key: string): void {
    this.map.delete(key);
  }
}
