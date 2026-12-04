import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { TabShell } from './index';

function renderShell(initial = '/list') {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <TabShell>
        <Routes>
          <Route path="/" element={<main data-testid="page">Accueil</main>} />
          <Route path="/list" element={<main data-testid="page">Liste</main>} />
        </Routes>
      </TabShell>
    </MemoryRouter>,
  );
}

describe('TabShell', () => {
  it('renders the page inside its own scroll container, with the tab bar after it in flow', () => {
    renderShell();
    const content = screen.getByTestId('tab-shell-content');
    const nav = screen.getByRole('navigation', { name: 'Navigation principale' });

    expect(content).toContainElement(screen.getByTestId('page'));
    // Tab bar is a sibling of the scroller (not inside the scrolling content) and comes last.
    expect(content).not.toContainElement(nav);
    expect(content.parentElement).toHaveClass('tab-shell');
    expect(content.parentElement!.lastElementChild).toBe(nav);
  });

  it('starts every tab at the top instead of keeping the previous tab scroll offset', async () => {
    renderShell('/list');
    const content = screen.getByTestId('tab-shell-content');
    content.scrollTop = 480;

    await userEvent.click(screen.getByRole('link', { name: 'Accueil' }));

    expect(screen.getByTestId('page')).toHaveTextContent('Accueil');
    expect(content.scrollTop).toBe(0);
  });
});
