import { useState } from 'react';
import { Button, Input } from '../../ui/ds';
import { Dialog } from '../../ui/layout';
import { FUEL_LABELS, type FuelType } from '../../domain/fuel';

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  fuel: FuelType;
  defaultThreshold: number;
  onConfirm: (threshold: number) => Promise<unknown> | void;
}

/** Threshold picker for a price alert ("Me prévenir sous 1,65 €"). */
export function AlertDialog({ open, onClose, title, fuel, defaultThreshold, onConfirm }: Props) {
  const [value, setValue] = useState(defaultThreshold.toFixed(2).replace('.', ','));
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const threshold = Number(value.replace(',', '.'));
    if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 5) {
      setError('Saisis un prix valide, ex. 1,65');
      return;
    }
    await onConfirm(Math.round(threshold * 1000) / 1000);
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <Input
        label={`Me prévenir sous (${FUEL_LABELS[fuel]}, €/L)`}
        inputMode="decimal"
        value={value}
        error={error}
        onChange={(e) => {
          setValue(e.target.value);
          setError(null);
        }}
      />
      <div className="dialog__actions">
        <Button variant="secondary" onClick={onClose}>
          Annuler
        </Button>
        <Button onClick={submit}>Créer l'alerte</Button>
      </div>
    </Dialog>
  );
}
