import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useServices } from '../../app/ServicesContext';
import type { Coordinates } from '../../domain/geo';
import type { GeocodingResult } from '../../ports';

export interface UserLocation {
  readonly position: Coordinates;
  readonly label: string;
  readonly source: 'gps' | 'address';
}

interface LocationState {
  readonly location: UserLocation | null;
  readonly locating: boolean;
  readonly error: string | null;
}

interface LocationActions {
  locate(): Promise<boolean>;
  setAddress(result: GeocodingResult): void;
}

const STORAGE_KEY = 'location';
const LocationStateContext = createContext<LocationState | null>(null);
const LocationActionsContext = createContext<LocationActions | null>(null);

export function LocationProvider({ children }: { children: ReactNode }) {
  const { geolocation, store } = useServices();
  const [state, setState] = useState<LocationState>(() => ({
    location: store.get<UserLocation>(STORAGE_KEY) ?? null,
    locating: false,
    error: null,
  }));

  const commit = useCallback(
    (location: UserLocation) => {
      store.set(STORAGE_KEY, location);
      setState({ location, locating: false, error: null });
    },
    [store],
  );

  const locate = useCallback(async () => {
    setState((s) => ({ ...s, locating: true, error: null }));
    try {
      const position = await geolocation.getCurrentPosition();
      commit({ position, label: 'Ma position', source: 'gps' });
      return true;
    } catch (e) {
      setState((s) => ({ ...s, locating: false, error: e instanceof Error ? e.message : 'Position indisponible' }));
      return false;
    }
  }, [geolocation, commit]);

  const setAddress = useCallback(
    (r: GeocodingResult) => commit({ position: r.position, label: r.label, source: 'address' }),
    [commit],
  );

  const actions = useMemo(() => ({ locate, setAddress }), [locate, setAddress]);

  return (
    <LocationActionsContext.Provider value={actions}>
      <LocationStateContext.Provider value={state}>{children}</LocationStateContext.Provider>
    </LocationActionsContext.Provider>
  );
}

export function useLocationState(): LocationState {
  const ctx = useContext(LocationStateContext);
  if (!ctx) throw new Error('useLocationState must be used inside <LocationProvider>');
  return ctx;
}

export function useLocationActions(): LocationActions {
  const ctx = useContext(LocationActionsContext);
  if (!ctx) throw new Error('useLocationActions must be used inside <LocationProvider>');
  return ctx;
}
