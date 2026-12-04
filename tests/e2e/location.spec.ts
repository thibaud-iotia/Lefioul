import { test, expect } from './fixtures/app';
import type { Page } from '@playwright/test';

/**
 * Regressions from real phones: geolocation that could not be enabled, and an address typed
 * by hand that never led to the map.
 */

const toPositionStep = async (page: Page) => {
  await page.getByRole('button', { name: 'Continuer' }).tap();
  await expect(page.getByRole('heading', { name: 'Autoriser la position ?' })).toBeVisible();
};

const finishOnboarding = async (page: Page) => {
  await expect(page.getByText('Étape 3 · Installation')).toBeVisible();
  await page.getByRole('button', { name: "C'est parti" }).tap();
  await expect(page.getByTestId('home-screen')).toBeVisible();
};

const expectMapWithStations = async (page: Page) => {
  await expect(page.getByTestId('map-screen')).toBeVisible();
  await expect(page.locator('.price-pin')).toHaveCount(5);
};

test.describe('Position · saisie manuelle d’une adresse', () => {
  test('onboarding: tapping a suggestion moves on, then home and map work', async ({ page, app }) => {
    await app.signUp();
    await toPositionStep(page);

    const input = page.getByPlaceholder('Adresse ou ville…');
    await input.tap();
    await input.fill('Bellecour');
    await page.getByRole('option', { name: 'Place Bellecour 69002 Lyon' }).tap();

    await finishOnboarding(page);
    await expect(page.getByTestId('hero-cheapest')).toBeVisible();
    await page.getByRole('link', { name: 'Voir la carte' }).tap();
    await expectMapWithStations(page);

    // Relaunch: the user stays past the onboarding.
    await page.reload();
    await expectMapWithStations(page);
  });

  test('onboarding: the keyboard "Rechercher"/Enter key picks the first match', async ({ page, app }) => {
    await app.signUp();
    await toPositionStep(page);

    const input = page.getByPlaceholder('Adresse ou ville…');
    await input.fill('Place Bellecour Lyon');
    await input.press('Enter'); // before suggestions even show up
    await finishOnboarding(page);

    await app.tab('Carte').tap();
    await expectMapWithStations(page);
  });

  test('an address with no match says so instead of doing nothing', async ({ page, app }) => {
    await page.route(/api-adresse\.data\.gouv\.fr.*zzzz/, (route) =>
      route.fulfill({ json: { features: [] }, headers: { 'access-control-allow-origin': '*' } }),
    );
    await app.signUp();
    await toPositionStep(page);

    const input = page.getByPlaceholder('Adresse ou ville…');
    await input.fill('zzzz');
    await input.press('Enter');
    await expect(page.getByRole('alert')).toHaveText(/Aucune adresse trouvée/);
    await expect(page.getByTestId('onboarding-screen')).toBeVisible();
  });

  test('map tab without a position: an address typed with Enter opens the map', async ({ page, app }) => {
    await page.context().clearPermissions();
    await app.signUp();
    await page.getByRole('button', { name: 'Passer' }).tap();
    await app.tab('Carte').tap();
    // Home shows the same "Où es-tu ?" prompt: wait for the map tab's own one, or the input
    // filled while the lazy MapScreen chunk loads is replaced by a fresh, empty one.
    const mapPrompt = page.locator('.map-screen--empty');
    await expect(mapPrompt.getByText('Où es-tu ?')).toBeVisible();

    const input = mapPrompt.getByPlaceholder('Adresse ou ville…');
    await input.fill('Bellecour');
    await input.press('Enter');
    await expectMapWithStations(page);
  });
});

test.describe('Position · géolocalisation', () => {
  test('refused: clear help, then the address fallback leads to the map', async ({ page, app }) => {
    await page.context().clearPermissions();
    await app.signUp();
    await toPositionStep(page);

    await page.getByRole('button', { name: 'Activer la localisation' }).tap();
    await expect(page.getByRole('alert')).toContainText('Position refusée');
    await expect(page.getByRole('button', { name: 'Activer la localisation' })).toBeEnabled();

    await page.getByPlaceholder('Adresse ou ville…').fill('Bellecour');
    await page.getByRole('option', { name: 'Place Bellecour 69002 Lyon' }).tap();
    await finishOnboarding(page);
    await app.tab('Carte').tap();
    await expectMapWithStations(page);
  });

  test('no network position (Wi-Fi off): retries with GPS and succeeds', async ({ page, app }) => {
    await page.addInitScript(() => {
      const calls: boolean[] = [];
      (window as unknown as { __geoCalls: boolean[] }).__geoCalls = calls;
      navigator.geolocation.getCurrentPosition = (ok, ko, options) => {
        const gps = options?.enableHighAccuracy === true;
        calls.push(gps);
        setTimeout(() => {
          if (gps) ok({ coords: { latitude: 45.764, longitude: 4.8357 } } as GeolocationPosition);
          else ko?.({ code: 2, message: 'kCLErrorLocationUnknown' } as GeolocationPositionError);
        }, 50);
      };
    });
    await app.signUp();
    await toPositionStep(page);

    await page.getByRole('button', { name: 'Activer la localisation' }).tap();
    await finishOnboarding(page);
    expect(await page.evaluate(() => (window as unknown as { __geoCalls: boolean[] }).__geoCalls)).toEqual([false, true]);
    await expect(page.getByTestId('hero-cheapest')).toBeVisible();
  });

  test('home without a position offers a visible "Activer la localisation" button', async ({ page, app }) => {
    await app.signUp();
    await page.getByRole('button', { name: 'Passer' }).tap();
    await expect(page.getByText('Où es-tu ?')).toBeVisible();

    await page.getByRole('button', { name: 'Activer la localisation' }).tap();
    await expect(page.getByTestId('hero-cheapest')).toBeVisible();
    await app.tab('Carte').tap();
    await expectMapWithStations(page);
  });
});
