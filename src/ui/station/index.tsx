import { memo, useMemo } from 'react';
import { Link } from 'react-router';
import { Fuel } from 'lucide-react';
import { FUEL_LABELS, FUEL_TYPES, type FuelType } from '../../domain/fuel';
import { formatDistance } from '../../domain/geo';
import { formatPrice, formatRelativeTime } from '../../domain/format';
import { getOpenStatus, openStatusLabel, type OpenStatus } from '../../domain/openingHours';
import { getPrice, stationTitle, type Station, type StationView } from '../../domain/station';
import { Badge, Chip, FavoriteStar } from '../ds';
import './station.css';

/* ---------- helpers ---------- */

export function directionsUrl(station: Pick<Station, 'position' | 'address' | 'city'>): string {
  const { lat, lon } = station.position;
  // Apple Maps universal link: opens Plans on iOS, Google Maps fallback elsewhere.
  return `https://maps.apple.com/?daddr=${lat},${lon}&q=${encodeURIComponent(`${station.address} ${station.city}`)}`;
}

const SERVICE_TAGS: ReadonlyArray<[RegExp, string]> = [
  [/lavage/i, 'Lavage'],
  [/boutique/i, 'Boutique'],
  [/gonflage/i, 'Gonflage'],
  [/toilettes/i, 'Toilettes'],
  [/restauration|bar/i, 'Restauration'],
  [/automate|cb 24/i, 'Automate CB'],
  [/recharge|électrique/i, 'Recharge'],
  [/wifi/i, 'Wifi'],
];

export function serviceTags(station: Pick<Station, 'services' | 'hours'>, max = 4): string[] {
  const tags = new Set<string>();
  if (station.hours?.is24h) tags.add('24h/24');
  for (const service of station.services) {
    for (const [re, tag] of SERVICE_TAGS) if (re.test(service)) tags.add(tag);
  }
  return [...tags].slice(0, max);
}

export function OpenBadge({ status, long = false }: { status: OpenStatus; long?: boolean }) {
  switch (status.kind) {
    case 'always':
      return <Badge tone="success" dot={long}>{long ? 'Ouvert · 24h/24' : '24h/24'}</Badge>;
    case 'open':
      return <Badge tone="success" dot={long}>{long ? `Ouvert · ${openStatusLabel(status)}` : 'Ouvert'}</Badge>;
    case 'closed':
      return <Badge>Fermé</Badge>;
    default:
      return null;
  }
}

/* ---------- FuelChips ---------- */

export const FuelChips = memo(function FuelChips({
  value,
  onChange,
  fuels = FUEL_TYPES,
  size = 'md',
  variant = 'default',
}: {
  value: FuelType;
  onChange: (fuel: FuelType) => void;
  fuels?: readonly FuelType[];
  size?: 'md' | 'lg';
  variant?: 'default' | 'floating';
}) {
  return (
    <>
      {fuels.map((f) => (
        <Chip key={f} active={f === value} size={size} variant={variant} onClick={() => onChange(f)}>
          {FUEL_LABELS[f]}
        </Chip>
      ))}
    </>
  );
});

/* ---------- Station rows ---------- */

interface RowProps {
  station: StationView;
  fuel: FuelType;
  isBest: boolean;
  isFavorite: boolean;
  onToggleFavorite: (id: string) => void;
}

function useRowData(station: StationView, fuel: FuelType) {
  return useMemo(() => {
    const status = getOpenStatus(station.hours);
    return {
      title: stationTitle(station),
      price: getPrice(station, fuel)?.value,
      status,
      statusLabel: openStatusLabel(status),
      distance: formatDistance(station.distance),
    };
  }, [station, fuel]);
}

/**
 * Compact row (1a bottom sheet). memo + primitive-ish props: toggling a favorite
 * re-renders only the affected row (verified in src/perf tests).
 */
export const StationRow = memo(function StationRow({ station, fuel, isBest, isFavorite, onToggleFavorite, onSelect }: RowProps & { onSelect?: (id: string) => void }) {
  const d = useRowData(station, fuel);
  const content = (
    <>
      <div className="st-row__main">
        <b className="st-row__name">{d.title}</b>
        <div className="st-row__meta">
          {d.distance}
          {d.status.kind !== 'unknown' && ` · ${d.status.kind === 'open' ? 'Ouvert' : d.statusLabel}`}
        </div>
      </div>
      {d.price !== undefined && <b className={`price${isBest ? ' price--best' : ''}`}>{formatPrice(d.price)}</b>}
      <FavoriteStar active={isFavorite} onToggle={() => onToggleFavorite(station.id)} label={d.title} size={18} />
    </>
  );
  return onSelect ? (
    <div role="button" tabIndex={0} className="st-row" data-testid="station-row" onClick={() => onSelect(station.id)} onKeyDown={(e) => e.key === 'Enter' && onSelect(station.id)}>
      {content}
    </div>
  ) : (
    <Link to={`/station/${station.id}`} className="st-row" data-testid="station-row">
      {content}
    </Link>
  );
});

