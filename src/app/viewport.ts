/**
 * iOS 26 home-screen app viewport fix.
 *
 * Why: in an installed iOS 26 web app with `viewport-fit=cover` + `black-translucent`, WebKit
 * reports a layout viewport shorter than the screen by about the status-bar height (innerHeight,
 * 100%, 100vh and 100dvh all read e.g. 797 on an 844 pt screen; WebKit bug 301108). A
 * `position: fixed; bottom: 0` element is laid out against that viewport, but WebKit only uses
 * the short viewport when the document is no taller than it. So the tab bar left an empty band
 * below it on screens whose content fits (home) and was fine on long, scrolling ones (list).
 *
 * Fix: size the root element to the real screen height (from `screen`, which is right) so the
 * document always covers the whole screen. On devices without the bug this equals the viewport
 * height, so nothing changes there.
 */

export interface ViewportMetrics {
  /** `navigator.standalone`: true only in an iOS home-screen app. */
  standalone: boolean | undefined;
  screenWidth: number;
  screenHeight: number;
  innerWidth: number;
  innerHeight: number;
}

/** A gap larger than this is not the status-bar bug (e.g. a window that is not full screen). */
export const MAX_VIEWPORT_GAP = 100;
export const APP_HEIGHT_VAR = '--app-h';

/** Full-screen height in CSS px to give the document, or null when no correction applies. */
export function fullScreenHeight(m: ViewportMetrics): number | null {
  if (m.standalone !== true) return null;
  const long = Math.max(m.screenWidth, m.screenHeight);
  const short = Math.min(m.screenWidth, m.screenHeight);
  // iOS keeps `screen` in portrait axes: pick the axes of the current orientation.
  const portrait = m.innerHeight >= m.innerWidth;
  const width = portrait ? short : long;
  const height = portrait ? long : short;
  if (Math.abs(m.innerWidth - width) > 1) return null; // not a full-screen window (iPad Split View…)
  const gap = height - m.innerHeight;
  if (gap < 0 || gap > MAX_VIEWPORT_GAP) return null;
  return height;
}

function readMetrics(win: Window): ViewportMetrics {
  return {
    standalone: (win.navigator as Navigator & { standalone?: boolean }).standalone,
    screenWidth: win.screen.width,
    screenHeight: win.screen.height,
    innerWidth: win.innerWidth,
    innerHeight: win.innerHeight,
  };
}

/** Keeps `--app-h` on <html> in sync with the real screen height. Returns a cleanup function. */
export function installViewportFix(win: Window = window): () => void {
  const root = win.document.documentElement;
  const apply = () => {
    const height = fullScreenHeight(readMetrics(win));
    if (height === null) root.style.removeProperty(APP_HEIGHT_VAR);
    else root.style.setProperty(APP_HEIGHT_VAR, `${height}px`);
  };
  apply();
  win.addEventListener('resize', apply);
  win.addEventListener('orientationchange', apply);
  return () => {
    win.removeEventListener('resize', apply);
    win.removeEventListener('orientationchange', apply);
  };
}
