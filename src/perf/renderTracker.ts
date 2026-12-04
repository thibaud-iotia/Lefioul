export interface RenderStat {
  count: number;
  mounts: number;
  updates: number;
  totalDuration: number;
  maxDuration: number;
}

type Stats = Record<string, RenderStat>;

/** Registry fed by withRenderProfiler. Exposed as window.__renderStats in dev for debugging. */
class RenderTracker {
  private stats: Stats = {};

  record(id: string, phase: 'mount' | 'update' | 'nested-update', duration: number) {
    const s = (this.stats[id] ??= { count: 0, mounts: 0, updates: 0, totalDuration: 0, maxDuration: 0 });
    s.count += 1;
    if (phase === 'mount') s.mounts += 1;
    else s.updates += 1;
    s.totalDuration += duration;
    s.maxDuration = Math.max(s.maxDuration, duration);
  }

  get(id: string): RenderStat {
    return this.stats[id] ?? { count: 0, mounts: 0, updates: 0, totalDuration: 0, maxDuration: 0 };
  }

  snapshot(): Stats {
    return structuredClone(this.stats);
  }

  reset() {
    this.stats = {};
  }
}

export const renderTracker = new RenderTracker();

export const isProfilingEnabled = (): boolean =>
  import.meta.env.DEV || import.meta.env.MODE === 'test';

if (typeof window !== 'undefined' && isProfilingEnabled()) {
  (window as unknown as { __renderStats: RenderTracker }).__renderStats = renderTracker;
}
