import { useMemo } from 'react';
import { Link } from 'react-router';
import { EmptyState, Screen, Skeleton } from '../../ui/layout';
import { FavoriteCard } from '../../ui/station';
import { withRenderProfiler } from '../../perf/withRenderProfiler';
import { cheapest } from '../../domain/pricing';
import { stationTitle } from '../../domain/station';
import { usePreferences } from '../preferences/usePreferences';
import { useStationsByIds } from '../stations/useStations';
import { useFavoriteIds, useToggleFavorite } from './useFavorites';

/** 2c — Mes favoris. */
function FavoritesScreen() {
  const { prefs } = usePreferences();
  const fuel = prefs.fuel;
  const { ids } = useFavoriteIds();
  const toggleFavorite = useToggleFavorite();
  const { stations, isLoading } = useStationsByIds(ids);
  const best = useMemo(() => (stations.length > 1 ? cheapest(stations, fuel) : undefined), [stations, fuel]);

  return (
    <Screen tabs testId="favorites-screen">
      <div className="screen__header" style={{ paddingTop: 16 }}>
        <h1 className="title-xl">Mes favoris</h1>
      </div>
      <div className="screen__body">
        {ids.length === 0 ? (
          <EmptyState title="Aucun favori" action={<Link to="/list" className="chip">Voir les stations</Link>}>
            Touche l'étoile d'une station pour la retrouver ici et comparer ses prix.
          </EmptyState>
        ) : isLoading && stations.length === 0 ? (
          <Skeleton count={ids.length} height={70} />
        ) : (
          <>
            {stations.map((s) => (
              <FavoriteCard key={s.id} station={s} fuel={fuel} isBest={s.id === best?.id} onToggleFavorite={toggleFavorite} />
            ))}
            {best && (
              <div className="favorites__best" data-testid="favorites-best">
                Moins cher parmi tes favoris : {stationTitle(best)}
              </div>
            )}
          </>
        )}
      </div>
    </Screen>
  );
}

export default withRenderProfiler(FavoritesScreen, 'FavoritesScreen');
