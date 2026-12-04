import { memo } from 'react';
import { formatClock } from '../../domain/openingHours';
import type { OpeningHours } from '../../domain/station';

const DAY_NAMES = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

export const WeekHours = memo(function WeekHours({ hours }: { hours: OpeningHours }) {
  const today = ((new Date().getDay() + 6) % 7) + 1;
  return (
    <details className="card card--md week-hours">
      <summary>Horaires</summary>
      <dl>
        {[...hours.days]
          .sort((a, b) => a.day - b.day)
          .map((d) => (
            <div key={d.day} className={d.day === today ? 'week-hours--today' : undefined}>
              <dt>{DAY_NAMES[d.day - 1]}</dt>
              <dd>
                {d.closed || d.ranges.length === 0
                  ? 'Fermé'
                  : d.ranges
                      .map((r) => (r.open === 0 && (r.close === 0 || r.close >= 1439) ? '24h/24' : `${formatClock(r.open)} – ${formatClock(r.close)}`))
                      .join(', ')}
              </dd>
            </div>
          ))}
      </dl>
    </details>
  );
});
