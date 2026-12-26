import React, { useState } from 'react';
import { ArrowRight, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import { ALL_ROLES, ROLE_LABEL } from '../shared/rbac';
import type { UserRole } from '../shared/types';
import { CAMPUS_HERO_URL, CREST_IMAGE_URL } from './DataPrimitives';

interface PublicOverview {
  school: {
    name: string;
    tagline: string;
    board: string;
    affiliation_code: string;
    established_year: number;
    academic_year: string;
    address: string;
    phone: string;
    email: string;
  };
  setup_required: boolean;
  stats: {
    active_students: number;
    faculty_count: number;
    classes_count: number;
    attendance_today_pct: number;
  };
  announcements: Array<{ id: string; title: string; body: string; category: string; created_at: string }>;
}

interface Props {
  overview: PublicOverview | null;
  darkMode: boolean;
  onToggleDark: () => void;
  onEnterSandbox: (role: UserRole) => Promise<void>;
  onLogin: (email: string, password: string) => Promise<void>;
  onSetupAdmin: (password: string) => Promise<void>;
  authError: string | null;
  busy: boolean;
}

const ROLE_BRIEF: Record<UserRole, string> = {
  super_admin: 'Provisioning, RBAC matrix, RFID, backups & audits',
  admin: 'Admissions, transfers, staff, visitors & discipline',
  principal: 'Early warning analytics, approvals & exams',
  accountant: 'Immutable ledger, UPI verification & maker-checker',
  teacher: 'Section attendance, homework, marks & student invites',
  parent: 'Multi-child view, dues, UPI submissions & receipts',
  student: 'Homework deadlines, results, timetable & library',
  librarian: 'ISBN catalogue, issue/return & overdue fines',
  employee: 'Self-service leaves, payslips & assigned tasks',
};

export function PublicEntryPage({
  overview,
  darkMode,
  onToggleDark,
  onEnterSandbox,
  onLogin,
  onSetupAdmin,
  authError,
  busy,
}: Props) {
  const [authTab, setAuthTab] = useState<'sandbox' | 'login' | 'setup'>('sandbox');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [setupPassword, setSetupPassword] = useState('');

  const school = overview?.school;

  return (
    <div className="min-h-screen bg-[#FAF9F6] dark:bg-[#081221] text-[#111827] dark:text-slate-100">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-[#FAF9F6]/95 dark:bg-[#081221]/95 backdrop-blur">
        <div className="max-w-[1280px] mx-auto h-16 px-6 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-[#0B1F3A] dark:text-white whitespace-nowrap shrink-0"
          >
            Royal International
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#portals" className="hover:text-[#0B1F3A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Portals
            </a>
            <a href="#hardening" className="hover:text-[#0B1F3A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Upgrades
            </a>
            <a href="#notices" className="hover:text-[#0B1F3A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Notices
            </a>
            <button
              type="button"
              onClick={onToggleDark}
              className="hover:text-[#0B1F3A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
              aria-label="Toggle theme"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              <span>{darkMode ? 'Light' : 'Dark'}</span>
            </button>
          </nav>

          <a
            href="#access"
            className="px-4 py-2 text-xs font-semibold rounded-md bg-[#0B1F3A] text-white hover:bg-[#152D4F] dark:bg-[#B48A3E] dark:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0"
          >
            Portal Access
          </a>
        </div>
      </header>

      <main id="top" className="max-w-[1280px] mx-auto px-6 py-12 space-y-16">
        {/* Hero Split */}
        <section className="grid lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between py-2 space-y-8">
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <img
                  src={CREST_IMAGE_URL}
                  alt="Royal International School Crest"
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded object-cover border border-slate-200 dark:border-slate-700 bg-[#FAF9F6]"
                />
                <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  {school?.board ?? 'CBSE Affiliated'} · Academic Session {school?.academic_year ?? '2026-27'}
                </p>
              </div>
              <h1 className="font-display text-4xl sm:text-5xl font-bold leading-[1.1] tracking-tight text-[#0B1F3A] dark:text-white">
                Institutional clarity across every classroom and ledger
              </h1>
              <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-[60ch]">
                The hardened enterprise ERP for Royal International School — uniting nine role-isolated portals with transactional account provisioning, an immutable fee ledger, atomic RFID attendance processing, and transparent delivery reporting.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => onEnterSandbox('super_admin')}
                disabled={busy}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold rounded-md bg-[#0B1F3A] text-white hover:bg-[#152D4F] dark:bg-[#B48A3E] dark:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0"
              >
                Open Super Admin Sandbox
                <ArrowRight className="w-4 h-4" />
              </button>
              <a
                href="#access"
                className="px-5 py-3 text-sm font-medium rounded-md border border-slate-300 dark:border-slate-700 text-[#0B1F3A] dark:text-white hover:bg-white dark:hover:bg-[#0D1E35] transition-colors whitespace-nowrap shrink-0"
              >
                Sign In with Credentials
              </a>
            </div>
          </div>

          <div className="lg:col-span-6 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-200 dark:bg-slate-900 min-h-[320px]">
            <img
              src={CAMPUS_HERO_URL}
              alt="Royal International School Campus Courtyard"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        </section>

        {/* Full-width 4-column Institutional Snapshot */}
        <section className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1E35] rounded-lg overflow-hidden">
          {[
            { label: 'User Portals', value: '9 Roles', meta: 'Server-enforced RBAC' },
            { label: 'Active Sample Students', value: overview?.stats.active_students ?? 8, meta: 'Across 5 sections' },
            { label: 'Faculty Members', value: overview?.stats.faculty_count ?? 4, meta: 'Section-scoped access' },
            { label: 'Today Attendance', value: `${overview?.stats.attendance_today_pct ?? 88}%`, meta: 'Sample cycle snapshot' },
          ].map((stat, idx) => (
            <div
              key={stat.label}
              className={`p-6 ${idx > 0 ? 'border-t lg:border-t-0 border-slate-200 dark:border-slate-800' : ''} ${
                idx % 2 === 1 ? 'border-l border-slate-200 dark:border-slate-800' : ''
              } ${idx >= 2 ? 'lg:border-l lg:border-slate-200 lg:dark:border-slate-800' : ''}`}
            >
              <p className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</p>
              <p className="mt-1.5 text-2xl font-mono font-semibold text-[#0B1F3A] dark:text-white tabular-nums">
                {stat.value}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{stat.meta}</p>
            </div>
          ))}
        </section>

        {/* Portal Access + Sandbox Launcher */}
        <section id="access" className="grid lg:grid-cols-12 gap-10 items-start">
          <div id="portals" className="lg:col-span-7 space-y-5">
            <div className="space-y-1">
              <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
                Explore All Nine Role Portals
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Each button starts a clearly labelled <strong>Simulated Sandbox</strong> session isolated strictly by the server RBAC matrix.
              </p>
            </div>

            <div className="grid sm:grid-cols-3 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1E35] rounded-lg overflow-hidden">
              {ALL_ROLES.map((role) => (
                <button
                  key={role}
                  type="button"
                  disabled={busy}
                  onClick={() => onEnterSandbox(role)}
                  className="p-4 text-left border-b border-r border-slate-100 dark:border-slate-800 hover:bg-[#FAF9F6] dark:hover:bg-[#152D4F]/60 transition-colors flex flex-col justify-between gap-2"
                >
                  <p className="text-sm font-semibold text-[#0B1F3A] dark:text-white">
                    {ROLE_LABEL[role]}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-snug">
                    {ROLE_BRIEF[role]}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-5">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg w-fit">
              <button
                type="button"
                onClick={() => setAuthTab('sandbox')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md ${authTab === 'sandbox' ? 'bg-white dark:bg-[#0D1E35] text-[#0B1F3A] dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}
              >
                Sandbox Info
              </button>
              <button
                type="button"
                onClick={() => setAuthTab('login')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md ${authTab === 'login' ? 'bg-white dark:bg-[#0D1E35] text-[#0B1F3A] dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}
              >
                Sign In
              </button>
              {overview?.setup_required && (
                <button
                  type="button"
                  onClick={() => setAuthTab('setup')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md ${authTab === 'setup' ? 'bg-white dark:bg-[#0D1E35] text-[#0B1F3A] dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}
                >
                  First-Run Setup
                </button>
              )}
            </div>

            {authError && (
              <div className="p-3 text-xs rounded-md border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-200">
                {authError}
              </div>
            )}

            {authTab === 'sandbox' && (
              <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
                <p className="font-semibold text-[#0B1F3A] dark:text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#B48A3E]" />
                  Honest Environment Status
                </p>
                <p className="text-xs leading-relaxed">
                  Simulated actions are never disguised as completed production events. Cloud SQL quota was reached and Firebase setup was declined, so records persist atomically inside the server store (<span className="font-mono">.data/erp-store.json</span>).
                </p>
                <p className="text-xs leading-relaxed">
                  WhatsApp, Email, SMS, Push, and physical ESP32/PN532 readers show <strong>Awaiting config</strong> or <strong>Simulated</strong> until server-side environment secrets are set.
                </p>
              </div>
            )}

            {authTab === 'login' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onLogin(email, password);
                }}
                className="space-y-3"
              >
                <label className="block space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                  <span>Institutional Email</span>
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="superadmin@ris.sandbox"
                    className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
                  />
                </label>
                <label className="block space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                  <span>Password</span>
                  <input
                    required
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
                  />
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-md bg-[#0B1F3A] text-white dark:bg-[#B48A3E] dark:text-[#0B1F3A]"
                >
                  <Lock className="w-3.5 h-3.5" />
                  Sign In Securely
                </button>
              </form>
            )}

            {authTab === 'setup' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onSetupAdmin(setupPassword);
                }}
                className="space-y-3"
              >
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Claim the one-time Super Admin credential (<span className="font-mono">superadmin@ris.sandbox</span>). Stored as a salted <span className="font-mono">scrypt</span> hash on the server and locked after claiming.
                </p>
                <input
                  required
                  minLength={8}
                  type="password"
                  value={setupPassword}
                  onChange={(e) => setSetupPassword(e.target.value)}
                  placeholder="Choose Super Admin password (min 8 chars)"
                  className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full px-4 py-2.5 text-xs font-semibold rounded-md bg-[#0B1F3A] text-white dark:bg-[#B48A3E] dark:text-[#0B1F3A]"
                >
                  Claim Super Admin Account
                </button>
              </form>
            )}
          </div>
        </section>

        {/* Engineering Audit Hardening Summary */}
        <section id="hardening" className="border-t border-slate-200 dark:border-slate-800 pt-12 space-y-6">
          <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
            Core Audit Defects Resolved
          </h2>
          <div className="grid md:grid-cols-4 gap-6 text-sm">
            {[
              { idx: '01.', title: 'Transactional Provisioning', body: 'Account creation atomically links student, teacher, parent, or employee rows and rolls back cleanly on any failure.' },
              { idx: '02.', title: 'Authoritative RBAC Matrix', body: 'One shared policy module drives both API routes and UI — including super_admin creation and reset permissions.' },
              { idx: '03.', title: 'Atomic RFID Pipeline', body: 'Validates active card ownership, enforces a unified 180s cooldown, upserts attendance, and queues truthful parent alerts.' },
              { idx: '04.', title: 'Immutable Fee Ledger', body: 'Confirmed payments lock permanently (HTTP 409 on deletion), screenshots stay pending, and maker-checker blocks self-approval.' },
            ].map((item) => (
              <div key={item.idx} className="space-y-2">
                <p className="font-mono text-xs text-[#B48A3E] font-semibold">{item.idx}</p>
                <h3 className="font-semibold text-[#0B1F3A] dark:text-white">{item.title}</h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{item.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Announcements */}
        {overview && overview.announcements.length > 0 && (
          <section id="notices" className="border-t border-slate-200 dark:border-slate-800 pt-12 space-y-5">
            <h2 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
              Recent School Notices
            </h2>
            <div className="grid md:grid-cols-2 gap-6">
              {overview.announcements.map((ann) => (
                <article key={ann.id} className="p-5 bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg space-y-2">
                  <p className="text-xs text-slate-500">{ann.category}</p>
                  <h3 className="text-base font-semibold text-[#0B1F3A] dark:text-white">{ann.title}</h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{ann.body}</p>
                </article>
              ))}
            </div>
          </section>
        )}
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 py-8 px-6 mt-12">
        <div className="max-w-[1280px] mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <p>{school?.name ?? 'Royal International School'} · {school?.address ?? 'New Delhi'}</p>
          <p>{school?.email ?? 'admissions@royalinternational.edu.in'} · {school?.phone ?? '+91 11 4500 2200'}</p>
        </div>
      </footer>
    </div>
  );
}
