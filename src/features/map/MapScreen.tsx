import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Chip } from '../../ui/ds';
import { FuelChips } from '../../ui/station';
import { withRenderProfiler } from '../../perf/withRenderProfiler';
import type { FuelType } from '../../domain/fuel';
import { useFavoriteIds, useToggleFavorite } from '../favorites/useFavorites';
import { AddressSearch } from '../location/AddressSearch';
import { useLocationState } from '../location/LocationProvider';
import { LocationPrompt } from '../location/LocationPrompt';
import { usePreferences, useUpdatePreferences } from '../preferences/usePreferences';
import { useFilteredStations } from '../stations/useStations';
import { LazyMap } from './LazyMap';
import { MAP_TAB_ZOOM, SHEET_INSET, STATION_SHEET_INSET } from './mapView';
import { StationListSheet } from './StationListSheet';
import { StationSheet } from './StationSheet';
import './mapScreen.css';

/** 1a — Carte d'abord + bottom sheet ; tap sur un pin → fiche 2b. */
function MapScreen() {
  const { location } = useLocationState();
  const { prefs } = usePreferences();
  const updatePrefs = useUpdatePreferences();
  const [openOnly, setOpenOnly] = useState(false);
  const [listExpanded, setListExpanded] = useState(false);
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('station');

  const fuel = prefs.fuel;
  const { stations, bestIds, isLoading } = useFilteredStations({ fuel, sort: 'price', openOnly });
  const { set: favorites } = useFavoriteIds();
  const toggleFavorite = useToggleFavorite();

  const selected = useMemo(() => stations.find((s) => s.id === selectedId), [stations, selectedId]);

  const select = useCallback((id: string) => setParams({ station: id }), [setParams]);
  const close = useCallback(() => setParams({}, { replace: true }), [setParams]);
  const setFuel = useCallback((f: FuelType) => updatePrefs({ fuel: f }), [updatePrefs]);

  if (!location) {
    return (
      <div className="map-screen map-screen--empty">
        <LocationPrompt />
      </div>
    );
  }

  return (
    <div className="map-screen" data-testid="map-screen">
      <LazyMap
        center={location.position}
        stations={stations}
        fuel={fuel}
        bestIds={bestIds}
        selectedId={selectedId}
        onSelect={select}
        zoom={MAP_TAB_ZOOM}
        bottomInset={selected ? STATION_SHEET_INSET : SHEET_INSET}
      />

      <div className="map-screen__top">
        <AddressSearch placeholder="Adresse ou ville…" floating />
        <div className="chip-row" role="group" aria-label="Filtres">
          <FuelChips value={fuel} onChange={setFuel} variant="floating" />
          <Chip variant="floating" active={openOnly} onClick={() => setOpenOnly((v) => !v)} className="chip--filter">
            Ouvert
          </Chip>
        </div>
      </div>

      {selected ? (
        <StationSheet
          station={selected}
          fuel={fuel}
          isFavorite={favorites.has(selected.id)}
          onToggleFavorite={toggleFavorite}
          onClose={close}
        />
      ) : (
        <StationListSheet
          stations={stations}
          fuel={fuel}
          bestIds={bestIds}
          favorites={favorites}
          isLoading={isLoading}
          expanded={listExpanded}
          onExpandedChange={setListExpanded}
          onToggleFavorite={toggleFavorite}
          onSelect={select}
        />
      )}
    </div>
  );
}

export default withRenderProfiler(MapScreen, 'MapScreen');