/** List card (1b). */
export const StationListItem = memo(function StationListItem({ station, fuel, isBest, isFavorite, onToggleFavorite }: RowProps) {
  const d = useRowData(station, fuel);
  return (
    <Link to={`/station/${station.id}`} className="st-row st-row--card" data-testid="station-item">
      <span className="st-row__thumb" aria-hidden>
        <Fuel size={20} />
      </span>
      <div className="st-row__main">
        <b className="st-row__name">{d.title}</b>
        <div className="st-row__meta">
          {d.distance}
          {d.statusLabel && ` · ${d.statusLabel}`}
        </div>
      </div>
      <div className="st-row__side">
        {d.price !== undefined && (
          <b className={`price${isBest ? ' price--best' : ''}`} data-testid="station-price">
            {formatPrice(d.price)}
          </b>
        )}
        <FavoriteStar active={isFavorite} onToggle={() => onToggleFavorite(station.id)} label={d.title} size={16} />
      </div>
    </Link>
  );
});

/** Favorite card (2c). */
export const FavoriteCard = memo(function FavoriteCard({ station, fuel, isBest, onToggleFavorite }: Omit<RowProps, 'isFavorite'>) {
  const d = useRowData(station, fuel);
  return (
    <Link to={`/station/${station.id}`} className={`st-row st-row--fav${isBest ? ' st-row--best' : ''}`} data-testid="favorite-card">
      <div className="st-row__main">
        <b className="st-row__name">{d.title}</b>
        <div className="st-row__meta">
          {d.distance} · {FUEL_LABELS[fuel]}{' '}
          {d.price !== undefined ? <b className={`mono${isBest ? ' price--best' : ''}`}>{formatPrice(d.price)}</b> : '—'}
        </div>
      </div>
      <OpenBadge status={d.status} />
      <FavoriteStar active onToggle={() => onToggleFavorite(station.id)} label={d.title} />
    </Link>
  );
});

/* ---------- Prices ---------- */

export const PriceTiles = memo(function PriceTiles({ station, fuel, max = 3 }: { station: Station; fuel: FuelType; max?: number }) {
  const prices = useMemo(() => {
    const own = station.prices.find((p) => p.fuel === fuel);
    const others = station.prices.filter((p) => p.fuel !== fuel);
    return (own ? [own, ...others] : others).slice(0, max);
  }, [station, fuel, max]);
  return (
    <div className="price-tiles">
      {prices.map((p) => (
        <div key={p.fuel} className={`price-tile${p.fuel === fuel ? ' price-tile--active' : ''}`}>
          <div className="price-tile__label">{FUEL_LABELS[p.fuel]}</div>
          <b className="price">{formatPrice(p.value)}</b>
        </div>
      ))}
    </div>
  );
});

export function PriceTable({ station, fuel }: { station: Station; fuel: FuelType }) {
  const prices = useMemo(
    () => [...station.prices].sort((a, b) => (a.fuel === fuel ? -1 : b.fuel === fuel ? 1 : 0)),
    [station, fuel],
  );
  const latest = prices.reduce<string | null>((acc, p) => (!acc || p.updatedAt > acc ? p.updatedAt : acc), null);
  return (
    <div className="card price-table" data-testid="price-table">
      {prices.map((p) => (
        <div key={p.fuel} className={`price-table__row${p.fuel === fuel ? ' price-table__row--active' : ''}`}>
          <span>{FUEL_LABELS[p.fuel]}</span>
          <b className="price">{formatPrice(p.value, true)}</b>
        </div>
      ))}
      {latest && <div className="price-table__foot">Mis à jour {formatRelativeTime(latest)}</div>}
    </div>
  );
}

/** 30-day sparkline (2a). Pure SVG, memoized path. */
export const Sparkline = memo(function Sparkline({ values, width = 260, height = 44 }: { values: readonly number[]; width?: number; height?: number }) {
  const points = useMemo(() => {
    if (values.length < 2) return '';
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const pad = 6;
    return values
      .map((v, i) => {
        const x = (i / (values.length - 1)) * width;
        const y = pad + (1 - (v - min) / span) * (height - pad * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [values, width, height]);
  if (!points) return null;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height }} role="img" aria-label="Évolution du prix">
      <polyline points={points} fill="none" stroke="#12D18E" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
});
