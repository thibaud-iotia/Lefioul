import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { HashRouter, Navigate, Outlet, Route, Routes } from 'react-router';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { ServicesProvider } from './ServicesContext';
import type { Services } from './services';
import { AuthProvider } from '../features/auth/AuthProvider';
import { withAuthGuard } from '../features/auth/withAuthGuard';
import { LocationProvider } from '../features/location/LocationProvider';
import { ThemeController } from '../features/theme/ThemeController';
import { SplashScreen, TabShell } from '../ui/layout';
import HomeScreen from '../features/home/HomeScreen';

// Route-level code splitting. Home is eager (first paint); the rest loads on demand.
const loaders = {
  map: () => import('../features/map/MapScreen'),
  list: () => import('../features/list/ListScreen'),
  favorites: () => import('../features/favorites/FavoritesScreen'),
  profile: () => import('../features/profile/ProfileScreen'),
  station: () => import('../features/station/StationDetailScreen'),
};
const AuthScreen = lazy(() => import('../features/auth/AuthScreen'));
const OnboardingScreen = lazy(() => import('../features/onboarding/OnboardingScreen'));
const MapScreen = lazy(loaders.map);
const ListScreen = lazy(loaders.list);
const FavoritesScreen = lazy(loaders.favorites);
const ProfileScreen = lazy(loaders.profile);
const StationDetailScreen = lazy(loaders.station);

/** Once the home screen is idle, fetch the other tabs so switching is instant (no Suspense flash). */
function usePrefetchRoutes() {
  useEffect(() => {
    const run = () => Object.values(loaders).forEach((load) => void load());
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(run, { timeout: 3000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = setTimeout(run, 1200);
    return () => clearTimeout(id);
  }, []);
}

function TabsLayout() {
  usePrefetchRoutes();
  return (
    <TabShell>
      <Suspense fallback={<SplashScreen />}>
        <Outlet />
      </Suspense>
    </TabShell>
  );
}

const GuardedTabs = withAuthGuard(TabsLayout);
const GuardedStation = withAuthGuard(StationDetailScreen);
const GuardedOnboarding = withAuthGuard(OnboardingScreen, { requireOnboarding: false });

export function AppRoutes() {
  return (
    <Suspense fallback={<SplashScreen />}>
      <Routes>
        <Route path="/auth" element={<AuthScreen />} />
        <Route path="/onboarding" element={<GuardedOnboarding />} />
        <Route path="/station/:id" element={<GuardedStation />} />
        <Route element={<GuardedTabs />}>
          <Route index element={<HomeScreen />} />
          <Route path="map" element={<MapScreen />} />
          <Route path="list" element={<ListScreen />} />
          <Route path="favorites" element={<FavoritesScreen />} />
          <Route path="profile" element={<ProfileScreen />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

/** Provider tree shared by the app and the tests. */
export function AppProviders({ services, queryClient, children }: { services: Services; queryClient: QueryClient; children: ReactNode }) {
  return (
    <ServicesProvider services={services}>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <LocationProvider>
            <ThemeController />
            {children}
          </LocationProvider>
        </AuthProvider>
      </QueryClientProvider>
    </ServicesProvider>
  );
}

export function App({ services, queryClient }: { services: Services; queryClient: QueryClient }) {
  return (
    <AppProviders services={services} queryClient={queryClient}>
      {/* HashRouter: GitHub Pages has no SPA rewrites, deep links must live after the # */}
      <HashRouter>
        <AppRoutes />
      </HashRouter>
    </AppProviders>
  );
}
