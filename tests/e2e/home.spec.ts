import { test, expect } from './fixtures/app';
import { TITLES } from './fixtures/stations';

test.describe('1c · Accueil « meilleure option »', () => {
  test.beforeEach(async ({ app }) => {
    await app.ready();
  });

  test('hero shows the cheapest station and the delta vs the nearest', async ({ page }) => {
    const hero = page.getByTestId('hero-cheapest');
    await expect(hero).toContainText('La moins chère à 10 km');
    await expect(hero).toContainText(TITLES.cheapest);
    await expect(hero).toContainText('1,66');
    await expect(hero).toContainText('2,1 km · −6 c vs la plus proche');

    const nearest = page.getByTestId('nearest');
    await expect(nearest).toContainText('La plus proche');
    await expect(nearest).toContainText(TITLES.nearest);
    await expect(nearest).toContainText('1,72');

    // Mini map frames the cheapest stations around the user.
    const best = page.locator('.home__map .price-pin--best');
    await expect(best).toHaveText('1,66');
    const [pin, frame] = await Promise.all([best.boundingBox(), page.locator('.home__map').boundingBox()]);
    expect(pin!.y).toBeGreaterThanOrEqual(frame!.y);
    expect(pin!.y + pin!.height).toBeLessThanOrEqual(frame!.y + frame!.height);
  });

  test('changing fuel updates the hero', async ({ page }) => {
    await page.getByLabel('Carburant').selectOption('e10');
    await expect(page.getByTestId('hero-cheapest')).toContainText('1,74');
  });

  test('quick actions navigate to favorites, list and map', async ({ page }) => {
    await page.getByRole('link', { name: /Favoris \(0\)/ }).click();
    await expect(page.getByTestId('favorites-screen')).toBeVisible();
    await page.goBack();
    await page.getByRole('link', { name: 'Tout voir' }).click();
    await expect(page.getByTestId('list-screen')).toBeVisible();
    await page.goBack();
    await page.getByRole('link', { name: 'Voir la carte' }).click();
    await expect(page.getByTestId('map-screen')).toBeVisible();
  });

  test('hero opens the station page', async ({ page }) => {
    await page.getByTestId('hero-cheapest').click();
    await expect(page.getByTestId('station-screen')).toBeVisible();
    await expect(page.getByRole('heading', { name: TITLES.cheapest })).toBeVisible();
  });
});
