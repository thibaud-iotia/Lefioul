import { test, expect } from './fixtures/app';
import { TITLES } from './fixtures/stations';

test.describe('1b · Liste + 2a · Fiche station', () => {
  test.beforeEach(async ({ app }) => {
    await app.ready();
    await app.tab('Liste').click();
    await expect(app.page.getByTestId('list-screen')).toBeVisible();
  });

  test('lists stations by distance, then by price', async ({ page }) => {
    const items = page.getByTestId('station-item');
    await expect(items).toHaveCount(5); // 6th station sells no diesel
    await expect(items.first()).toContainText(TITLES.nearest);
    await expect(items.first()).toContainText('350 m');

    await page.getByRole('button', { name: 'Prix', exact: true }).click();
    await expect(page.getByTestId('station-price').first()).toHaveText('1,66');
    await expect(page.getByTestId('station-price').last()).toHaveText('1,79');
  });

  test('cheapest price is highlighted', async ({ page }) => {
    const cheapest = page.getByTestId('station-item').filter({ hasText: TITLES.cheapest });
    await expect(cheapest.getByTestId('station-price')).toHaveClass(/price--best/);
    await expect(cheapest).toContainText('fermé');
  });

  test('fuel chips filter stations', async ({ page }) => {
    await page.getByRole('group', { name: 'Carburant' }).getByRole('button', { name: 'SP98' }).click();
    await expect(page.getByTestId('station-item')).toHaveCount(3);
  });

  test('station page shows prices, history, services and actions', async ({ page }) => {
    await page.getByTestId('station-item').first().click();
    await expect(page.getByTestId('station-screen')).toBeVisible();
    await expect(page.getByRole('heading', { name: TITLES.nearest })).toBeVisible();
    const table = page.getByTestId('price-table');
    await expect(table).toContainText('Gazole');
    await expect(table).toContainText('1,72 €');
    await expect(table).toContainText('SP98');
    await expect(table).toContainText('Mis à jour il y a 2 h');
    await expect(page.getByText('Historique 30 jours')).toBeVisible();
    await expect(page.getByText('Lavage', { exact: true })).toBeVisible();
    await expect(page.getByText('Boutique', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Itinéraire' })).toHaveAttribute('href', /maps\.apple\.com\/\?daddr=45\.7609,4\.8349/);

    await page.getByRole('button', { name: 'Retour' }).click();
    await expect(page.getByTestId('list-screen')).toBeVisible();
  });
});
