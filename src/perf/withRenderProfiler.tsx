import { Profiler, type ComponentType, type ProfilerOnRenderCallback } from 'react';
import { isProfilingEnabled, renderTracker } from './renderTracker';

const onRender: ProfilerOnRenderCallback = (id, phase, actualDuration) => {
  renderTracker.record(id, phase, actualDuration);
};

/**
 * HOC: wraps a component in <React.Profiler> and records every commit
 * (count, mount/update, duration) in the renderTracker.
 * Zero cost in production: returns the component untouched.
 */
export function withRenderProfiler<P extends object>(Component: ComponentType<P>, id?: string): ComponentType<P> {
  if (!isProfilingEnabled()) return Component;
  const profilerId = id ?? Component.displayName ?? Component.name ?? 'Anonymous';

  function Profiled(props: P) {
    return (
      <Profiler id={profilerId} onRender={onRender}>
        <Component {...props} />
      </Profiler>
    );
  }
  Profiled.displayName = `withRenderProfiler(${profilerId})`;
  return Profiled;
}
