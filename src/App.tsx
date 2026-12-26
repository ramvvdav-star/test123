import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BookOpen,
  Briefcase,
  Building2,
  Bus,
  CalendarDays,
  CheckSquare,
  FileSpreadsheet,
  LayoutDashboard,
  Radio,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { ROLE_LABEL } from './shared/rbac';
import type { UserRole } from './shared/types';
import {
  apiRequest,
  setAuthToken,
  type PortalBootstrapPayload,
} from './lib/api';
import { formatINR } from './lib/format';
import { PortalLayout, type NavItem } from './components/PortalLayout';
import { PublicEntryPage } from './components/PublicEntryPage';
import { KpiStrip, SectionHeading, StatusText, ToastNotice } from './components/DataPrimitives';
import { AccountsAndRbacModule } from './components/modules/AccountsAndRbacModule';
import { RfidConsoleModule } from './components/modules/RfidConsoleModule';
import { AccountingModule } from './components/modules/AccountingModule';
import { AcademicsModule } from './components/modules/AcademicsModule';
import { OperationsModule } from './components/modules/OperationsModule';
import { ParentPortalView, StudentPortalView } from './components/modules/FamilyPortalsModule';

function getNavForRole(role: UserRole): NavItem[] {
  switch (role) {
    case 'super_admin':
      return [
        { id: 'overview', label: 'Command Overview', icon: LayoutDashboard },
        { id: 'accounts', label: 'Accounts & RBAC', icon: Users },
        { id: 'accounting', label: 'Fee Ledger', icon: Wallet },
        { id: 'rfid', label: 'RFID Gateway', icon: Radio },
        { id: 'early-warning', label: 'Early Warnings', icon: AlertTriangle },
        { id: 'attendance', label: 'Attendance', icon: CheckSquare },
        { id: 'timetable', label: 'Timetable', icon: CalendarDays },
        { id: 'exams', label: 'Examinations', icon: FileSpreadsheet },
        { id: 'library', label: 'Library', icon: BookOpen },
        { id: 'transport', label: 'Transport', icon: Bus },
        { id: 'hr-payroll', label: 'HR & Payroll', icon: Briefcase },
        { id: 'admin-ops', label: 'Campus Ops', icon: Building2 },
        { id: 'notifications', label: 'Notifications', icon: Bell },
        { id: 'audit-report', label: 'Backups & Audit', icon: ShieldCheck },
      ];
    case 'admin':
      return [
        { id: 'overview', label: 'Admin Overview', icon: LayoutDashboard },
        { id: 'accounts', label: 'Accounts & Staff', icon: Users },
        { id: 'admin-ops', label: 'Admissions & Ops', icon: Building2 },
        { id: 'attendance', label: 'Attendance', icon: CheckSquare },
        { id: 'rfid', label: 'RFID Devices', icon: Radio },
        { id: 'accounting', label: 'Fees & Receipts', icon: Wallet },
        { id: 'hr-payroll', label: 'HR & Leaves', icon: Briefcase },
        { id: 'transport', label: 'Transport', icon: Bus },
        { id: 'library', label: 'Library', icon: BookOpen },
        { id: 'notifications', label: 'Notifications', icon: Bell },
        { id: 'audit-report', label: 'Readiness Report', icon: ShieldCheck },
      ];
    case 'principal':
      return [
        { id: 'overview', label: 'Academic Command', icon: LayoutDashboard },
        { id: 'early-warning', label: 'Early Warnings', icon: AlertTriangle },
        { id: 'attendance', label: 'Attendance', icon: CheckSquare },
        { id: 'exams', label: 'Examinations', icon: FileSpreadsheet },
        { id: 'timetable', label: 'Timetable', icon: CalendarDays },
        { id: 'accounts', label: 'Staff & Students', icon: Users },
        { id: 'hr-payroll', label: 'Leave Approvals', icon: Briefcase },
        { id: 'notifications', label: 'Notices', icon: Bell },
      ];
    case 'accountant':
      return [
        { id: 'overview', label: 'Finance Overview', icon: LayoutDashboard },
        { id: 'accounting', label: 'Fees & Ledger', icon: Wallet },
        { id: 'hr-payroll', label: 'Payroll Runs', icon: Briefcase },
        { id: 'admin-ops', label: 'Expenses & Assets', icon: Building2 },
        { id: 'notifications', label: 'Alerts', icon: Bell },
      ];
    case 'teacher':
      return [
        { id: 'overview', label: 'Classroom Overview', icon: LayoutDashboard },
        { id: 'attendance', label: 'Bulk Attendance', icon: CheckSquare },
        { id: 'homework', label: 'Homework', icon: BookOpen },
        { id: 'exams', label: 'Marks Entry', icon: FileSpreadsheet },
        { id: 'timetable', label: 'Timetable', icon: CalendarDays },
        { id: 'accounts', label: 'Add Section Student', icon: Users },
        { id: 'early-warning', label: 'At-Risk Students', icon: AlertTriangle },
        { id: 'hr-payroll', label: 'My Leaves', icon: Briefcase },
      ];
    case 'parent':
      return [
        { id: 'overview', label: 'Children & Fees', icon: LayoutDashboard },
        { id: 'notifications', label: 'Alerts', icon: Bell },
      ];
    case 'student':
      return [
        { id: 'overview', label: 'My Workspace', icon: LayoutDashboard },
        { id: 'timetable', label: 'Timetable', icon: CalendarDays },
        { id: 'library', label: 'Library', icon: BookOpen },
        { id: 'notifications', label: 'Notices', icon: Bell },
      ];
    case 'librarian':
      return [
        { id: 'library', label: 'Library Circulation', icon: BookOpen },
        { id: 'hr-payroll', label: 'My Leaves & Pay', icon: Briefcase },
        { id: 'notifications', label: 'Notices', icon: Bell },
      ];
    case 'employee':
      return [
        { id: 'hr-payroll', label: 'Self-Service HR', icon: Briefcase },
        { id: 'admin-ops', label: 'Assigned Inventory', icon: Building2 },
        { id: 'notifications', label: 'Notices', icon: Bell },
      ];
  }
}

