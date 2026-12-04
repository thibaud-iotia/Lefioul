import { test as base, expect, type Page } from '@playwright/test';
import { STATIONS } from './stations';

const PNG_1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

export interface ApiStats {
  stationRequests: number;
}

/** Mocks every external service so tests are deterministic and offline-safe. */
export async function mockNetwork(page: Page, stats: ApiStats = { stationRequests: 0 }) {
  await page.route('https://data.economie.gouv.fr/**', async (route) => {
    stats.stationRequests += 1;
    const where = new URL(route.request().url()).searchParams.get('where') ?? '';
    const ids = [...where.matchAll(/id=(\d+)/g)].map((m) => Number(m[1]));
    const results = ids.length ? STATIONS.filter((s) => ids.includes(s.id)) : STATIONS;
    await route.fulfill({ json: { total_count: results.length, results }, headers: { 'access-control-allow-origin': '*' } });
  });
  await page.route('https://api-adresse.data.gouv.fr/**', (route) =>
    route.fulfill({
      json: {
        features: [
          { properties: { label: 'Place Bellecour 69002 Lyon' }, geometry: { coordinates: [4.8320, 45.7578] } },
          { properties: { label: 'Lyon Part-Dieu 69003 Lyon' }, geometry: { coordinates: [4.8590, 45.7605] } },
        ],
      },
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  await page.route(/data\.geopf\.fr\/wmts/, (route) =>
    route.fulfill({ body: PNG_1x1, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } }),
  );
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.fulfill({ body: '', contentType: 'text/css' }));
  return stats;
}

export class AppPage {
  constructor(readonly page: Page) {}

  // Each test runs in a fresh browser context (isolated localStorage) → a fixed e-mail is safe.
  async signUp(email = 'sam@mail.com', password = 'secret1') {
    await this.page.goto('./');
    await expect(this.page.getByTestId('auth-screen')).toBeVisible();
    await this.page.getByRole('button', { name: 'Créer un compte' }).click();
    await this.page.getByPlaceholder('E-mail').fill(email);
    await this.page.getByPlaceholder('Mot de passe').fill(password);
    await this.page.getByRole('button', { name: 'Créer mon compte' }).click();
    await expect(this.page.getByTestId('onboarding-screen')).toBeVisible();
    return { email, password };
  }

  async completeOnboarding(fuel = 'Gazole') {
    await this.page.getByRole('button', { name: fuel, exact: true }).click();
    await this.page.getByRole('button', { name: 'Continuer' }).click();
    await this.page.getByRole('button', { name: 'Activer la localisation' }).click();
    await this.page.getByRole('button', { name: "C'est parti" }).click();
    await expect(this.page.getByTestId('home-screen')).toBeVisible();
  }

  /** Signed-up, onboarded user on the home screen. */
  async ready() {
    const creds = await this.signUp();
    await this.completeOnboarding();
    return creds;
  }

  tab(name: 'Accueil' | 'Carte' | 'Liste' | 'Favoris' | 'Profil') {
    return this.page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name });
  }
}

export const test = base.extend<{ app: AppPage; api: ApiStats }>({
  api: async ({ page }, use) => {
    await use(await mockNetwork(page));
  },
  app: async ({ page, api: _api }, use) => {
    await use(new AppPage(page));
  },
});

export { expect };
