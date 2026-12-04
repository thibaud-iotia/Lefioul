import { test, expect } from './fixtures/app';

test.describe('Web app iOS (raccourci écran d’accueil)', () => {
  test('exposes the iOS home-screen meta tags and icon', async ({ page, request, app: _app }) => {
    await page.goto('./');
    await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute('content', 'yes');
    await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', 'LeFioul');
    await expect(page.locator('meta[name="apple-mobile-web-app-status-bar-style"]')).toHaveAttribute('content', 'black-translucent');
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content', /viewport-fit=cover/);

    const icon = await request.get('apple-touch-icon.png');
    expect(icon.ok()).toBeTruthy();
    expect(icon.headers()['content-type']).toContain('image/png');
  });

  test('ships a standalone manifest and a service worker', async ({ request }) => {
    const manifest = await (await request.get('manifest.webmanifest')).json();
    expect(manifest).toMatchObject({ name: 'LeFioul', display: 'standalone', lang: 'fr' });
    expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
    expect((await request.get('sw.js')).ok()).toBeTruthy();
  });

  test('inputs are ≥ 16px so iOS Safari does not zoom on focus', async ({ page, app: _app }) => {
    await page.goto('./');
    await expect(page.getByTestId('auth-screen')).toBeVisible();
    const sizes = await page.locator('input').evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)));
    expect(sizes.length).toBeGreaterThan(0);
    sizes.forEach((s) => expect(s).toBeGreaterThanOrEqual(16));
  });

  test('deep links work through the hash router (GitHub Pages has no rewrites)', async ({ page, app }) => {
    await app.ready();
    await page.goto('./#/station/69002001');
    await expect(page.getByTestId('station-screen')).toBeVisible();
  });
});
