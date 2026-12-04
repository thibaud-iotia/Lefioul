import { test, expect } from './fixtures/app';

test.describe('3a · Compte obligatoire', () => {
  test('redirects anonymous users to the login screen', async ({ page, app: _app }) => {
    await page.goto('./#/list');
    await expect(page.getByTestId('auth-screen')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'LeFioul' })).toBeVisible();
    await expect(page.getByText('Trouve la station la moins chère, près de toi.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Continuer avec Apple' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Continuer avec Google' })).toBeVisible();
  });

  test('sign up → onboarding, then sign out and sign in again', async ({ page, app }) => {
    const { email, password } = await app.signUp();
    await app.completeOnboarding();
    await expect(page.getByRole('heading', { name: /^Bonjour Sam/ })).toBeVisible();

    await app.tab('Profil').click();
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page.getByTestId('auth-screen')).toBeVisible();

    await page.getByPlaceholder('E-mail').fill(email);
    await page.getByPlaceholder('Mot de passe').fill(password);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    // Already onboarded → straight to home.
    await expect(page.getByTestId('home-screen')).toBeVisible();
  });

  test('shows errors for bad credentials and weak passwords', async ({ page, app: _app }) => {
    await page.goto('./');
    await page.getByPlaceholder('E-mail').fill('nobody@mail.com');
    await page.getByPlaceholder('Mot de passe').fill('whatever');
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page.getByRole('alert')).toHaveText('E-mail ou mot de passe incorrect');

    await page.getByRole('button', { name: 'Créer un compte' }).click();
    await page.getByPlaceholder('Mot de passe').fill('123');
    await page.getByRole('button', { name: 'Créer mon compte' }).click();
    await expect(page.getByRole('alert')).toHaveText('Mot de passe : 6 caractères minimum');
  });

  test('session persists across reloads (home-screen app relaunch)', async ({ page, app }) => {
    await app.ready();
    await page.reload();
    await expect(page.getByTestId('home-screen')).toBeVisible();
  });
});
