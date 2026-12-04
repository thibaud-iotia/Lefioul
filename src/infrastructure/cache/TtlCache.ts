import type { KeyValueStore } from '../../ports';

interface Entry<T> {
  readonly value: T;
  readonly storedAt: number;
}

/**
 * Two-level cache: in-memory Map (fast path) backed by a persistent KeyValueStore
 * (survives reloads — instant cold start of the home-screen web app).
 * Bounded size with LRU eviction on the memory level.
 */
export class TtlCache<T> {
  private readonly memory = new Map<string, Entry<T>>();

  constructor(
    private readonly ttlMs: number,
    private readonly store?: KeyValueStore,
    private readonly namespace = 'cache',
    private readonly maxEntries = 20,
    private readonly now: () => number = Date.now,
  ) {}

  /** Returns the value if still fresh. */
  get(key: string): T | undefined {
    const entry = this.read(key);
    if (!entry) return undefined;
    return this.now() - entry.storedAt <= this.ttlMs ? entry.value : undefined;
  }

  /** Returns the value even if expired (for stale-while-revalidate / offline fallback). */
  getStale(key: string): T | undefined {
    return this.read(key)?.value;
  }

  set(key: string, value: T): void {
    const entry: Entry<T> = { value, storedAt: this.now() };
    this.memory.delete(key);
    this.memory.set(key, entry);
    if (this.memory.size > this.maxEntries) {
      const oldest = this.memory.keys().next().value;
      if (oldest !== undefined) this.memory.delete(oldest);
    }
    this.store?.set(this.storageKey(key), entry);
  }

  private read(key: string): Entry<T> | undefined {
    const hit = this.memory.get(key);
    if (hit) {
      // refresh LRU position
      this.memory.delete(key);
      this.memory.set(key, hit);
      return hit;
    }
    const persisted = this.store?.get<Entry<T>>(this.storageKey(key));
    if (persisted) this.memory.set(key, persisted);
    return persisted;
  }

  private storageKey(key: string) {
    return `${this.namespace}:${key}`;
  }
}
