import { test, expect } from './fixtures/app';

const bodyBg = (page: import('@playwright/test').Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test.describe('Thèmes light / dark', () => {
  test('follows the system theme by default', async ({ page, app }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await app.ready();
    await expect(page.locator('html')).toHaveClass(/theme-dark/);
    expect(await bodyBg(page)).toBe('rgb(8, 8, 12)'); // --ink-950

    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).not.toHaveClass(/theme-dark/);
    expect(await bodyBg(page)).toBe('rgb(247, 247, 251)'); // --gray-50
  });

  test('explicit choice overrides the system and survives reloads', async ({ page, app }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await app.ready();
    await app.tab('Profil').click();
    await page.getByLabel('Thème').selectOption('dark');
    await expect(page.locator('html')).toHaveClass(/theme-dark/);

    await page.reload();
    await expect(page.locator('html')).toHaveClass(/theme-dark/);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#08080C');

    // Dark tokens from the dark mockups are applied to cards.
    await app.tab('Liste').click();
    const cardBg = await page.getByTestId('station-item').first().evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(cardBg).toBe('rgb(25, 25, 38)'); // --ink-800
  });
});
