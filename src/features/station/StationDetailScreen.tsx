import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { Button, ButtonLink, FavoriteStar, Tag } from '../../ui/ds';
import { EmptyState, Screen, Skeleton } from '../../ui/layout';
import { directionsUrl, OpenBadge, PriceTable, serviceTags, Sparkline } from '../../ui/station';
import { useServices } from '../../app/ServicesContext';
import { withRenderProfiler } from '../../perf/withRenderProfiler';
import { formatDistance, formatDriveTime } from '../../domain/geo';
import { getOpenStatus } from '../../domain/openingHours';
import { getPrice, stationTitle } from '../../domain/station';
import { AlertDialog } from '../alerts/AlertDialog';
import { useAlerts } from '../alerts/useAlerts';
import { useFavoriteIds, useToggleFavorite } from '../favorites/useFavorites';
import { LazyMap } from '../map/LazyMap';
import { usePreferences } from '../preferences/usePreferences';
import { useStation } from '../stations/useStations';
import { useResolvedTheme } from '../theme/ThemeController';
import { WeekHours } from './WeekHours';
import './station.css';

const NO_BEST = new Set<string>();

/** 2a — Fiche station : prix d'abord. */
function StationDetailScreen() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { history } = useServices();
  const { prefs } = usePreferences();
  const fuel = prefs.fuel;
  const theme = useResolvedTheme();
  const { station, isLoading } = useStation(id);
  const { set: favorites } = useFavoriteIds();
  const toggleFavorite = useToggleFavorite();
  const { createAlert } = useAlerts();
  const [alertOpen, setAlertOpen] = useState(false);

  const historyValues = useMemo(() => (station ? history.get(station.id, fuel).map((p) => p.value) : []), [history, station, fuel]);
  const single = useMemo(() => (station ? [station] : []), [station]);

  const back = () => (window.history.length > 1 ? navigate(-1) : navigate('/'));

  if (!station) {
    return (
      <Screen testId="station-screen">
        <div className="screen__header screen__header--nav">
          <button type="button" className="icon-btn" aria-label="Retour" onClick={back}>
            <ArrowLeft size={22} />
          </button>
        </div>
        <div className="screen__body">{isLoading ? <Skeleton count={3} height={90} /> : <EmptyState title="Station introuvable" />}</div>
      </Screen>
    );
  }

  const title = stationTitle(station);
  const status = getOpenStatus(station.hours);
  const currentPrice = getPrice(station, fuel)?.value;

  return (
    <Screen testId="station-screen">
      <div className="screen__header screen__header--nav">
        <button type="button" className="icon-btn" aria-label="Retour" onClick={back}>
          <ArrowLeft size={22} />
        </button>
        <h1 className="detail__title">{title}</h1>
        <FavoriteStar active={favorites.has(station.id)} onToggle={() => toggleFavorite(station.id)} label={title} size={22} />
      </div>

      <div className="detail__map">
        <LazyMap center={station.position} stations={single} fuel={fuel} bestIds={NO_BEST} theme={theme} interactive={false} zoom={15} showUser={false} />
      </div>

      <div className="screen__body detail__body">
        <div className="detail__status">
          <OpenBadge status={status} long />
          <span className="spacer" />
          <span className="muted">
            {formatDistance(station.distance)} · {formatDriveTime(station.distance)}
          </span>
        </div>

        <PriceTable station={station} fuel={fuel} />

        <div className="card card--md detail__history">
          <div className="detail__caption">Historique 30 jours</div>
          {historyValues.length >= 2 ? (
            <Sparkline values={historyValues} />
          ) : (
            <div className="detail__caption">Pas encore assez de relevés : l'historique se construit à chaque visite.</div>
          )}
        </div>

        <div className="sheet__tags">
          {serviceTags(station, 5).map((t) => (
            <Tag key={t}>{t}</Tag>
          ))}
        </div>

        {station.hours && !station.hours.is24h && station.hours.days.length > 0 && <WeekHours hours={station.hours} />}
        <div className="muted detail__address">
          {station.address}, {station.postalCode} {station.city}
        </div>
      </div>

      <div className="spacer" />
      <div className="detail__actions">
        <ButtonLink href={directionsUrl(station)} target="_blank" rel="noopener" size="lg" block>
          Itinéraire
        </ButtonLink>
        <Button variant="secondary" size="lg" onClick={() => setAlertOpen(true)} disabled={currentPrice === undefined}>
          Alerte prix
        </Button>
      </div>

      {currentPrice !== undefined && (
        <AlertDialog
          open={alertOpen}
          onClose={() => setAlertOpen(false)}
          title={`Alerte · ${title}`}
          fuel={fuel}
          defaultThreshold={Math.max(0.5, currentPrice - 0.05)}
          onConfirm={(threshold) =>
            createAlert({ stationId: station.id, stationLabel: title, fuel, threshold, radiusKm: null, enabled: true })
          }
        />
      )}
    </Screen>
  );
}

export default withRenderProfiler(StationDetailScreen, 'StationDetailScreen');
