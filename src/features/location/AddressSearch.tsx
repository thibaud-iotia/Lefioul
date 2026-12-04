import { memo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { LocateFixed, Search } from 'lucide-react';
import { useServices } from '../../app/ServicesContext';
import { queryKeys } from '../../app/queryClient';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { useLocationActions, useLocationState } from './LocationProvider';

interface Props {
  placeholder?: string;
  floating?: boolean;
  onPicked?: () => void;
}

/**
 * Address search (BAN) + "locate me" button.
 * Debounced input, results cached per query by TanStack Query.
 */
export const AddressSearch = memo(function AddressSearch({ placeholder = 'Rechercher un lieu', floating = false, onPicked }: Props) {
  const { geocoding } = useServices();
  const { locate, setAddress } = useLocationActions();
  const { error, locating } = useLocationState();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const q = useDebouncedValue(text.trim(), 300);

  const { data: results = [] } = useQuery({
    queryKey: queryKeys.geocode(q),
    queryFn: ({ signal }) => geocoding.search(q, signal),
    enabled: q.length >= 3,
    staleTime: Infinity,
  });

  return (
    <div className={`search${floating ? ' search--floating' : ''}`}>
      <div className="search__bar">
        <Search size={18} aria-hidden />
        <input
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="street-address"
          placeholder={placeholder}
          aria-label={placeholder}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
        />
        <button
          type="button"
          className="icon-btn search__locate"
          aria-label="Utiliser ma position"
          disabled={locating}
          onClick={async () => {
            if (await locate()) onPicked?.();
          }}
        >
          <LocateFixed size={20} />
        </button>
      </div>
      {open && results.length > 0 && (
        <ul className="search__results" role="listbox" aria-label="Adresses suggérées">
          {results.map((r) => (
            <li key={r.label} role="option" aria-selected={false}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setAddress(r);
                  setText('');
                  setOpen(false);
                  onPicked?.();
                }}
              >
                {r.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <div className="search__error" role="alert">{error}</div>}
    </div>
  );
});
