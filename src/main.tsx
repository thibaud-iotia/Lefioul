import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/global.css';
import { App } from './app/App';
import { createServices } from './app/services';
import { createQueryClient } from './app/queryClient';
import { registerSW } from 'virtual:pwa-register';
import { setupPwa } from './app/pwa';
import { installViewportFix } from './app/viewport';

// iOS 26 home-screen app reports a too-short viewport: size the page to the real screen.
installViewportFix();

// Keep installed clients on the latest deploy (no-op stub when the PWA is disabled / in dev).
setupPwa({ register: registerSW });

// Apply the stored theme before React renders → no light/dark flash on launch.
try {
  const raw = Object.keys(localStorage).find((k) => k.startsWith('lefioul:prefs-mirror:'));
  const theme = raw ? (JSON.parse(localStorage.getItem(raw)!) as { theme?: string }).theme : undefined;
  const dark = theme === 'dark' || ((!theme || theme === 'system') && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('theme-dark', dark);
} catch {
  /* storage unavailable */
}

// No top-level await: lazy route chunks import shared code from this entry chunk, and a
// TLA in the entry can stall those dynamic imports (observed in Chromium under load).
void createServices().then((services) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App services={services} queryClient={createQueryClient()} />
    </StrictMode>,
  );
});
