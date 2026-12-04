import { afterEach, describe, expect, it } from 'vitest';
import { APP_HEIGHT_VAR, fullScreenHeight, installViewportFix, type ViewportMetrics } from './viewport';

// iPhone 16 (393 × 852 pt), home-screen app hit by the iOS 26 bug: viewport short by the status bar.
const IPHONE_16_BUGGY: ViewportMetrics = { standalone: true, screenWidth: 393, screenHeight: 852, innerWidth: 393, innerHeight: 793 };

describe('fullScreenHeight', () => {
  it('returns the real screen height when the iOS 26 home-screen viewport comes up short', () => {
    expect(fullScreenHeight(IPHONE_16_BUGGY)).toBe(852);
    // Measured on device in the WebKit 301108 reports: 797 reported on an 844 pt screen.
    expect(fullScreenHeight({ standalone: true, screenWidth: 390, screenHeight: 844, innerWidth: 390, innerHeight: 797 })).toBe(844);
  });

  it('is a no-op value on a correct home-screen viewport', () => {
    expect(fullScreenHeight({ ...IPHONE_16_BUGGY, innerHeight: 852 })).toBe(852);
  });

  it('uses the landscape axes when the phone is rotated', () => {
    expect(fullScreenHeight({ ...IPHONE_16_BUGGY, innerWidth: 852, innerHeight: 380 })).toBe(393);
  });

  it('does nothing outside an iOS home-screen app (Safari tab, Android, desktop)', () => {
    expect(fullScreenHeight({ ...IPHONE_16_BUGGY, standalone: false })).toBeNull();
    expect(fullScreenHeight({ ...IPHONE_16_BUGGY, standalone: undefined })).toBeNull();
  });

  it('does nothing when the window is not full screen or the gap is not the status-bar bug', () => {
    // iPad Split View: window narrower than the screen.
    expect(fullScreenHeight({ standalone: true, screenWidth: 820, screenHeight: 1180, innerWidth: 507, innerHeight: 1180 })).toBeNull();
    expect(fullScreenHeight({ ...IPHONE_16_BUGGY, innerHeight: 600 })).toBeNull();
    expect(fullScreenHeight({ ...IPHONE_16_BUGGY, innerHeight: 900 })).toBeNull();
  });
});

describe('installViewportFix', () => {
  let cleanup: (() => void) | undefined;
  afterEach(() => {
    cleanup?.();
    document.documentElement.style.removeProperty(APP_HEIGHT_VAR);
  });

  function fakeWindow(m: ViewportMetrics) {
    const target = new EventTarget();
    return Object.assign(target, {
      document,
      navigator: { standalone: m.standalone },
      screen: { width: m.screenWidth, height: m.screenHeight },
      innerWidth: m.innerWidth,
      innerHeight: m.innerHeight,
    }) as unknown as Window & ViewportMetrics & { innerWidth: number; innerHeight: number };
  }

  it('sets --app-h on <html> and follows rotation', () => {
    const win = fakeWindow(IPHONE_16_BUGGY);
    cleanup = installViewportFix(win);
    expect(document.documentElement.style.getPropertyValue(APP_HEIGHT_VAR)).toBe('852px');

    Object.assign(win, { innerWidth: 852, innerHeight: 380 });
    win.dispatchEvent(new Event('orientationchange'));
    expect(document.documentElement.style.getPropertyValue(APP_HEIGHT_VAR)).toBe('393px');
  });

  it('leaves the page alone outside a home-screen app', () => {
    cleanup = installViewportFix(fakeWindow({ ...IPHONE_16_BUGGY, standalone: undefined }));
    expect(document.documentElement.style.getPropertyValue(APP_HEIGHT_VAR)).toBe('');
  });
});
