import type { Page } from '@playwright/test';
import { test, expect } from './fixtures/app';

/** Gap (px) between the tab bar and the viewport bottom, the document's own scroll range, and the content/bar seam. */
async function measure(page: Page) {
  return page.evaluate(() => {
    const bar = document.querySelector('.tabbar')!.getBoundingClientRect();
    const content = document.querySelector('[data-testid="tab-shell-content"]')!.getBoundingClientRect();
    const root = document.scrollingElement!;
    return {
      gapBelowBar: innerHeight - bar.bottom,
      barWidth: bar.width,
      documentScrollRange: root.scrollHeight - root.clientHeight,
      contentEndsAtBar: Math.abs(content.bottom - bar.top) < 1,
      viewportWidth: innerWidth,
    };
  });
}

async function expectBarPinned(page: Page) {
  const m = await measure(page);
  expect(m.gapBelowBar).toBeCloseTo(0, 0);
  expect(m.barWidth).toBe(m.viewportWidth);
  // The document never scrolls: only the content area does, so nothing can move the bar.
  expect(m.documentScrollRange).toBeLessThanOrEqual(0);
  // Content stops at the bar → the last row is never hidden underneath it.
  expect(m.contentEndsAtBar).toBe(true);
}

/** Scrolls the shell's content area to its end, like a finger swipe would. */
async function scrollContentToEnd(page: Page) {
  await page.getByTestId('tab-shell-content').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
}

const TABS = [
  { tab: 'Accueil', screen: 'home-screen' },
  { tab: 'Carte', screen: 'map-screen' },
  { tab: 'Liste', screen: 'list-screen' },
  { tab: 'Favoris', screen: 'favorites-screen' },
  { tab: 'Profil', screen: 'profile-screen' },
] as const;

test.describe('Tab bar stays pinned to the bottom of the screen', () => {
  test.beforeEach(async ({ app }) => {
    await app.ready();
  });

  for (const { tab, screen } of TABS) {
    test(`${tab}: pinned at the top and at the end of the content`, async ({ app, page }) => {
      await app.tab(tab).click();
      await expect(page.getByTestId(screen)).toBeVisible();
      await expectBarPinned(page);
      await scrollContentToEnd(page);
      await expectBarPinned(page);
    });
  }

  test('home taller than the screen (short viewport): content scrolls, bar stays put', async ({ page }) => {
    const { width } = page.viewportSize()!;
    await page.setViewportSize({ width, height: 480 });
    await expect(page.getByTestId('hero-cheapest')).toBeVisible();

    const content = page.getByTestId('tab-shell-content');
    expect(await content.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await expectBarPinned(page);

    await scrollContentToEnd(page);
    await expectBarPinned(page);
    // Last home element is fully visible above the bar.
    const actions = await page.locator('.home__actions').boundingBox();
    const bar = await page.locator('.tabbar').boundingBox();
    expect(actions!.y + actions!.height).toBeLessThanOrEqual(bar!.y);
  });

  test('home shorter than a tall screen: bar still at the very bottom', async ({ page }) => {
    const { width } = page.viewportSize()!;
    await page.setViewportSize({ width, height: 1100 });
    await expect(page.getByTestId('hero-cheapest')).toBeVisible();
    await expectBarPinned(page);
  });

  test('switching tabs starts the next screen at the top', async ({ app, page }) => {
    const { width } = page.viewportSize()!;
    await page.setViewportSize({ width, height: 480 });
    await expect(page.getByTestId('hero-cheapest')).toBeVisible();
    await scrollContentToEnd(page);
    expect(await page.getByTestId('tab-shell-content').evaluate((el) => el.scrollTop)).toBeGreaterThan(0);

    await app.tab('Profil').click();
    await expect(page.getByTestId('profile-screen')).toBeVisible();
    expect(await page.getByTestId('tab-shell-content').evaluate((el) => el.scrollTop)).toBe(0);
    await expectBarPinned(page);
  });
});
