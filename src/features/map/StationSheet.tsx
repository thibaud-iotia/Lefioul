import { memo, useCallback } from 'react';
import { useNavigate } from 'react-router';
import { X } from 'lucide-react';
import type { FuelType } from '../../domain/fuel';
import { formatDistance } from '../../domain/geo';
import { getOpenStatus, openStatusLabel, formatClock } from '../../domain/openingHours';
import { stationTitle, type StationView } from '../../domain/station';
import { ButtonLink, FavoriteStar, Tag } from '../../ui/ds';
import { directionsUrl, OpenBadge, PriceTiles, serviceTags } from '../../ui/station';
import { useSheetSwipe, type SwipeDirection } from './useSheetSwipe';

interface Props {
  station: StationView;
  fuel: FuelType;
  isFavorite: boolean;
  onToggleFavorite: (id: string) => void;
  onClose: () => void;
}

/** 2b — Fiche station en bottom sheet sur la carte. Swipe up → fiche complète (2a), swipe down → fermer. */
export const StationSheet = memo(function StationSheet({ station, fuel, isFavorite, onToggleFavorite, onClose }: Props) {
  const navigate = useNavigate();
  const status = getOpenStatus(station.hours);
  const title = stationTitle(station);
  const openDetail = () => navigate(`/station/${station.id}`);
  const onSwipe = useCallback(
    (direction: SwipeDirection) => {
      if (direction === 'up') void navigate(`/station/${station.id}`);
      else onClose();
    },
    [navigate, station.id, onClose],
  );
  const ref = useSheetSwipe<HTMLElement>(onSwipe);

  return (
    <section
      className="sheet sheet--station"
      aria-label={`Station ${title}`}
      data-testid="station-sheet"
      ref={ref}
    >
      <button type="button" className="sheet__handle" aria-label="Voir la fiche complète" onClick={openDetail} />
      <div className="sheet__title-row">
        <h2 className="sheet__title">{title}</h2>
        <FavoriteStar active={isFavorite} onToggle={() => onToggleFavorite(station.id)} label={title} size={22} />
        <button type="button" className="icon-btn icon-btn--sm" aria-label="Fermer" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      <div className="sheet__meta">
        <OpenBadge status={status} />
        {formatDistance(station.distance)}
        {status.kind === 'open' && ` · jusqu'à ${formatClock(status.closesAt)}`}
        {status.kind === 'closed' && ` · ${openStatusLabel(status)}`}
      </div>
      <PriceTiles station={station} fuel={fuel} />
      <div className="sheet__tags">
        {serviceTags(station, 3).map((t) => (
          <Tag key={t}>{t}</Tag>
        ))}
      </div>
      <button type="button" className="link-btn link-btn--muted sheet__hint" onClick={openDetail}>
        ↑ Glisse pour voir historique et horaires
      </button>
      <ButtonLink href={directionsUrl(station)} target="_blank" rel="noopener" block size="lg">
        Itinéraire
      </ButtonLink>
    </section>
  );
});
