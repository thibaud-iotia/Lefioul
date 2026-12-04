import { LocateFixed } from 'lucide-react';
import { Button } from '../../ui/ds';
import { EmptyState } from '../../ui/layout';
import { AddressSearch } from './AddressSearch';
import { useLocationActions, useLocationState } from './LocationProvider';

/** Shown when no position is known yet (geoloc refused / onboarding skipped). */
export function LocationPrompt() {
  const { locate } = useLocationActions();
  const { locating } = useLocationState();
  return (
    <EmptyState title="Où es-tu ?">
      Active la localisation ou saisis une adresse pour voir les stations autour.
      <Button block disabled={locating} leftIcon={<LocateFixed size={18} aria-hidden />} onClick={() => void locate()}>
        {locating ? 'Localisation…' : 'Activer la localisation'}
      </Button>
      <div style={{ width: '100%', textAlign: 'left' }}>
        <AddressSearch placeholder="Adresse ou ville…" />
      </div>
    </EmptyState>
  );
}
