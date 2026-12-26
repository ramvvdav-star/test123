import React, { useState } from 'react';
import { Download, RefreshCw, ShieldCheck, Upload } from 'lucide-react';
import {
  ALL_ROLES,
  ROLE_CAN_CREATE,
  ROLE_LABEL,
  ROLE_PERMISSIONS,
  canManageAccount,
} from '../../shared/rbac';
import type { UserRole } from '../../shared/types';
import { apiRequest, getAuthToken, type PortalBootstrapPayload } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { SectionHeading, StatusText } from '../DataPrimitives';

interface Props {
  data: PortalBootstrapPayload;
  searchQuery: string;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function AccountsAndRbacModule({ data, searchQuery, onRefresh, onNotify }: Props) {
  const { session } = data;
  const allowedRoles = ROLE_CAN_CREATE[session.role] ?? [];
  const [view, setView] = useState<'provision' | 'directory' | 'bulk' | 'matrix' | 'audit'>('provision');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>(allowedRoles[0] ?? 'student');
  const [sectionId, setSectionId] = useState(
    session.role === 'teacher' ? session.assigned_section_ids[0] ?? '' : data.sections[0]?.id ?? ''
  );
  const [password, setPassword] = useState('');
  const [selectedChildren, setSelectedChildren] = useState<string[]>([]);
  const [simulateFail, setSimulateFail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [csvText, setCsvText] = useState(
    'full_name,email,role,section_id,identifier,guardian_name,guardian_phone\nPriya Nair,priya.nair@ris.sandbox,student,sec-10a,,Prakash Nair,9811200009'
  );
  const [bulkResult, setBulkResult] = useState<Array<{ line: number; email: string; status: string; message: string }> | null>(null);

  const availableSections =
    session.role === 'teacher'
      ? data.sections.filter((s) => session.assigned_section_ids.includes(s.id))
      : data.sections;

  const filteredAccounts = data.accounts.filter((a) => {
    const q = searchQuery.toLowerCase();
    return (
      !q ||
      a.full_name.toLowerCase().includes(q) ||
      a.email.toLowerCase().includes(q) ||
      a.role.toLowerCase().includes(q)
    );
  });

  async function handleProvision(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest('/api/accounts/provision', {
        method: 'POST',
        body: JSON.stringify({
          full_name: fullName,
          email,
          role,
          password: password || undefined,
          section_id: role === 'student' ? sectionId : undefined,
          teacher_section_ids: role === 'teacher' && sectionId ? [sectionId] : undefined,
          child_student_ids: role === 'parent' ? selectedChildren : undefined,
          simulate_link_failure: simulateFail,
        }),
      });
      onNotify(
        'success',
        `Provisioned ${ROLE_LABEL[role]} account and verified linked ${res.linked_entity.type} (${res.linked_entity.code}).`
      );
      setFullName('');
      setEmail('');
      setPassword('');
      setSelectedChildren([]);
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleBulkImport() {
    setBusy(true);
    try {
      const res = await apiRequest('/api/accounts/bulk-import', {
        method: 'POST',
        body: JSON.stringify({ csv: csvText }),
      });
      setBulkResult(res.results);
      onNotify('info', `Processed ${res.processed} CSV rows.`);
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleLifecycle(accountId: string, action: 'activate' | 'suspend' | 'deactivate' | 'revoke_sessions') {
    setBusy(true);
    try {
      await apiRequest(`/api/accounts/${accountId}/lifecycle`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      onNotify('success', `Account action "${action.replace('_', ' ')}" applied and audited.`);
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSafeCsvExport() {
    try {
      const res = await fetch('/api/exports/students.csv', {
        headers: { Authorization: `Bearer ${getAuthToken() ?? ''}` },
      });
      if (!res.ok) throw new Error('Export failed.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'royal-students-safe.csv';
      a.click();
      URL.revokeObjectURL(url);
      onNotify('success', 'Formula-sanitized student CSV exported.');
    } catch (err: any) {
      onNotify('error', err.message);
    }
  }

  return (
    <div className="space-y-6">
      <SectionHeading
        title="Accounts, Provisioning & Access Control"
        description="Transactional provisioning creates both login credentials and linked school records with automatic rollback on failure. Permissions are enforced server-side from one authoritative matrix."
        action={
          <button
            type="button"
            onClick={handleSafeCsvExport}
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-[#0B1F3A] dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export Safe CSV
          </button>
        }
      />

      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg w-fit">
        {[
          { id: 'provision', label: 'Create Account' },
          { id: 'directory', label: `Directory (${data.accounts.length})` },
          { id: 'bulk', label: 'Bulk CSV Import' },
          { id: 'matrix', label: 'RBAC Matrix' },
          ...(data.audit_logs.length > 0 ? [{ id: 'audit', label: 'Audit & Incidents' }] : []),
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setView(tab.id as any)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              view === tab.id
                ? 'bg-white dark:bg-[#0D1E35] text-[#0B1F3A] dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {view === 'provision' && (
        <form
          onSubmit={handleProvision}
          className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-5 max-w-3xl"
        >
          {allowedRoles.length === 0 ? (
            <p className="text-sm text-slate-500">
              Your role ({ROLE_LABEL[session.role]}) cannot create new accounts.
            </p>
          ) : (
            <>
              <div className="grid sm:grid-cols-2 gap-4">
                <label className="space-y-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span>Full Name</span>
                  <input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g., Arjun Kulkarni"
                    className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221] text-[#0B1F3A] dark:text-white"
                  />
                </label>
                <label className="space-y-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span>Email Address</span>
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="arjun@ris.sandbox"
                    className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221] text-[#0B1F3A] dark:text-white"
                  />
                </label>
                <label className="space-y-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span>Target Role</span>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221] text-[#0B1F3A] dark:text-white"
                  >
                    {allowedRoles.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABEL[r]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span>Initial Password (optional — blank sends Invite)</span>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min 6 chars for immediate login"
                    className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221] text-[#0B1F3A] dark:text-white"
                  />
                </label>
              </div>

              {(role === 'student' || role === 'teacher') && (
                <label className="block space-y-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span>{role === 'student' ? 'Class & Section (Required)' : 'Assigned Teaching Section'}</span>
                  <select
                    value={sectionId}
                    onChange={(e) => setSectionId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221] text-[#0B1F3A] dark:text-white"
                  >
                    {availableSections.map((sec) => {
                      const cls = data.classes.find((c) => c.id === sec.class_id);
                      return (
                        <option key={sec.id} value={sec.id}>
                          {cls?.name} — Section {sec.name} ({sec.room_number})
                        </option>
                      );
                    })}
                  </select>
                </label>
              )}

              {role === 'parent' && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Link Children (verified parent-child relationships)
                  </p>
                  <div className="flex flex-wrap gap-3">
                    {data.students.map((stu) => {
                      const checked = selectedChildren.includes(stu.id);
                      return (
                        <label key={stu.id} className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedChildren((prev) =>
                                e.target.checked ? [...prev, stu.id] : prev.filter((id) => id !== stu.id)
                              )
                            }
                          />
                          {stu.full_name} ({stu.admission_number})
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-200 dark:border-slate-800">
                <input
                  type="checkbox"
                  checked={simulateFail}
                  onChange={(e) => setSimulateFail(e.target.checked)}
                />
                Simulate linked-entity failure to verify automatic rollback (zero orphan account guarantee)
              </label>

              <div className="flex items-center justify-end gap-3">
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-md bg-[#0B1F3A] text-white hover:bg-[#152D4F] dark:bg-[#B48A3E] dark:text-[#0B1F3A] disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {busy ? 'Provisioning...' : 'Provision & Verify Record'}
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {view === 'directory' && (
        <div className="overflow-x-auto bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Linked Entity</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Created By</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredAccounts.map((acc) => (
                <tr key={acc.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                  <td className="px-4 py-3">
                    <p className="font-medium text-[#0B1F3A] dark:text-white">{acc.full_name}</p>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400">{acc.email}</p>
                  </td>
                  <td className="px-4 py-3 text-xs font-medium text-slate-700 dark:text-slate-300">
                    {ROLE_LABEL[acc.role]}
                  </td>
                  <td className="px-4 py-3 text-xs font-mono text-slate-500 dark:text-slate-400">
                    {acc.linked_entity_type}:{acc.linked_entity_id}
                  </td>
                  <td className="px-4 py-3">
                    <StatusText label={acc.status} />
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                    {acc.created_by_name}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {canManageAccount(session.role, acc.role) && acc.id !== session.id ? (
                      <div className="inline-flex items-center gap-2">
                        {acc.status === 'Active' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleLifecycle(acc.id, 'suspend')}
                            className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline whitespace-nowrap"
                          >
                            Suspend
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleLifecycle(acc.id, 'activate')}
                            className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
                          >
                            Reactivate
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleLifecycle(acc.id, 'revoke_sessions')}
                          className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:underline whitespace-nowrap"
                        >
                          Revoke
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {view === 'bulk' && (
        <div className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Paste CSV rows (<span className="font-mono text-xs">full_name,email,role,section_id,identifier,guardian_name,guardian_phone</span>). Every row passes the same server-side RBAC checks and linked-record verification.
          </p>
          <textarea
            rows={6}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="w-full p-3 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221] text-[#0B1F3A] dark:text-white"
          />
          <button
            type="button"
            disabled={busy || allowedRoles.length === 0}
            onClick={handleBulkImport}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-[#0B1F3A] text-white hover:bg-[#152D4F] dark:bg-[#B48A3E] dark:text-[#0B1F3A] whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Run Bulk Import
          </button>
          {bulkResult && (
            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2">
              {bulkResult.map((r) => (
                <div key={`${r.line}-${r.email}`} className="flex items-center justify-between text-xs py-1">
                  <span className="font-mono text-slate-600 dark:text-slate-300">
                    Line {r.line} · {r.email}
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="text-slate-500">{r.message}</span>
                    <StatusText label={r.status} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {view === 'matrix' && (
        <div className="overflow-x-auto bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="px-4 py-3 font-semibold">Actor Role</th>
                <th className="px-4 py-3 font-semibold">Permitted Target Roles (Create & Manage)</th>
                <th className="px-4 py-3 font-semibold">View Financials</th>
                <th className="px-4 py-3 font-semibold">Audit Logs</th>
                <th className="px-4 py-3 font-semibold">Backups</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {ALL_ROLES.map((r) => (
                <tr key={r}>
                  <td className="px-4 py-3 font-semibold text-[#0B1F3A] dark:text-white">
                    {ROLE_LABEL[r]}
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                    {ROLE_CAN_CREATE[r].length > 0
                      ? ROLE_CAN_CREATE[r].map((t) => ROLE_LABEL[t]).join(' · ')
                      : 'None'}
                  </td>
                  <td className="px-4 py-3">
                    <StatusText label={ROLE_PERMISSIONS.viewAllFinancials.includes(r) ? 'Allowed' : 'Denied'} />
                  </td>
                  <td className="px-4 py-3">
                    <StatusText label={ROLE_PERMISSIONS.viewAuditLogs.includes(r) ? 'Allowed' : 'Denied'} />
                  </td>
                  <td className="px-4 py-3">
                    <StatusText label={ROLE_PERMISSIONS.manageBackups.includes(r) ? 'Allowed' : 'Denied'} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {view === 'audit' && (
        <div className="space-y-4">
          {data.security_incidents.length > 0 && (
            <div className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2">
              <p className="text-xs font-semibold text-[#0B1F3A] dark:text-white">
                Security Incidents ({data.security_incidents.length})
              </p>
              {data.security_incidents.map((inc) => (
                <div key={inc.id} className="flex flex-wrap items-center justify-between gap-2 text-xs py-1.5 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-slate-700 dark:text-slate-300">
                    <strong className="font-mono">{inc.category}</strong> · {inc.summary}
                  </span>
                  <StatusText label={`${inc.severity.toUpperCase()} · ${inc.status}`} />
                </div>
              ))}
            </div>
          )}

          <div className="overflow-x-auto bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3 font-semibold">Timestamp</th>
                  <th className="px-4 py-3 font-semibold">Actor</th>
                  <th className="px-4 py-3 font-semibold">Action</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {data.audit_logs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-2.5 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                      {formatDateTime(log.timestamp)}
                    </td>
                    <td className="px-4 py-2.5 text-[#0B1F3A] dark:text-white whitespace-nowrap">
                      {log.actor_name} <span className="text-slate-400">({log.actor_role})</span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-700 dark:text-slate-300">
                      {log.action}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusText label={log.status} />
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                      {log.reason}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh Audit Stream
          </button>
        </div>
      )}
    </div>
  );
}
