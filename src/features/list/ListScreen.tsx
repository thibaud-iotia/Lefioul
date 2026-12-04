import { useCallback, useState } from 'react';
import { Link } from 'react-router';
import { ArrowLeftRight } from 'lucide-react';
import { Chip } from '../../ui/ds';
import { EmptyState, Screen, Skeleton } from '../../ui/layout';
import { FuelChips } from '../../ui/station';
import { withRenderProfiler } from '../../perf/withRenderProfiler';
import type { FuelType } from '../../domain/fuel';
import type { SortKey } from '../../domain/pricing';
import { useLocationState } from '../location/LocationProvider';
import { AddressSearch } from '../location/AddressSearch';
import { LocationPrompt } from '../location/LocationPrompt';
import { usePreferences, useUpdatePreferences } from '../preferences/usePreferences';
import { useFilteredStations } from '../stations/useStations';
import { StationList } from './StationList';
import './list.css';

/** 1b — Liste d'abord, carte en bascule. */
function ListScreen() {
  const { location } = useLocationState();
  const { prefs } = usePreferences();
  const updatePrefs = useUpdatePreferences();
  const [sort, setSort] = useState<SortKey>('distance');
  const fuel = prefs.fuel;
  const { stations, bestIds, isLoading, error, refetch } = useFilteredStations({ fuel, sort });
  const setFuel = useCallback((f: FuelType) => updatePrefs({ fuel: f }), [updatePrefs]);

  return (
    <Screen tabs testId="list-screen">
      <div className="screen__header list__header">
        <h1 className="title-xl screen__title">Près de moi</h1>
        <Link to="/map" className="chip">
          Carte <ArrowLeftRight size={14} aria-hidden />
        </Link>
      </div>
      <div className="screen__body">
        <AddressSearch />
        <div className="chip-row" role="group" aria-label="Carburant">
          <FuelChips value={fuel} onChange={setFuel} />
        </div>
        <div className="list__sort" role="group" aria-label="Trier">
          Trier :
          <Chip variant="strong" className="chip--soft" active={sort === 'distance'} onClick={() => setSort('distance')}>
            Distance
          </Chip>
          <Chip variant="strong" className="chip--soft" active={sort === 'price'} onClick={() => setSort('price')}>
            Prix
          </Chip>
        </div>

        {!location ? (
          <LocationPrompt />
        ) : error && stations.length === 0 ? (
          <EmptyState title="Prix indisponibles" action={<button className="chip" onClick={() => refetch()}>Réessayer</button>}>
            {error.message}
          </EmptyState>
        ) : isLoading && stations.length === 0 ? (
          <Skeleton count={4} height={70} />
        ) : stations.length === 0 ? (
          <EmptyState title="Aucune station">Aucune station ne vend ce carburant dans un rayon de {prefs.radiusKm} km.</EmptyState>
        ) : (
          <StationList stations={stations} fuel={fuel} bestIds={bestIds} />
        )}
      </div>
    </Screen>
  );
}

export default withRenderProfiler(ListScreen, 'ListScreen');
