import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  Squares2X2Icon,
  PaperAirplaneIcon,
  ArchiveBoxIcon,
  ChartBarSquareIcon,
  ClipboardDocumentListIcon,
  DocumentChartBarIcon,
  UserGroupIcon,
  ArrowRightOnRectangleIcon,
  Bars3Icon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { useSession } from './identity/session';
import { shortOffice } from './lib/api';
import { BrandLockup } from './components/brand-lockup';
const links = [
  ['/', 'Dashboard', Squares2X2Icon],
  ['/send', 'Send Document', PaperAirplaneIcon],
  ['/archive', 'Archive', ArchiveBoxIcon],
  ['/my-activity', 'My Activity', ClipboardDocumentListIcon],
  ['/metrics', 'Metrics', ChartBarSquareIcon],
  ['/reports', 'Reports', DocumentChartBarIcon],
  ['/users', 'Manage Users', UserGroupIcon],
] as const;
export function Layout() {
  const { user, logout } = useSession(),
    [open, setOpen] = useState(false),
    [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 760px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 760px)');
    const change = () => setNarrow(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);
  const closeNavigation = () => {
    setOpen(false);
    if (narrow)
      requestAnimationFrame(() => document.getElementById('main')?.focus({ preventScroll: true }));
  };
  return (
    <div className="app-shell">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="mobile-brand">
        <BrandLockup />
        <button
          type="button"
          className="mobile-menu button button-quiet"
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
          aria-controls="navigation"
          onClick={() => setOpen(!open)}
        >
          {open ? (
            <XMarkIcon width={24} height={24} aria-hidden="true" />
          ) : (
            <Bars3Icon width={24} height={24} aria-hidden="true" />
          )}
        </button>
      </header>
      {open && (
        <button
          className="sidebar-backdrop"
          aria-label="Close menu"
          onClick={() => setOpen(false)}
        />
      )}
      <aside
        className={'sidebar' + (open ? ' sidebar-open' : '')}
        id="navigation"
        inert={narrow && !open}
        aria-hidden={narrow && !open ? true : undefined}
      >
        <div className="brand">
          <BrandLockup />
          <span>PERPI DRS</span>
        </div>
        <nav aria-label="Main navigation">
          {links
            .filter((_, index) => index < 4 || user?.role === 'superadmin')
            .map(([path, label, Icon]) => (
              <NavLink key={path} to={path} end={path === '/'} onClick={closeNavigation}>
                <Icon width={22} height={22} aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="user-avatar" aria-hidden="true">
            {user?.fullName
              .split(' ')
              .slice(0, 2)
              .map((part) => part[0])
              .join('')}
          </div>
          <div className="user-details">
            <strong>{user?.fullName}</strong>
            <span>{shortOffice(user?.office || '')}</span>
          </div>
          <button onClick={logout} className="sign-out">
            <ArrowRightOnRectangleIcon width={18} height={18} aria-hidden="true" />
            Sign out
          </button>
        </div>
      </aside>
      <main id="main" className="workspace" tabIndex={-1} inert={narrow && open}>
        <Outlet />
      </main>
    </div>
  );
}
