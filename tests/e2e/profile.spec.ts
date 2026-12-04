import { test, expect } from './fixtures/app';
import { TITLES } from './fixtures/stations';

test.describe('3c · Profil + alertes de prix', () => {
  test.beforeEach(async ({ app }) => {
    await app.ready();
    await app.tab('Profil').click();
    await expect(app.page.getByTestId('profile-screen')).toBeVisible();
    await expect(app.tab('Profil')).toHaveAttribute('aria-current', 'page');
    await expect(app.tab('Accueil')).not.toHaveAttribute('aria-current', 'page');
  });

  test('shows identity and edits the display name', async ({ page }) => {
    await expect(page.getByText('Sam', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Modifier' }).click();
    await page.getByLabel('Prénom').fill('Alex');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByText('Alex', { exact: true })).toBeVisible();
  });

  test('preferences: fuel and radius apply to the app', async ({ page, app }) => {
    await page.getByLabel('Rayon de recherche').selectOption('2');
    await page.getByLabel('Carburant').selectOption('sp98');
    await app.tab('Accueil').click();
    await expect(page.getByTestId('hero-cheapest')).toContainText('La moins chère à 2 km');
    await expect(page.getByLabel('Carburant')).toHaveValue('sp98');
  });

  test('station alert created from the station page triggers an in-app banner', async ({ page, app }) => {
    await app.tab('Liste').click();
    await page.getByTestId('station-item').filter({ hasText: TITLES.nearest }).click();
    await page.getByRole('button', { name: 'Alerte prix' }).click();
    await page.getByLabel(/Me prévenir sous/).fill('1,75');
    await page.getByRole('button', { name: "Créer l'alerte" }).click();

    await page.getByRole('button', { name: 'Retour' }).click();
    await app.tab('Profil').click();
    const row = page.getByTestId('alert-row');
    await expect(row).toContainText(TITLES.nearest);
    await expect(row).toContainText('1,75 €');

    await app.tab('Accueil').click();
    await expect(page.getByTestId('alert-banner')).toContainText(`Alerte prix : ${TITLES.nearest} à 1,72 €`);

    await app.tab('Profil').click();
    await page.getByRole('switch', { name: `Alerte ${TITLES.nearest}` }).click();
    await app.tab('Accueil').click();
    await expect(page.getByTestId('alert-banner')).toHaveCount(0);
  });

  test('"Toute station < 5 km" alert', async ({ page }) => {
    const toggle = page.getByRole('switch', { name: /moins de 5 km/ });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.click();
    await page.getByLabel(/Me prévenir sous/).fill('1,70');
    await page.getByRole('button', { name: "Créer l'alerte" }).click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByText(/Sous 1,70 €/)).toBeVisible();
  });

  test('delete account returns to the login screen', async ({ page }) => {
    await page.getByRole('button', { name: 'Supprimer mon compte' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
    await expect(page.getByTestId('auth-screen')).toBeVisible();
  });
});
