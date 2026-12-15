import React from 'react';
import { Globe, Home, Leaf } from 'lucide-react';
import type { AppView } from '../types';

interface HeaderProps {
  currentView: AppView;
  setCurrentView: (view: AppView) => void;
  salonName: string;
  brandName?: string;
  published?: boolean;
  onBuildWebsiteClick?: () => void;
  onPreviewToggle?: () => void;
  onNavigateModule?: (moduleId: number) => void;
  onLogout?: () => void | Promise<void>;
  userLabel?: string;
  settings?: React.ReactNode;
}

const modules = [
  { id: 20, label: 'Bookings' },
  { id: 21, label: 'Payments' },
  { id: 26, label: 'Customers' },
  { id: 1, label: 'Profile' },
];

const menuItem = 'flex min-h-11 items-center rounded-lg px-3 text-left text-sm font-medium hover:bg-slate-100';

export const Header: React.FC<HeaderProps> = ({
  currentView, setCurrentView, salonName, brandName, published, onBuildWebsiteClick, onPreviewToggle,
  onNavigateModule, onLogout, userLabel, settings,
}) => {
  const menu = React.useRef<HTMLDetailsElement>(null);
  const close = () => { if (menu.current) menu.current.open = false; };
  const navigate = (view: AppView) => { close(); setCurrentView(view); };
  const build = () => { close(); if (onBuildWebsiteClick) onBuildWebsiteClick(); else setCurrentView('wizard'); };

  return <header id="global-nav" className="border-b border-slate-200 bg-white">
    <nav aria-label="Workspace navigation" className="relative mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 sm:px-6">
      {/* The brand opens the in-workspace dashboard, so it is named after that
          view: "Home" alone is reserved for the platform-root link below. */}
      <button type="button" className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left sm:flex-none" onClick={() => navigate('dashboard')} title={salonName} aria-label="Open workspace dashboard">
        <Leaf aria-hidden="true" className="size-7 shrink-0 rounded-lg bg-emerald-700 p-1 text-white" />
        <span className="workspace-brand-text truncate font-bold">{brandName || 'Nexora Salon'}</span>
      </button>
      <div className="order-last flex w-full flex-wrap items-center gap-2 sm:order-none sm:w-auto sm:flex-1">
        <button type="button" data-testid="header-nav-owner" aria-current={currentView === 'wizard' ? 'page' : undefined} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-700 px-3 text-sm font-semibold text-white hover:bg-emerald-800" onClick={build}>
          <Globe aria-hidden="true" className="size-4" />{published ? 'Edit Website' : 'Create Your Website'}
        </button>
        <button type="button" data-testid="header-nav-preview" className="min-h-11 rounded-xl px-3 text-sm font-semibold hover:bg-slate-100" aria-current={currentView === 'preview' ? 'page' : undefined} onClick={() => { close(); if(onPreviewToggle)onPreviewToggle(); else navigate(currentView==='preview'?'wizard':'preview'); }}>
          {currentView === 'preview' ? 'Back to Editing' : 'Preview Draft'}
        </button>
      </div>
      {/* Plain anchor to the platform root: a full navigation that preserves
          the signed-in session and never opens a checkout or billing flow.
          ?public=1 keeps the landing page visible for signed-in owners —
          without it the root would restore the workspace after hydration. */}
      <a href="/?public=1" data-testid="header-nav-home" className={`${menuItem} gap-2`}>
        <Home aria-hidden="true" className="size-4 shrink-0" />Home
      </a>
      {onNavigateModule && <div className="hidden items-center gap-1 lg:flex">
        {modules.slice(0, 3).map(({ id, label }) => <button type="button" key={id} data-testid={`header-action-${id}`} className={menuItem} onClick={() => { close(); onNavigateModule(id); }}>{label}</button>)}
      </div>}
      <details ref={menu} className="group" onKeyDown={event => { if (event.key === 'Escape' && menu.current?.open) { close(); menu.current.querySelector('summary')?.focus(); } }}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-xl border border-slate-200 px-3 text-sm font-semibold hover:bg-slate-50">Menu</summary>
        <div className="absolute right-3 top-[3.5rem] z-50 grid max-h-[70dvh] w-[min(19rem,calc(100%-1.5rem))] gap-1 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-lg sm:right-6">
          <button type="button" data-testid="header-nav-dashboard" aria-current={currentView === 'dashboard' ? 'page' : undefined} className={menuItem} onClick={() => navigate('dashboard')}>Dashboard</button>
          {onNavigateModule && modules.map(({ id, label }) => <button type="button" key={id} data-testid={`header-menu-${id}`} className={id === 1 ? menuItem : `${menuItem} lg:hidden`} onClick={() => { close(); onNavigateModule(id); }}>{label}</button>)}
          <a href="/?public=1" data-testid="header-menu-home" className={`${menuItem} gap-2`}><Home aria-hidden="true" className="size-4 shrink-0" />Home</a>
          {(settings || onLogout) && <section className="mt-1 grid gap-1 border-t border-slate-200 pt-2" aria-label="Account settings">
            <p className="break-words px-3 py-1 text-xs font-semibold text-slate-600">Settings{userLabel && <span className="ml-2 font-normal">{userLabel}</span>}</p>
            {settings}
            {onLogout && <button type="button" data-testid="header-logout" className={`${menuItem} text-rose-700`} onClick={() => { close(); void onLogout(); }}>Sign out</button>}
          </section>}
        </div>
      </details>
    </nav>
  </header>;
};
