import React, { useState } from 'react';
import { LogOut, Menu, Moon, Search, Sun, X } from 'lucide-react';
import { ALL_ROLES, ROLE_LABEL } from '../shared/rbac';
import type { SessionUser, UserRole } from '../shared/types';
import { CREST_IMAGE_URL } from './DataPrimitives';

export interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface PortalLayoutProps {
  session: SessionUser;
  navItems: NavItem[];
  activeTab: string;
  onSelectTab: (id: string) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  darkMode: boolean;
  onToggleDark: () => void;
  onSwitchSandboxRole: (role: UserRole) => void;
  onSignOut: () => void;
  children: React.ReactNode;
}

export function PortalLayout({
  session,
  navItems,
  activeTab,
  onSelectTab,
  searchQuery,
  onSearchChange,
  darkMode,
  onToggleDark,
  onSwitchSandboxRole,
  onSignOut,
  children,
}: PortalLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const activeLabel = navItems.find((i) => i.id === activeTab)?.label ?? 'Overview';

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0B1F3A] text-slate-100">
      <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src={CREST_IMAGE_URL}
            alt="Royal International School"
            referrerPolicy="no-referrer"
            className="w-9 h-9 rounded object-cover bg-[#FAF9F6] shrink-0"
          />
          <div className="min-w-0">
            <p className="font-display text-sm font-bold tracking-wide text-white truncate">
              Royal International
            </p>
            <p className="text-[11px] text-[#C9A55A] truncate">
              {ROLE_LABEL[session.role]} Portal
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1 text-slate-300 hover:text-white"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = item.id === activeTab;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                setMobileOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm transition-colors text-left whitespace-nowrap ${
                active
                  ? 'bg-[#B48A3E]/20 text-[#E5C989] font-medium'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/10 space-y-3">
        <div className="space-y-1">
          <p className="text-[11px] text-slate-400">Preview role (Sandbox)</p>
          <select
            aria-label="Switch sandbox portal role"
            value={session.role}
            onChange={(e) => onSwitchSandboxRole(e.target.value as UserRole)}
            className="w-full px-2.5 py-1.5 text-xs rounded-md bg-white/10 border border-white/15 text-white focus:bg-[#152D4F]"
          >
            {ALL_ROLES.map((r) => (
              <option key={r} value={r} className="text-slate-900">
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
          <div className="min-w-0">
            <p className="text-xs font-medium text-white truncate">{session.full_name}</p>
            <p className="text-[11px] text-slate-400 truncate">
              {session.mode === 'simulated' ? 'Simulated Sandbox' : 'Authenticated'}
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            aria-label="Sign out"
            className="p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-md shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#FAF9F6] dark:bg-[#081221] text-[#111827] dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[260px] shrink-0 border-r border-slate-200 dark:border-slate-800 sticky top-0 h-screen no-print">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[260px] max-w-[85vw] h-full shadow-xl">{sidebarContent}</div>
          <button
            type="button"
            className="flex-1 bg-slate-950/50"
            onClick={() => setMobileOpen(false)}
            aria-label="Close overlay"
          />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-8 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0B172A]/95 backdrop-blur no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 dark:text-slate-300"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 truncate">
              <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {ROLE_LABEL[session.role]}
              </span>
              <span className="text-slate-300 dark:text-slate-600">/</span>
              <span className="font-semibold text-[#0B1F3A] dark:text-white truncate">
                {activeLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="relative hidden md:block">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search records..."
                className="w-52 pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#0D1E35] text-[#0B1F3A] dark:text-white placeholder:text-slate-400"
              />
            </div>

            <button
              type="button"
              onClick={onToggleDark}
              aria-label="Toggle color theme"
              className="p-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {session.mode === 'simulated' && (
          <div className="px-4 sm:px-8 py-2 bg-amber-50/90 dark:bg-amber-950/30 border-b border-amber-200/80 dark:border-amber-900/50 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2 no-print">
            <span>
              <strong>Simulated Sandbox Mode</strong> · Exploring sample records for{' '}
              {ROLE_LABEL[session.role]}. External WhatsApp, Email, SMS, and hardware RFID calls are clearly labelled Simulated or Awaiting config.
            </span>
          </div>
        )}

        <main className="flex-1 px-4 sm:px-8 py-7 max-w-[1320px] w-full mx-auto space-y-8">
          {children}
        </main>
      </div>
    </div>
  );
}
