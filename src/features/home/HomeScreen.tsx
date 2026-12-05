import { useCallback, useEffect, useMemo } from 'react';
import { Link } from 'react-router';
import { BellRing, Star } from 'lucide-react';
import { PillSelect } from '../../ui/ds';
import { EmptyState, Screen, Skeleton } from '../../ui/layout';
import { withRenderProfiler } from '../../perf/withRenderProfiler';
import { FUEL_LABELS, FUEL_TYPES, type FuelType } from '../../domain/fuel';
import { formatDistance } from '../../domain/geo';
import { formatCentsDelta, formatPrice } from '../../domain/format';
import { getPrice, stationTitle } from '../../domain/station';
import { useCurrentUser } from '../auth/AuthProvider';
import { useTriggeredAlerts } from '../alerts/useAlerts';
import { useFavoriteIds } from '../favorites/useFavorites';
import { useLocationState } from '../location/LocationProvider';
import { LocationPrompt } from '../location/LocationPrompt';
import { LazyMap, preloadMap } from '../map/LazyMap';
import { useMapTilePreload } from '../map/useMapTilePreload';
import { usePreferences, useUpdatePreferences } from '../preferences/usePreferences';
import { useFilteredStations, useHighlights } from '../stations/useStations';
import './home.css';

const FUEL_OPTIONS = FUEL_TYPES.map((f) => ({ value: f, label: FUEL_LABELS[f] }));

/** 1c — Accueil : « meilleure option » en héros. */
function HomeScreen() {
  const user = useCurrentUser();
  const { location } = useLocationState();
  const { prefs } = usePreferences();
  const updatePrefs = useUpdatePreferences();
  const fuel = prefs.fuel;
  const { cheapest, nearest, isLoading, error, refetch } = useHighlights(fuel);
  const { stations: byPrice, bestIds } = useFilteredStations({ fuel, sort: 'price' });
  // Preview: the 5 cheapest, framed together with the user's position.
  const mapStations = useMemo(() => byPrice.slice(0, 5), [byPrice]);
  const { ids: favoriteIds } = useFavoriteIds();
  const triggered = useTriggeredAlerts();
  const setFuel = useCallback((f: FuelType) => updatePrefs({ fuel: f }), [updatePrefs]);

  // The map tab is the most likely next step: fetch its chunk when the browser is idle.
  useEffect(() => {
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(preloadMap);
      return () => window.cancelIdleCallback(id);
    }
    const id = setTimeout(preloadMap, 1500); // Safari < 18 has no requestIdleCallback
    return () => clearTimeout(id);
  }, []);
  // …and its tiles, once the prices are in: the Carte tab then opens covered instead of blank.
  useMapTilePreload(location?.position, !isLoading);

  const cheapestPrice = cheapest ? getPrice(cheapest, fuel)?.value : undefined;
  const nearestPrice = nearest ? getPrice(nearest, fuel)?.value : undefined;

  return (
    <Screen tabs testId="home-screen">
      <div className="screen__header">
        <h1 className="title-xl screen__title">Bonjour {user.displayName}</h1>
        <PillSelect label="Carburant" tone="brand" size="lg" value={fuel} options={FUEL_OPTIONS} onChange={setFuel} />
      </div>

      <div className="screen__body home">
        {triggered.map(({ alert, station, price }) => (
          <Link key={alert.id} to={`/station/${station.id}`} className="banner" data-testid="alert-banner">
            <BellRing size={18} aria-hidden />
            <span>
              Alerte prix : <b>{stationTitle(station)}</b> à <b className="mono">{formatPrice(price, true)}</b> ({FUEL_LABELS[alert.fuel]})
            </span>
          </Link>
        ))}

        {!location ? (
          <LocationPrompt />
        ) : error && !cheapest ? (
          <EmptyState title="Prix indisponibles" action={<button className="chip" onClick={() => refetch()}>Réessayer</button>}>
            {error.message}
          </EmptyState>
        ) : isLoading && !cheapest ? (
          <>
            <Skeleton height={104} />
            <Skeleton height={64} />
          </>
        ) : !cheapest || cheapestPrice === undefined ? (
          <EmptyState title="Aucune station">
            Aucune station ne vend du {FUEL_LABELS[fuel]} dans un rayon de {prefs.radiusKm} km.
          </EmptyState>
        ) : (
          <>
            <Link to={`/station/${cheapest.id}`} className="hero" data-testid="hero-cheapest">
              <div className="hero__eyebrow">La moins chère à {prefs.radiusKm} km</div>
              <div className="hero__row">
                <b className="hero__name">{stationTitle(cheapest)}</b>
                <b className="hero__price">{formatPrice(cheapestPrice)}</b>
              </div>
              <div className="hero__meta">
                {formatDistance(cheapest.distance)}
                {nearest && nearest.id !== cheapest.id && nearestPrice !== undefined && (
                  <> · {formatCentsDelta(cheapestPrice - nearestPrice)} vs la plus proche</>
                )}
              </div>
            </Link>

            {nearest && nearestPrice !== undefined && (
              <Link to={`/station/${nearest.id}`} className="card card--md home__nearest" data-testid="nearest">
                <div className="eyebrow">La plus proche</div>
                <div className="home__nearest-row">
                  <b className="home__nearest-name">{stationTitle(nearest)}</b>
                  <b className="price price--sm mono">{formatPrice(nearestPrice)}</b>
                </div>
              </Link>
            )}

            <Link to="/map" className="home__map" aria-label="Voir la carte">
              <LazyMap
                center={location.position}
                stations={mapStations}
                fuel={fuel}
                bestIds={bestIds}
                interactive={false}
                zoom={13}
                fitToStations
              />
              <span className="home__map-cta">Voir la carte →</span>
            </Link>
          </>
        )}

        <div className="home__actions">
          <Link to="/favorites" className="home__action">
            <Star size={16} className="home__star" fill="currentColor" aria-hidden /> Favoris ({favoriteIds.length})
          </Link>
          <Link to="/list" className="home__action">
            Tout voir
          </Link>
        </div>
      </div>
    </Screen>
  );
}

export default withRenderProfiler(HomeScreen, 'HomeScreen');
