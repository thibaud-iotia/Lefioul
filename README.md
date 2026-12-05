# LeFioul

Trouve la station la moins chère, près de toi. Web app React installable sur l'écran d'accueil iOS (Safari → Partager → « Sur l'écran d'accueil »), déployée sur GitHub Pages.

Maquettes : projet Claude Design « Maquettes Stations » (light + dark), design system Certflix.

## Stack

- React 19 + TypeScript + Vite 6, React Router 7 (`HashRouter` : GitHub Pages n'a pas de rewrites SPA)
- TanStack Query (cache serveur), Leaflet + tuiles Plan IGN (Géoplateforme, sans clé) (chargé à la demande)
- Prix en temps réel : [open data prix-carburants](https://data.economie.gouv.fr/explore/dataset/prix-des-carburants-en-france-flux-instantane-v2/) ; géocodage : [Base Adresse Nationale](https://adresse.data.gouv.fr/api-doc/adresse)
- Comptes, favoris, préférences, alertes : Supabase (repli sur des comptes locaux au navigateur s'il n'est pas configuré)
- PWA : manifest, icônes iOS, service worker Workbox (prix en stale-while-revalidate, tuiles en cache-first)
- Mises à jour : `src/app/pwa.ts` revérifie le service worker au retour au premier plan et toutes les heures, recharge la page dès qu'une nouvelle version s'active (sinon une app iOS écran d'accueil garde l'ancien bundle) et purge les anciens caches.

## Architecture (SOLID)

```
src/
  domain/          Règles métier pures (prix, distances, horaires, alertes). Aucune dépendance React/IO.
  ports/           Interfaces : StationRepository, AuthService, FavoritesRepository, … (DIP / ISP)
  infrastructure/  Adapters : OpenData, Supabase, Local (localStorage), BAN, Geolocation,
                   CachedStationRepository (décorateur : TTL + dédup + offline, OCP)
  app/             Composition root (createServices), providers, router, QueryClient
  features/        Écrans + hooks par fonctionnalité (auth, onboarding, home, map, list, station, favorites, profile)
  ui/              Design system porté (Button, Input, Switch, Badge, Tag, Avatar, Chip…) et composants station
  perf/            HOC withRenderProfiler + renderTracker, tests de perf
```

- **S** : chaque module a une responsabilité (mapper ≠ repository ≠ cache ≠ hook ≠ écran).
- **O** : le cache est un décorateur de `StationRepository` ; on ajoute un backend sans toucher l'UI.
- **L** : `LocalAuthService` et `SupabaseAuthService` sont interchangeables (mêmes tests e2e).
- **I** : ports petits et ciblés ; contexts séparés état / actions.
- **D** : l'UI dépend des ports via `ServicesProvider` ; seul `app/services.ts` connaît les implémentations.

Écrans : Accueil = 1c, Carte = 1a (tap sur un pin → fiche 2b), Liste = 1b, fiche station = 2a, Favoris = 2c, Profil = 3c, Connexion = 3a, Onboarding = 3b.

## Performance

- Code splitting par route, Leaflet et Supabase hors du chemin critique, préchargement en idle des onglets et de la carte.
- Tuiles de l'onglet Carte préchargées depuis l'accueil quand le téléphone est inactif (`src/features/map/tilePreload.ts`) : couche floue d'abord, couche nette seulement si le réseau est rapide, rien en mode économie de données (`navigator.connection.saveData`) ni en 2G. La carte s'ouvre alors nette d'emblée (bench : 1 requête à l'ouverture au lieu de 33). Coût : ~2 Mo par position nouvelle, gratuit ensuite (service worker, 14 jours). Mesure : `npm run bench:map` (`BENCH_HOME=cold,preload`).
- `React.memo` sur les lignes, callbacks stables (`useCallback`), sélecteurs `useMemo` (filtre/tri/meilleur prix), contexts séparés état/actions.
- Carte : instance Leaflet unique, markers diffés par id (seuls les markers modifiés sont redessinés).
- Cache en 4 niveaux : TanStack Query (mémoire, dédup) → `CachedStationRepository` (TTL 5 min, localStorage, repli hors ligne) → service worker → HTTP.
- `content-visibility: auto` sur les listes, polices en `display=swap`, thème appliqué avant le rendu (pas de flash).

## Démarrer

```bash
npm install
cp .env.example .env.local   # optionnel : clés Supabase
npm run dev
```

## Tests

```bash
npm test             # unitaires + perf (Vitest) : domaine, adapters, cache, nombre de rendus, budgets de calcul
npm run test:e2e     # Playwright sur un build de prod : iPhone (WebKit) + Android (Chromium), web vitals, cache
npm run lint && npm run typecheck
```

Tests de perf :
- `src/perf/rendering.perf.test.tsx` : basculer un favori re-rend 1 ligne sur 100 ; un re-render du parent n'en re-rend aucune ; tri mémoïsé ; 5 consommateurs → 1 seul appel réseau ; HOC profiler ; contexts séparés.
- `src/perf/compute.perf.test.ts` : budgets de calcul sur 5 000 stations.
- `tests/e2e/perf.spec.ts` : LCP < 2,5 s et CLS < 0,1 avec CPU ×4, budget JS, pas de Leaflet/Supabase sur l'écran de connexion, pas de refetch dans le TTL, relance sans réseau.

> Windows : certains antivirus (Avast/AVG, bouclier web) bloquent les navigateurs Playwright lancés en parallèle. Les e2e tournent donc avec 1 worker en local ; utilise `PW_WORKERS=4` si ta machine le permet.

## Supabase

1. Crée un projet Supabase, puis exécute `supabase/schema.sql` dans l'éditeur SQL (tables + RLS + `delete_user()`).
2. Authentication → URL Configuration : ajoute `https://thibaud-iotia.github.io/Lefioul/` aux Redirect URLs.
3. Google : active le provider dans Authentication → Providers.
4. GitHub → Settings → Secrets and variables → Actions : `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.

## Déploiement GitHub Pages

Settings → Pages → Source : **GitHub Actions**. Chaque push sur `main` lance lint, types, tests unitaires/perf, e2e, puis le build et le déploiement (`.github/workflows/deploy.yml`). Le base path vaut `/<nom-du-repo>/`.

## Limites connues

- Le flux open data ne donne pas les enseignes : la station est nommée « Ville · Rue ».
- Historique 30 jours : le flux ne donne que le prix courant, l'historique se construit avec les relevés faits sur l'appareil.
- Alertes : vérifiées à l'ouverture de l'app (bannière). De vraies notifications push iOS demandent un backend (ex. Supabase Edge Function + Web Push), pas inclus.
