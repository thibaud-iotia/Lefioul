import { memo, useEffect, useRef, type ReactNode } from 'react';
import { NavLink } from 'react-router';
import { House, List, Map as MapIcon, Star, User } from 'lucide-react';
import './layout.css';

export function Screen({ children, tabs = false, flush = false, testId }: { children: ReactNode; tabs?: boolean; flush?: boolean; testId?: string }) {
  return (
    <main className={`screen${tabs ? ' screen--tabs' : ''}${flush ? ' screen--flush' : ''}`} data-testid={testId}>
      {children}
    </main>
  );
}

const TABS = [
  { to: '/', label: 'Accueil', Icon: House, end: true },
  { to: '/map', label: 'Carte', Icon: MapIcon, end: false },
  { to: '/list', label: 'Liste', Icon: List, end: false },
  { to: '/favorites', label: 'Favoris', Icon: Star, end: false },
  { to: '/profile', label: 'Profil', Icon: User, end: false },
] as const;

/** Never re-renders except on route change (memo + static config). */
export const TabBar = memo(function TabBar() {
  return (
    <nav className="tabbar" aria-label="Navigation principale">
      {TABS.map(({ to, label, Icon, end }) => (
        <NavLink key={to} to={to} end={end} className={({ isActive }) => `tabbar__item${isActive ? ' active' : ''}`}>
          <Icon size={20} strokeWidth={2} aria-hidden />
          {label}
        </NavLink>
      ))}
    </nav>
  );
});

export function AppIcon({ size = 72, radius = 20 }: { size?: number; radius?: number }) {
  return (
    <div className="app-icon" style={{ width: size, height: size, borderRadius: radius }} aria-hidden>
      <svg viewBox="0 0 100 100">
        <defs>
          <linearGradient id="lf-pin" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#FF6E83" />
            <stop offset="1" stopColor="#F5254A" />
          </linearGradient>
        </defs>
        <ellipse cx="50" cy="88" rx="17" ry="4.5" fill="#12D18E" opacity=".85" />
        <path d="M50 10C33 10 21 23 21 39c0 21 29 46 29 46s29-25 29-46C79 23 67 10 50 10Z" fill="url(#lf-pin)" />
        <path d="M50 22S36 37 36 47a14 14 0 0 0 28 0C64 37 50 22 50 22Z" fill="#fff" />
      </svg>
    </div>
  );
}

export function SplashScreen() {
  return (
    <div className="splash" role="status" aria-label="Chargement">
      <AppIcon />
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="state">
      <div className="state__title">{title}</div>
      {children}
      {action}
    </div>
  );
}

export function Skeleton({ height = 64, count = 1 }: { height?: number; count?: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="skeleton" style={{ height }} aria-hidden />
      ))}
    </>
  );
}

/** Native <dialog> (top-layer, focus trap, Esc to close) styled per DS Dialog. */
export function Dialog({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal?.();
    if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-label={title}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      {open && (
        <div className="dialog__body">
          <h2 className="dialog__title">{title}</h2>
          {children}
        </div>
      )}
    </dialog>
  );
}
