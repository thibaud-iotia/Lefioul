import { test, expect } from './fixtures/app';
import { TITLES } from './fixtures/stations';

test.describe('1a · Carte + 2b · Bottom sheet', () => {
  test.beforeEach(async ({ app }) => {
    await app.ready();
    await app.tab('Carte').click();
    await expect(app.page.getByTestId('map-screen')).toBeVisible();
  });

  test('shows price pins and the two cheapest stations in the sheet', async ({ page }) => {
    await expect(page.locator('.price-pin')).toHaveCount(5);
    await expect(page.locator('.price-pin--best')).toHaveText('1,66');
    const rows = page.getByTestId('station-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('1,66');
  });

  test('tapping a pin opens the station sheet', async ({ page }) => {
    await page.locator('.price-pin', { hasText: '1,72' }).click();
    const sheet = page.getByTestId('station-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('heading', { name: TITLES.nearest })).toBeVisible();
    await expect(sheet).toContainText('24h/24');
    await expect(sheet.locator('.price-tile--active')).toContainText('Gazole1,72');
    await expect(sheet.getByRole('link', { name: 'Itinéraire' })).toHaveAttribute('href', /maps\.apple\.com/);

    await sheet.getByRole('button', { name: 'Fermer' }).click();
    await expect(sheet).toBeHidden();
  });

  test('sheet → full station page', async ({ page }) => {
    await page.getByTestId('station-row').first().click();
    await page.getByTestId('station-sheet').getByRole('button', { name: /historique/ }).click();
    await expect(page.getByTestId('station-screen')).toBeVisible();
  });

  test('"Ouvert" filter hides closed stations', async ({ page }) => {
    await page.getByRole('group', { name: 'Filtres' }).getByRole('button', { name: 'Ouvert' }).click();
    await expect(page.locator('.price-pin')).toHaveCount(4);
    await expect(page.locator('.price-pin--best')).toHaveText('1,72');
  });
});
