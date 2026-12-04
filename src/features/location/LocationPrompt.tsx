import { EmptyState } from '../../ui/layout';
import { AddressSearch } from './AddressSearch';

/** Shown when no position is known yet (geoloc refused / onboarding skipped). */
export function LocationPrompt() {
  return (
    <EmptyState title="Où es-tu ?">
      Active la localisation ou saisis une adresse pour voir les stations autour.
      <div style={{ width: '100%', textAlign: 'left' }}>
        <AddressSearch placeholder="Adresse ou ville…" />
      </div>
    </EmptyState>
  );
}
