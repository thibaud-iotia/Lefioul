import { memo } from 'react';
import type { FuelType } from '../../domain/fuel';
import type { StationView } from '../../domain/station';
import { StationListItem } from '../../ui/station';
import { useFavoriteIds, useToggleFavorite } from '../favorites/useFavorites';

interface Props {
  stations: readonly StationView[];
  fuel: FuelType;
  bestIds: ReadonlySet<string>;
}

/**
 * Renders up to 100 rows. Rows are memoized and receive a stable `onToggleFavorite`,
 * so a favorite toggle re-renders a single row; offscreen rows skip layout/paint
 * thanks to `content-visibility: auto`.
 */
export const StationList = memo(function StationList({ stations, fuel, bestIds }: Props) {
  const { set: favorites } = useFavoriteIds();
  const toggleFavorite = useToggleFavorite();
  return (
    <div className="list__items" data-testid="station-list">
      {stations.map((s) => (
        <StationListItem
          key={s.id}
          station={s}
          fuel={fuel}
          isBest={bestIds.has(s.id)}
          isFavorite={favorites.has(s.id)}
          onToggleFavorite={toggleFavorite}
        />
      ))}
    </div>
  );
});
