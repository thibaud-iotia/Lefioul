import { test, expect } from './fixtures/app';

test.describe('3b · Onboarding', () => {
  test('fuel → geolocation → install guide → home', async ({ page, app }) => {
    await app.signUp();
    await expect(page.getByText('Étape 1 · Carburant')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Quel carburant ?' })).toBeVisible();
    await expect(page.getByTestId('install-guide')).toBeVisible();

    await page.getByRole('button', { name: 'E10', exact: true }).click();
    await expect(page.getByRole('button', { name: 'E10', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Continuer' }).click();

    await expect(page.getByRole('heading', { name: 'Autoriser la position ?' })).toBeVisible();
    await page.getByRole('button', { name: 'Activer la localisation' }).click();

    await expect(page.getByText('Étape 3 · Installation')).toBeVisible();
    await page.getByRole('button', { name: "C'est parti" }).click();

    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(page.getByLabel('Carburant')).toHaveValue('e10');
  });

  test('skip, then set the location with an address', async ({ page, app }) => {
    await app.signUp();
    await page.getByRole('button', { name: 'Passer' }).click();
    await expect(page.getByText('Où es-tu ?')).toBeVisible();

    await page.getByPlaceholder('Adresse ou ville…').fill('Bellecour');
    await page.getByRole('option', { name: 'Place Bellecour 69002 Lyon' }).click();
    await expect(page.getByTestId('hero-cheapest')).toBeVisible();
  });
});
