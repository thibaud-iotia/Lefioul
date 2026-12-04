import { memo, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LocateFixed, Search } from 'lucide-react';
import { useServices } from '../../app/ServicesContext';
import { queryKeys } from '../../app/queryClient';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import type { GeocodingResult } from '../../ports';
import { useLocationActions, useLocationState } from './LocationProvider';

interface Props {
  placeholder?: string;
  floating?: boolean;
  onPicked?: () => void;
}

const MIN_CHARS = 3;

/**
 * Address search (BAN) + "locate me" button.
 * Debounced input, results cached per query by TanStack Query.
 * Validating with the keyboard ("Rechercher" / Enter) picks the first match.
 */
export const AddressSearch = memo(function AddressSearch({ placeholder = 'Rechercher un lieu', floating = false, onPicked }: Props) {
  const { geocoding } = useServices();
  const queryClient = useQueryClient();
  const { locate, setAddress } = useLocationActions();
  const { error, locating } = useLocationState();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const q = useDebouncedValue(text.trim(), 300);

  const { data: results = [] } = useQuery({
    queryKey: queryKeys.geocode(q),
    queryFn: ({ signal }) => geocoding.search(q, signal),
    enabled: q.length >= MIN_CHARS,
    staleTime: Infinity,
  });

  const pick = (r: GeocodingResult) => {
    setAddress(r);
    setText('');
    setOpen(false);
    setSearchError(null);
    onPicked?.();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const typed = text.trim();
    if (typed.length < MIN_CHARS || submitting) return;
    // Suggestions already on screen for what's typed: take the first one, otherwise search right away.
    if (typed === q && results[0]) return pick(results[0]);
    setSubmitting(true);
    try {
      const found = await queryClient.fetchQuery({
        queryKey: queryKeys.geocode(typed),
        queryFn: ({ signal }) => geocoding.search(typed, signal),
        staleTime: Infinity,
      });
      if (found[0]) pick(found[0]);
      else setSearchError('Aucune adresse trouvée. Essaie avec la ville ou le code postal.');
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Recherche d’adresse indisponible');
    } finally {
      setSubmitting(false);
    }
  };

  const shownError = searchError ?? error;

  return (
    <div className={`search${floating ? ' search--floating' : ''}`}>
      {/* A real <form>: the phone keyboard's "Rechercher"/Enter key submits it. */}
      <form className="search__bar" role="search" onSubmit={submit}>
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
            setSearchError(null);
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
            setSearchError(null);
            if (await locate()) onPicked?.();
          }}
        >
          <LocateFixed size={20} />
        </button>
      </form>
      {open && results.length > 0 && (
        <ul className="search__results" role="listbox" aria-label="Adresses suggérées">
          {results.map((r) => (
            <li key={r.label} role="option" aria-selected={false}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(r)}>
                {r.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      {shownError && (
        <div className="search__error" role="alert">
          {shownError}
        </div>
      )}
    </div>
  );
});