export default function App() {
  const [darkMode, setDarkMode] = useState(false);
  const [overview, setOverview] = useState<any>(null);
  const [portalData, setPortalData] = useState<PortalBootstrapPayload | null>(null);
  const [activeTab, setActiveTab] = useState('overview');
  const [searchQuery, setSearchQuery] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const showNotice = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    setNotice({ type, message });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.message === message ? null : prev));
    }, 5500);
  }, []);

  const loadOverview = useCallback(async () => {
    try {
      const res = await apiRequest('/api/public/overview');
      setOverview(res);
    } catch (err: any) {
      showNotice('error', err.message);
    }
  }, [showNotice]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const loadPortal = useCallback(async () => {
    const res = await apiRequest<PortalBootstrapPayload>('/api/portal/bootstrap');
    setPortalData(res);
    return res;
  }, []);

  async function handleEnterSandbox(role: UserRole) {
    setBusy(true);
    setAuthError(null);
    try {
      const res = await apiRequest<{ token: string }>('/api/auth/sandbox', {
        method: 'POST',
        body: JSON.stringify({ role }),
      });
      setAuthToken(res.token);
      await loadPortal();
      const nav = getNavForRole(role);
      setActiveTab(nav[0]?.id ?? 'overview');
      showNotice('info', `Entered ${ROLE_LABEL[role]} portal in Simulated Sandbox Mode.`);
    } catch (err: any) {
      setAuthError(err.message);
      showNotice('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleLogin(email: string, password: string) {
    setBusy(true);
    setAuthError(null);
    try {
      const res = await apiRequest<{ token: string; user: { role: UserRole } }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setAuthToken(res.token);
      await loadPortal();
      setActiveTab(getNavForRole(res.user.role)[0]?.id ?? 'overview');
      showNotice('success', 'Signed in with verified server session.');
    } catch (err: any) {
      setAuthError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSetupAdmin(password: string) {
    setBusy(true);
    setAuthError(null);
    try {
      const res = await apiRequest<{ token: string }>('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      setAuthToken(res.token);
      await loadPortal();
      await loadOverview();
      setActiveTab('overview');
      showNotice('success', 'One-time Super Admin credential claimed and hashed with scrypt.');
    } catch (err: any) {
      setAuthError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function handleSignOut() {
    setAuthToken(null);
    setPortalData(null);
    setSearchQuery('');
    setActiveTab('overview');
  }

  if (!portalData) {
    return (
      <>
        <PublicEntryPage
          overview={overview}
          darkMode={darkMode}
          onToggleDark={() => setDarkMode((d) => !d)}
          onEnterSandbox={handleEnterSandbox}
          onLogin={handleLogin}
          onSetupAdmin={handleSetupAdmin}
          authError={authError}
          busy={busy}
        />
        <ToastNotice notice={notice} onDismiss={() => setNotice(null)} />
      </>
    );
  }

  const { session } = portalData;
  const navItems = getNavForRole(session.role);

  function renderExecutiveOverview() {
    if (!portalData) return null;
    if (session.role === 'parent') {
      return (
        <ParentPortalView
          data={portalData}
          onRefresh={async () => {
            await loadPortal();
          }}
          onNotify={showNotice}
        />
      );
    }
    if (session.role === 'student') {
      return (
        <StudentPortalView
          data={portalData}
          onRefresh={async () => {
            await loadPortal();
          }}
          onNotify={showNotice}
        />
      );
    }

    const totalConfirmed = portalData.student_balances.reduce((s, b) => s + b.net_paid, 0);
    const pendingPayments = portalData.payment_transactions.filter((p) => p.status === 'Pending Verification').length;

    return (
      <div className="space-y-8">
        <SectionHeading
          title={`${ROLE_LABEL[session.role]} Command Overview`}
          description={`${portalData.school.name} · Academic Session ${portalData.school.academic_year} · Signed in as ${session.full_name}`}
        />

        <KpiStrip
          items={[
            { label: 'Visible Students', value: portalData.students.length, meta: session.role === 'teacher' ? 'Assigned sections only' : 'Active directory' },
            { label: 'Early Warnings', value: portalData.early_warnings.length, meta: 'Auto-detected risk flags' },
            { label: 'Pending Payments', value: pendingPayments, meta: 'Awaiting bank verification' },
            { label: 'Confirmed Fees', value: formatINR(totalConfirmed), meta: 'Immutable locked ledger' },
          ]}
        />

        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">
                Announcements & Operational Notices
              </h3>
              <span className="text-xs text-slate-500">{portalData.announcements.length} active</span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {portalData.announcements.map((a) => (
                <div key={a.id} className="py-2.5 space-y-1">
                  <p className="font-semibold text-[#0B1F3A] dark:text-white">{a.title}</p>
                  <p className="text-slate-600 dark:text-slate-400">{a.body}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">
                Integration & Delivery Truthfulness
              </h3>
              <button
                type="button"
                onClick={() => setActiveTab(navItems.some((n) => n.id === 'audit-report') ? 'audit-report' : 'notifications')}
                className="text-xs font-medium text-[#8A6A2C] dark:text-[#E5C989] hover:underline"
              >
                Inspect Report
              </button>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {Object.entries(portalData.providers).slice(0, 5).map(([k, prov]) => (
                <div key={k} className="py-2 flex items-center justify-between gap-3">
                  <span className="text-slate-700 dark:text-slate-300 truncate">{prov.label}</span>
                  <StatusText
                    label={
                      prov.status === 'awaiting_config'
                        ? 'Awaiting config'
                        : prov.status === 'active_local'
                          ? 'Local Server'
                          : 'Configured'
                    }
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  function renderActiveView() {
    if (!portalData) return null;
    const refresh = async () => {
      await loadPortal();
    };
    switch (activeTab) {
      case 'accounts':
        return <AccountsAndRbacModule data={portalData} searchQuery={searchQuery} onRefresh={refresh} onNotify={showNotice} />;
      case 'rfid':
        return <RfidConsoleModule data={portalData} onRefresh={refresh} onNotify={showNotice} />;
      case 'accounting':
        return <AccountingModule data={portalData} onRefresh={refresh} onNotify={showNotice} />;
      case 'early-warning':
      case 'attendance':
      case 'timetable':
      case 'homework':
      case 'exams':
        return <AcademicsModule section={activeTab} data={portalData} onRefresh={refresh} onNotify={showNotice} />;
      case 'library':
      case 'transport':
      case 'hr-payroll':
      case 'admin-ops':
      case 'notifications':
      case 'audit-report':
        return <OperationsModule section={activeTab} data={portalData} onRefresh={refresh} onNotify={showNotice} />;
      default:
        return renderExecutiveOverview();
    }
  }

  return (
    <>
      <PortalLayout
        session={session}
        navItems={navItems}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode((d) => !d)}
        onSwitchSandboxRole={handleEnterSandbox}
        onSignOut={handleSignOut}
      >
        {renderActiveView()}
      </PortalLayout>
      <ToastNotice notice={notice} onDismiss={() => setNotice(null)} />
    </>
  );
}
