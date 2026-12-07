import { memo, useCallback, useState } from 'react';
import type { FuelType } from '../../domain/fuel';
import type { StationView } from '../../domain/station';
import { Skeleton } from '../../ui/layout';
import { StationRow } from '../../ui/station';
import { SHEET_SCROLL_ATTR, useSheetSwipe, type SwipeDirection } from './useSheetSwipe';

/** Rows shown while the sheet is collapsed: the two cheapest stations. */
export const COLLAPSED_ROWS = 2;

interface Props {
  stations: readonly StationView[];
  fuel: FuelType;
  bestIds: ReadonlySet<string>;
  favorites: ReadonlySet<string>;
  isLoading: boolean;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  onToggleFavorite: (id: string) => void;
  onSelect: (id: string) => void;
}

/** 1a — Bottom sheet of the map: the two cheapest stations; swipe up (or tap the grip) for the whole list. */
export const StationListSheet = memo(function StationListSheet({
  stations,
  fuel,
  bestIds,
  favorites,
  isLoading,
  expanded,
  onExpandedChange,
  onToggleFavorite,
  onSelect,
}: Props) {
  const canExpand = stations.length > COLLAPSED_ROWS;
  const isExpanded = expanded && canExpand;
  const rows = isExpanded ? stations : stations.slice(0, COLLAPSED_ROWS);
  // Once expanded, collapsing must not replay the entrance animation.
  const [hasExpanded, setHasExpanded] = useState(isExpanded);
  if (isExpanded && !hasExpanded) setHasExpanded(true);
  const stateClass = isExpanded ? ' sheet--expanded' : hasExpanded ? ' sheet--settled' : '';

  const onSwipe = useCallback(
    (direction: SwipeDirection) => {
      if (direction === 'up' && canExpand) onExpandedChange(true);
      if (direction === 'down') onExpandedChange(false);
    },
    [canExpand, onExpandedChange],
  );
  const ref = useSheetSwipe<HTMLElement>(onSwipe);

  return (
    <section
      ref={ref}
      className={`sheet sheet--list${stateClass}`}
      aria-label="Stations les moins chères"
      data-testid="list-sheet"
    >
      {canExpand ? (
        <button
          type="button"
          className="sheet__handle"
          aria-expanded={isExpanded}
          aria-label={isExpanded ? 'Réduire la liste' : `Voir les ${stations.length} stations`}
          onClick={() => onExpandedChange(!isExpanded)}
        />
      ) : (
        <div className="sheet__grip" aria-hidden />
      )}
      {isLoading && rows.length === 0 ? (
        <Skeleton count={COLLAPSED_ROWS} height={62} />
      ) : rows.length === 0 ? (
        <div className="state">Aucune station dans ce rayon.</div>
      ) : (
        <div className="sheet__list" {...{ [SHEET_SCROLL_ATTR]: '' }}>
          {rows.map((s) => (
            <StationRow
              key={s.id}
              station={s}
              fuel={fuel}
              isBest={bestIds.has(s.id)}
              isFavorite={favorites.has(s.id)}
              onToggleFavorite={onToggleFavorite}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
    </section>
  );
});
