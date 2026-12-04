import type { Page } from '@playwright/test';
import { test, expect } from './fixtures/app';

const TABS = [
  { tab: 'Accueil', screen: 'home-screen' },
  { tab: 'Carte', screen: 'map-screen' },
  { tab: 'Liste', screen: 'list-screen' },
  { tab: 'Favoris', screen: 'favorites-screen' },
  { tab: 'Profil', screen: 'profile-screen' },
] as const;

/**
 * Pretends to be an iOS home-screen app. `statusBarGap` > 0 reproduces the iOS 26 bug: the
 * reported viewport (innerHeight) is shorter than the real screen by about the status bar.
 */
async function emulateHomeScreenApp(page: Page, statusBarGap: number) {
  // Applied from the next load on: onboarding already ran as a browser tab (install guide included).
  await page.addInitScript((gap) => {
    Object.defineProperty(navigator, 'standalone', { get: () => true });
    Object.defineProperty(screen, 'width', { get: () => window.innerWidth });
    Object.defineProperty(screen, 'height', { get: () => window.innerHeight + gap });
  }, statusBarGap);
  await page.reload();
  await expect(page.getByTestId('home-screen')).toBeVisible();
}

async function expectBarAtViewportBottom(page: Page) {
  const gap = await page.evaluate(() => innerHeight - document.querySelector('.tabbar')!.getBoundingClientRect().bottom);
  expect(gap).toBeCloseTo(0, 0);
}

async function scrollToEnd(page: Page) {
  await page.evaluate(() => window.scrollTo(0, document.scrollingElement!.scrollHeight));
}

test.describe('Tab bar stays at the bottom of the screen', () => {
  test.beforeEach(async ({ app }) => {
    await app.ready();
  });

  for (const { tab, screen } of TABS) {
    test(`${tab}: at the bottom, at the top and at the end of the content`, async ({ app, page }) => {
      await app.tab(tab).click();
      await expect(page.getByTestId(screen)).toBeVisible();
      await expectBarAtViewportBottom(page);
      await scrollToEnd(page);
      await expectBarAtViewportBottom(page);
    });
  }

  test('home taller than the screen: the last row ends above the bar', async ({ page }) => {
    const { width } = page.viewportSize()!;
    await page.setViewportSize({ width, height: 480 });
    await expect(page.getByTestId('hero-cheapest')).toBeVisible();
    await scrollToEnd(page);
    await expectBarAtViewportBottom(page);
    const [actions, bar] = await Promise.all([page.locator('.home__actions').boundingBox(), page.locator('.tabbar').boundingBox()]);
    expect(actions!.y + actions!.height).toBeLessThanOrEqual(bar!.y);
  });

  test('outside a home-screen app the page keeps the viewport height', async ({ page }) => {
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--app-h'))).toBe('');
    const m = await page.evaluate(() => ({ html: document.documentElement.getBoundingClientRect().height, vh: innerHeight }));
    expect(m.html).toBe(m.vh);
  });
});

test.describe('iOS 26 home-screen app with a too-short viewport', () => {
  const GAP = 59; // iPhone 16 status bar

  test.beforeEach(async ({ app, page }) => {
    await app.ready();
    await emulateHomeScreenApp(page, GAP);
  });

  test('home (content fits the screen): the document covers the real screen height', async ({ page }) => {
    await expect(page.getByTestId('hero-cheapest')).toBeVisible();
    const m = await page.evaluate(() => ({
      appH: document.documentElement.style.getPropertyValue('--app-h'),
      screenH: screen.height,
      doc: document.scrollingElement!.scrollHeight,
      home: document.querySelector('[data-testid="home-screen"]')!.getBoundingClientRect().height,
    }));
    expect(m.appH).toBe(`${m.screenH}px`);
    // A document at least as tall as the screen is what makes WebKit pin fixed elements to the real bottom.
    expect(m.doc).toBeGreaterThanOrEqual(m.screenH);
    expect(m.home).toBeGreaterThanOrEqual(m.screenH);
  });

  test('map: fills the real screen down to the tab bar', async ({ app, page }) => {
    await app.tab('Carte').click();
    await expect(page.getByTestId('map-screen')).toBeVisible();
    const m = await page.evaluate(() => ({
      screenH: screen.height,
      doc: document.scrollingElement!.scrollHeight,
      map: document.querySelector('[data-testid="map-screen"]')!.getBoundingClientRect().height,
      bar: document.querySelector('.tabbar')!.getBoundingClientRect().height,
    }));
    expect(m.doc).toBeGreaterThanOrEqual(m.screenH);
    expect(Math.abs(m.map + m.bar - m.screenH)).toBeLessThanOrEqual(1);
  });
});

test.describe('iOS home-screen app with a correct viewport', () => {
  test('nothing changes: the home screen does not become scrollable', async ({ app, page }) => {
    await app.ready();
    await emulateHomeScreenApp(page, 0);
    const m = await page.evaluate(() => ({
      appH: document.documentElement.style.getPropertyValue('--app-h'),
      vh: innerHeight,
      range: document.scrollingElement!.scrollHeight - document.scrollingElement!.clientHeight,
    }));
    expect(m.appH).toBe(`${m.vh}px`);
    expect(m.range).toBeLessThanOrEqual(0);
    await expectBarAtViewportBottom(page);
  });
});
