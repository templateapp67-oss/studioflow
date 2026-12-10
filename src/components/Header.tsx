import React from 'react';
import { AppView } from '../types';
import {
  LayoutDashboard,
  Home,
  Globe,
  BarChart3,
  Leaf,
  CalendarDays,
  CreditCard,
  Users,
  UserRound,
  LogOut,
} from 'lucide-react';

interface HeaderProps {
  currentView: AppView;
  setCurrentView: (view: AppView) => void;
  salonName: string;
  brandName?: string;
  onBuildWebsiteClick?: () => void;
  onNavigateModule?: (moduleId: number) => void;
  onLogout?: () => void | Promise<void>;
  userLabel?: string;
  roleLabel?: string;
}

const tabs: { id: AppView; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: 'owner', label: 'Workspace', icon: LayoutDashboard },
  { id: 'landing', label: 'Home', icon: Home },
  { id: 'preview', label: 'Website', icon: Globe },
  { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
];

const quickActions = [
  { id: 20, label: 'Bookings', short: 'Bookings', icon: CalendarDays },
  { id: 21, label: 'Payments', short: 'Payments', icon: CreditCard },
  { id: 26, label: 'Customers', short: 'Customers', icon: Users },
  { id: 1, label: 'Profile', short: 'Profile', icon: UserRound },
];

export const Header: React.FC<HeaderProps> = ({
  currentView,
  setCurrentView,
  salonName,
  brandName,
  onBuildWebsiteClick,
  onNavigateModule,
  onLogout,
  userLabel,
  roleLabel = 'Owner',
}) => {
  const isActive = (id: AppView) => currentView === id || (id === 'preview' && currentView === 'wizard');
  const navigate = (id: AppView) => {
    if (id === 'landing') {
      window.location.assign('/');
    } else if (id === 'preview') {
      if (onBuildWebsiteClick) onBuildWebsiteClick();
      else setCurrentView('preview');
    } else {
      setCurrentView(id);
    }
  };
  const renderTab = (tab: (typeof tabs)[number]) => {
    const Icon = tab.icon;
    return (
      <button
        key={tab.id}
        type="button"
        data-testid={`header-nav-${tab.id}`}
        aria-current={isActive(tab.id) ? 'page' : undefined}
        onClick={() => navigate(tab.id)}
        className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
          isActive(tab.id)
            ? 'bg-white text-slate-900 shadow-sm'
            : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
        }`}
      >
        <Icon className="h-4 w-4 shrink-0" />
        <span>{tab.label}</span>
        {tab.id === 'preview' && (
          <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-950">Live</span>
        )}
      </button>
    );
  };
  const renderQuickAction = (action: (typeof quickActions)[number]) => {
    const Icon = action.icon;
    return (
      <button
        key={action.id}
        type="button"
        data-testid={`header-action-${action.id}`}
        title={action.label}
        aria-label={action.label}
        onClick={() => onNavigateModule?.(action.id)}
        className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
      >
        <Icon className="h-4 w-4 shrink-0" />
        <span>{action.short}</span>
      </button>
    );
  };

  return (
    <header className="sticky top-0 z-50 w-full border-b border-slate-200/80 bg-white/95 shadow-2xs backdrop-blur-md" id="global-nav">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-2 px-3 py-2 sm:px-4 lg:px-6">
        <div className="flex min-h-12 items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => window.location.assign('/')}
            aria-label={`Open ${brandName || 'Nexora Salon'} home`}
            title={salonName}
            className="group flex min-w-0 shrink items-center gap-2.5 text-left cursor-pointer"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-600 font-bold text-white shadow-xs transition-transform group-hover:scale-105">
              <Leaf className="h-4 w-4" />
            </span>
            <span className="workspace-brand-text truncate text-base font-extrabold tracking-tight text-slate-900 transition-colors group-hover:text-emerald-700 sm:text-lg">
              {brandName || 'Nexora Salon'}
            </span>
          </button>

          <nav
            className="hidden min-w-0 flex-1 items-center justify-center gap-1 rounded-full border border-slate-200/80 bg-slate-100/90 p-1 text-xs font-semibold shadow-2xs xl:flex"
            aria-label="Workspace navigation"
          >
            {tabs.map(renderTab)}
          </nav>

          <div className="hidden shrink-0 items-center gap-1.5 lg:flex">
            {quickActions.map(renderQuickAction)}
            <span className="ml-1 hidden max-w-36 truncate text-right text-[11px] text-slate-500 2xl:block" title={userLabel || roleLabel}>
              {userLabel || roleLabel}
            </span>
            {onLogout && (
              <button
                type="button"
                data-testid="header-logout"
                onClick={() => void onLogout()}
                className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-700"
              >
                <LogOut className="h-4 w-4" />
                <span>Log out</span>
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2 lg:hidden">
            {onLogout && (
              <button
                type="button"
                data-testid="header-logout-mobile"
                aria-label="Log out"
                title="Log out"
                onClick={() => void onLogout()}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-rose-200 text-rose-700 hover:bg-rose-50"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
            <span className="hidden max-w-28 truncate text-[11px] text-slate-500 sm:inline">{roleLabel}</span>
          </div>
        </div>

        <nav
          className="flex min-w-0 items-center gap-1 overflow-x-auto rounded-full border border-slate-200/80 bg-slate-100/90 p-1 text-xs font-semibold shadow-2xs no-scrollbar xl:hidden"
          aria-label="Workspace navigation"
        >
          {tabs.map(renderTab)}
        </nav>

        <nav
          className="flex min-w-0 items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar lg:hidden"
          aria-label="Quick workspace actions"
        >
          {quickActions.map(renderQuickAction)}
          <span className="ml-auto shrink-0 px-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{roleLabel}</span>
        </nav>
      </div>
    </header>
  );
};
