// Renders the app icon (from the "Icone App" Claude Design file) to PNGs with Playwright.
// iOS applies its own rounded mask, so icons are full-bleed squares without transparency.
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

const html = (size) => `<!doctype html><html><body style="margin:0">
<div style="width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;
  background:radial-gradient(circle at 85% 8%,rgba(255,61,87,.6),transparent 55%),
  radial-gradient(circle at 8% 95%,rgba(18,209,142,.5),transparent 55%),#0B0B12">
  <svg viewBox="0 0 100 100" style="width:72%;height:72%">
    <defs><linearGradient id="p" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF6E83"/><stop offset="1" stop-color="#F5254A"/></linearGradient></defs>
    <ellipse cx="50" cy="88" rx="17" ry="4.5" fill="#12D18E" opacity=".85"/>
    <path d="M50 10C33 10 21 23 21 39c0 21 29 46 29 46s29-25 29-46C79 23 67 10 50 10Z" fill="url(#p)"/>
    <path d="M50 22S36 37 36 47a14 14 0 0 0 28 0C64 37 50 22 50 22Z" fill="#fff"/>
  </svg></div></body></html>`;

const targets = [
  ['apple-touch-icon.png', 180],
  ['icon-192.png', 192],
  ['icon-512.png', 512],
];

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch();
for (const [file, size] of targets) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(html(size));
  await page.screenshot({ path: path.join(outDir, file), omitBackground: false });
  await page.close();
  console.log(`✓ public/${file} (${size}px)`);
}
await browser.close();
