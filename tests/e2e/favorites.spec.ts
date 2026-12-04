import { test, expect } from './fixtures/app';
import { TITLES } from './fixtures/stations';

test.describe('2c · Favoris', () => {
  test('add, compare and remove favorites', async ({ page, app }) => {
    await app.ready();
    await app.tab('Favoris').click();
    await expect(page.getByText('Aucun favori')).toBeVisible();

    await app.tab('Liste').click();
    await page.getByRole('button', { name: `Ajouter ${TITLES.nearest} aux favoris` }).click();
    await page.getByRole('button', { name: `Ajouter ${TITLES.cheapest} aux favoris` }).click();

    await app.tab('Favoris').click();
    const cards = page.getByTestId('favorite-card');
    await expect(cards).toHaveCount(2);
    await expect(page.getByTestId('favorites-best')).toHaveText(`Moins cher parmi tes favoris : ${TITLES.cheapest}`);
    await expect(cards.filter({ hasText: TITLES.cheapest })).toHaveClass(/st-row--best/);
    await expect(cards.filter({ hasText: TITLES.cheapest })).toContainText('Fermé');

    await page.getByRole('button', { name: `Retirer ${TITLES.nearest} des favoris` }).click();
    await expect(cards).toHaveCount(1);

    // Persisted per account.
    await page.reload();
    await expect(page.getByTestId('favorite-card')).toHaveCount(1);
    await app.tab('Accueil').click();
    await expect(page.getByRole('link', { name: /Favoris \(1\)/ })).toBeVisible();
  });
});
