import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { StationView } from '../../domain/station';
import { makeView } from '../../test/fixtures';
import { swipe } from '../../test/gestures';
import { COLLAPSED_ROWS, StationListSheet } from './StationListSheet';
import { StationSheet } from './StationSheet';

const NONE = new Set<string>();

function ListSheet({ stations, onSelect = vi.fn(), isLoading = false }: { stations: StationView[]; onSelect?: (id: string) => void; isLoading?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <StationListSheet
      stations={stations}
      fuel="gazole"
      bestIds={NONE}
      favorites={NONE}
      isLoading={isLoading}
      expanded={expanded}
      onExpandedChange={setExpanded}
      onToggleFavorite={vi.fn()}
      onSelect={onSelect}
    />
  );
}

const views = (n: number) => Array.from({ length: n }, (_, i) => makeView(100 * (i + 1), { gazole: 1.6 + i / 100 }));
const rows = () => screen.queryAllByTestId('station-row');
const sheet = () => screen.getByTestId('list-sheet');
const swipeUp = (el: Element) => act(() => void swipe(el, 600, 450));
const swipeDown = (el: Element) => act(() => void swipe(el, 450, 600));

describe('StationListSheet (1a)', () => {
  it('shows the two cheapest stations, collapsed', () => {
    render(<ListSheet stations={views(8)} />);
    expect(rows()).toHaveLength(COLLAPSED_ROWS);
    expect(screen.getByRole('button', { name: 'Voir les 8 stations' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('swipe up shows every station; swipe down goes back to two', () => {
    render(<ListSheet stations={views(8)} />);
    swipeUp(sheet());
    expect(rows()).toHaveLength(8);
    expect(sheet()).toHaveClass('sheet--expanded');
    expect(screen.getByRole('button', { name: 'Réduire la liste' })).toHaveAttribute('aria-expanded', 'true');

    swipeDown(sheet());
    expect(rows()).toHaveLength(COLLAPSED_ROWS);
    expect(sheet()).not.toHaveClass('sheet--expanded');
    // Collapsing shrinks in place: the entrance animation does not replay.
    expect(sheet()).toHaveClass('sheet--settled');
  });

  it('the swipe works from a station row, the most likely place for a thumb', () => {
    render(<ListSheet stations={views(5)} />);
    swipeUp(rows()[0]!);
    expect(rows()).toHaveLength(5);
  });

  it('tapping the grip toggles the list (keyboard and screen readers too)', () => {
    render(<ListSheet stations={views(5)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Voir les 5 stations' }));
    expect(rows()).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Réduire la liste' }));
    expect(rows()).toHaveLength(COLLAPSED_ROWS);
  });

  it('nothing to expand with two stations or fewer: decorative grip, swipe ignored', () => {
    render(<ListSheet stations={views(2)} />);
    expect(screen.queryByRole('button', { name: /stations|Réduire/ })).toBeNull();
    swipeUp(sheet());
    expect(rows()).toHaveLength(2);
    expect(sheet()).not.toHaveClass('sheet--expanded');
  });

  it('a row of the expanded list still opens its station', () => {
    const onSelect = vi.fn();
    const stations = views(6);
    render(<ListSheet stations={stations} onSelect={onSelect} />);
    swipeUp(sheet());
    fireEvent.click(rows()[4]!);
    expect(onSelect).toHaveBeenCalledWith(stations[4]!.id);
  });

  it('the expanded rows sit in the scrollable list', () => {
    render(<ListSheet stations={views(6)} />);
    swipeUp(sheet());
    const list = sheet().querySelector('[data-sheet-scroll]');
    expect(list).not.toBeNull();
    expect(list!.querySelectorAll('[data-testid="station-row"]')).toHaveLength(6);
  });

  it('loading and empty states', () => {
    const { rerender } = render(<ListSheet stations={[]} isLoading />);
    expect(rows()).toHaveLength(0);
    rerender(<ListSheet stations={[]} />);
    expect(screen.getByText('Aucune station dans ce rayon.')).toBeInTheDocument();
  });
});

describe('StationSheet (2b)', () => {
  function setup() {
    const station = makeView(250, { gazole: 1.72 });
    const onClose = vi.fn();
    render(
      <MemoryRouter initialEntries={['/map']}>
        <Routes>
          <Route path="/map" element={<StationSheet station={station} fuel="gazole" isFavorite={false} onToggleFavorite={vi.fn()} onClose={onClose} />} />
          <Route path="/station/:id" element={<p>fiche {station.id}</p>} />
        </Routes>
      </MemoryRouter>,
    );
    return { station, onClose, sheet: screen.getByTestId('station-sheet') };
  }

  it('swipe up opens the full station page (history, hours)', () => {
    const { station, sheet } = setup();
    swipeUp(sheet);
    expect(screen.getByText(`fiche ${station.id}`)).toBeInTheDocument();
  });

  it('swipe up from the price tiles works too', () => {
    const { station, sheet } = setup();
    swipeUp(sheet.querySelector('.price-tiles')!);
    expect(screen.getByText(`fiche ${station.id}`)).toBeInTheDocument();
  });

  it('swipe down closes the sheet', () => {
    const { onClose, sheet } = setup();
    swipeDown(sheet);
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.getByTestId('station-sheet')).toBeInTheDocument();
  });

  it('a short drag does nothing', () => {
    const { onClose, sheet } = setup();
    act(() => void swipe(sheet, 500, 480));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('station-sheet')).toBeInTheDocument();
  });

  it('the hint link still opens the full page', () => {
    const { station } = setup();
    fireEvent.click(screen.getByRole('button', { name: /historique et horaires/ }));
    expect(screen.getByText(`fiche ${station.id}`)).toBeInTheDocument();
  });
});
