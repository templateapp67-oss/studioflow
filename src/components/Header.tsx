import React from 'react';
import { Globe, Home, Leaf } from 'lucide-react';
import type { AppView } from '../types';

interface HeaderProps {
  currentView: AppView;
  setCurrentView: (view: AppView) => void;
  salonName: string;
  brandName?: string;
  canCreateWebsite?: boolean;
  websiteUrl?: string;
  onOpenWorkspace?: () => void;
  onBuildWebsiteClick?: () => void;
  onPreviewWebsite?: () => void;
  onNavigateModule?: (moduleId: number) => void;
  onLogout?: () => void | Promise<void>;
  onNavigateHome?: () => void | Promise<void>;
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
  currentView, setCurrentView, salonName, brandName, websiteUrl, canCreateWebsite = !websiteUrl, onOpenWorkspace, onBuildWebsiteClick, onPreviewWebsite,
  onNavigateModule, onLogout, onNavigateHome, userLabel, settings,
}) => {
  const menu = React.useRef<HTMLDetailsElement>(null);
  const close = () => { if (menu.current) menu.current.open = false; };
  const navigate = (view: AppView) => { close(); setCurrentView(view); };
  const openWorkspace = () => { close(); if (onOpenWorkspace) onOpenWorkspace(); else setCurrentView('dashboard'); };
  const build = () => { close(); if (onBuildWebsiteClick) onBuildWebsiteClick(); else setCurrentView('wizard'); };
  const goHome = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!onNavigateHome) { close(); return; }
    event.preventDefault();
    close();
    void onNavigateHome();
  };

  return <header id="global-nav" className="border-b border-slate-200 bg-white">
    <nav aria-label="Workspace navigation" className="relative mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 sm:px-6">
      <a href="/" className="group flex min-h-11 min-w-0 max-w-full flex-1 cursor-pointer items-center gap-2 text-left transition-opacity hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 sm:max-w-56 sm:flex-none" onClick={goHome} title="Back to Home" aria-label="Go to Nexora Home">
        <Leaf aria-hidden="true" className="size-7 shrink-0 rounded-lg bg-emerald-700 p-1 text-white" />
        <span className="workspace-brand-text truncate font-bold">{(!canCreateWebsite && salonName) || brandName || 'Nexora Salon'}</span>
      </a>
      <div className="order-last flex w-full flex-wrap items-center gap-2 sm:order-none sm:w-auto sm:flex-1">
        <button type="button" data-testid="header-nav-owner" aria-current={currentView === 'wizard' ? 'page' : undefined} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-700 px-3 text-sm font-semibold text-white hover:bg-emerald-800" onClick={build}>
          <Globe aria-hidden="true" className="size-4" />{canCreateWebsite ? 'Create Your Website' : 'Edit Website'}
        </button>
        <button type="button" data-testid="header-nav-preview" className="min-h-11 rounded-xl px-2 text-sm font-semibold hover:bg-slate-100" onClick={() => { close(); if (onPreviewWebsite) onPreviewWebsite(); else navigate('preview'); }}>
          Preview Draft
        </button>
        {websiteUrl && <a href={websiteUrl} target="_blank" rel="noopener noreferrer" title={websiteUrl} className="inline-flex min-h-11 items-center rounded-xl px-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50">Open Live Website</a>}
      </div>
      <div className="hidden items-center gap-1 lg:flex">
        {onNavigateModule && modules.slice(0, 3).map(({ id, label }) => <button type="button" key={id} data-testid={`header-action-${id}`} className={menuItem} onClick={() => { close(); onNavigateModule(id); }}>{label}</button>)}
      </div>
      <details ref={menu} className="group" onKeyDown={event => { if (event.key === 'Escape' && menu.current?.open) { close(); menu.current.querySelector('summary')?.focus(); } }}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-xl border border-slate-200 px-3 text-sm font-semibold hover:bg-slate-50">Menu</summary>
        <div className="absolute right-3 top-[3.5rem] z-50 grid max-h-[70dvh] w-[min(19rem,calc(100%-1.5rem))] gap-1 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-lg sm:right-6">
          <a href="/" data-testid="header-nav-home" className={`${menuItem} gap-2`} onClick={goHome} title="Back to Home" aria-label="Go to Nexora Home"><Home aria-hidden="true" className="size-4 shrink-0 text-slate-500" />Nexora Home</a>
          <button type="button" data-testid="header-nav-dashboard" className={menuItem} onClick={openWorkspace}>Workspace Home</button>
          {onNavigateModule && modules.map(({ id, label }) => <button type="button" key={id} data-testid={`header-menu-${id}`} className={id === 1 ? menuItem : `${menuItem} lg:hidden`} onClick={() => { close(); onNavigateModule(id); }}>{label}</button>)}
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
