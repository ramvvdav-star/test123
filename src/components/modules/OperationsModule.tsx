import React, { useState } from 'react';
import { Bell, BookOpen, Database, RotateCcw } from 'lucide-react';
import { ALL_ROLES, ROLE_LABEL, hasRolePermission } from '../../shared/rbac';
import { apiRequest, type PortalBootstrapPayload } from '../../lib/api';
import { DELIVERY_STATUS_LABEL, formatDate, formatDateTime, formatINR } from '../../lib/format';
import { LIBRARY_HALL_URL, SectionHeading, StatusText } from '../DataPrimitives';

interface Props {
  section: 'library' | 'transport' | 'hr-payroll' | 'admin-ops' | 'notifications' | 'audit-report';
  data: PortalBootstrapPayload;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function OperationsModule({ section, data, onRefresh, onNotify }: Props) {
  const { session } = data;
  const [busy, setBusy] = useState(false);

  // Library issue state
  const [bookId, setBookId] = useState(data.library_books[0]?.id ?? '');
  const [borrowerId, setBorrowerId] = useState(data.students[0]?.id ?? '');

  // Leave request state
  const [leaveReason, setLeaveReason] = useState('');
  const [leaveType, setLeaveType] = useState<'Casual' | 'Sick' | 'Academic'>('Casual');

  // Broadcast notification state
  const [ntfTitle, setNtfTitle] = useState('');
  const [ntfBody, setNtfBody] = useState('');
  const [ntfChannel, setNtfChannel] = useState<'in_app' | 'whatsapp' | 'email' | 'push' | 'sms'>('whatsapp');

  async function handleIssueBook(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/library/loans', {
        method: 'POST',
        body: JSON.stringify({ book_id: bookId, borrower_id: borrowerId }),
      });
      onNotify('success', 'Book issued and available stock decremented.');
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleReturnBook(id: string) {
    setBusy(true);
    try {
      await apiRequest(`/api/library/loans/${id}/return`, { method: 'POST' });
      onNotify('success', 'Book returned and stock restored.');
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleApplyLeave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/leaves', {
        method: 'POST',
        body: JSON.stringify({ leave_type: leaveType, reason: leaveReason }),
      });
      onNotify('success', 'Leave request submitted for approval.');
      setLeaveReason('');
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleLeaveDecision(id: string, decision: 'Approved' | 'Rejected') {
    setBusy(true);
    try {
      await apiRequest(`/api/leaves/${id}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      onNotify('success', `Leave request ${decision.toLowerCase()}.`);
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleBroadcast(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ notification: { delivery_status: keyof typeof DELIVERY_STATUS_LABEL; provider_response: string } }>('/api/notifications/broadcast', {
        method: 'POST',
        body: JSON.stringify({ title: ntfTitle, message: ntfBody, channel: ntfChannel, recipient_role: 'all' }),
      });
      onNotify('info', `Channel ${ntfChannel} status: ${DELIVERY_STATUS_LABEL[res.notification.delivery_status]} — ${res.notification.provider_response}`);
      setNtfTitle('');
      setNtfBody('');
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRestoreDrill() {
    setBusy(true);
    try {
      const res = await apiRequest('/api/backups/verify-restore', { method: 'POST' });
      onNotify('success', `Restore drill verified checksum ${res.backup.checksum} with ${res.orphan_accounts} orphan accounts.`);
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleResetSandbox() {
    setBusy(true);
    try {
      await apiRequest('/api/backups/reset-sandbox', { method: 'POST' });
      onNotify('info', 'Sandbox dataset reset cleanly to initial sample state.');
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  if (section === 'library') {
    const canManage = hasRolePermission(session.role, 'manageLibrary');
    return (
      <div className="space-y-6">
        <SectionHeading
          title="Library Catalogue & Circulation"
          description="ISBN inventory tracking, issue/return lifecycle, stock consistency, and overdue fine visibility."
        />
        <div className="grid lg:grid-cols-3 gap-6 items-stretch">
          <div className="rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900">
            <img
              src={LIBRARY_HALL_URL}
              alt="Royal International School Library Hall"
              referrerPolicy="no-referrer"
              className="w-full h-56 lg:h-full object-cover"
            />
          </div>
          <div className="lg:col-span-2 bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Catalogue ({data.library_books.length} Titles)
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {data.library_books.map((bk) => (
                <div key={bk.id} className="py-2.5 flex items-center justify-between gap-4">
                  <div>
                    <p className="font-semibold text-[#0B1F3A] dark:text-white">{bk.title}</p>
                    <p className="text-slate-500">
                      {bk.author} · ISBN <span className="font-mono">{bk.isbn}</span> · Shelf {bk.shelf_code}
                    </p>
                  </div>
                  <span className="font-mono whitespace-nowrap tabular-nums">
                    {bk.available_copies}/{bk.total_copies} avail
                  </span>
                </div>
              ))}
            </div>
            {canManage && (
              <form onSubmit={handleIssueBook} className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-2">
                <select value={bookId} onChange={(e) => setBookId(e.target.value)} className="flex-1 min-w-[160px] px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]">
                  {data.library_books.map((b) => (
                    <option key={b.id} value={b.id}>{b.title}</option>
                  ))}
                </select>
                <select value={borrowerId} onChange={(e) => setBorrowerId(e.target.value)} className="flex-1 min-w-[140px] px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]">
                  {data.students.map((s) => (
                    <option key={s.id} value={s.id}>{s.full_name}</option>
                  ))}
                </select>
                <button type="submit" disabled={busy} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-[#0B1F3A] text-white dark:bg-[#B48A3E] dark:text-[#0B1F3A] whitespace-nowrap">
                  <BookOpen className="w-3.5 h-3.5" />
                  Issue Book
                </button>
              </form>
            )}
          </div>
        </div>

        <div className="overflow-x-auto bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="px-4 py-3 font-semibold">Borrower</th>
                <th className="px-4 py-3 font-semibold">Book</th>
                <th className="px-4 py-3 font-semibold">Due Date</th>
                <th className="px-4 py-3 text-right font-semibold">Fine</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {data.library_loans.map((ln) => {
                const bk = data.library_books.find((b) => b.id === ln.book_id);
                return (
                  <tr key={ln.id}>
                    <td className="px-4 py-2.5 font-medium text-[#0B1F3A] dark:text-white">{ln.borrower_name}</td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{bk?.title ?? ln.book_id}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{formatDate(ln.due_date)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatINR(ln.fine_amount)}</td>
                    <td className="px-4 py-2.5"><StatusText label={ln.status} /></td>
                    <td className="px-4 py-2.5 text-right">
                      {canManage && ln.status !== 'Returned' ? (
                        <button type="button" onClick={() => handleReturnBook(ln.id)} className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline">
                          Mark Returned
                        </button>
                      ) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (section === 'transport') {
    return (
      <div className="space-y-6">
        <SectionHeading
          title="Transport Routes & Fleet Compliance"
          description="Bus schedules, stop fees, driver contacts, and insurance expiry tracking. Live GPS tracking requires an external GPS hardware feed (not yet connected)."
        />
        <div className="grid md:grid-cols-2 gap-6">
          {data.transport_routes.map((rt) => (
            <div key={rt.id} className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">{rt.route_code} · {rt.name}</h3>
                  <p className="text-xs font-mono text-slate-500">{rt.vehicle_number} · Driver: {rt.driver_name} ({rt.driver_phone})</p>
                </div>
                <StatusText label={`Insurance ${formatDate(rt.insurance_expiry)}`} />
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {rt.stops.map((st) => (
                  <div key={st.name} className="py-1.5 flex items-center justify-between">
                    <span className="text-slate-700 dark:text-slate-300">{st.name}</span>
                    <span className="font-mono text-slate-500 tabular-nums">{st.pickup_time} · {formatINR(st.monthly_fee)}/mo</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (section === 'hr-payroll') {
    const canApprove = hasRolePermission(session.role, 'approveLeaves');
    return (
      <div className="space-y-6">
        <SectionHeading
          title="HR, Leaves, Payroll & Tasks"
          description="Confidential HR notes and payroll runs are strictly role-isolated server-side."
        />

        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">Leave Requests</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {data.leave_requests.map((lv) => (
                <div key={lv.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-[#0B1F3A] dark:text-white">{lv.applicant_name} · {lv.leave_type}</p>
                    <p className="text-slate-500">{formatDate(lv.from_date)} to {formatDate(lv.to_date)} · {lv.reason}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusText label={lv.status} />
                    {canApprove && lv.status === 'Pending' && (
                      <>
                        <button type="button" onClick={() => handleLeaveDecision(lv.id, 'Approved')} className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline">Approve</button>
                        <button type="button" onClick={() => handleLeaveDecision(lv.id, 'Rejected')} className="text-red-700 dark:text-red-400 font-semibold hover:underline">Reject</button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <form onSubmit={handleApplyLeave} className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-2">
              <select value={leaveType} onChange={(e) => setLeaveType(e.target.value as any)} className="px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]">
                <option value="Casual">Casual</option>
                <option value="Sick">Sick</option>
                <option value="Academic">Academic</option>
              </select>
              <input required value={leaveReason} onChange={(e) => setLeaveReason(e.target.value)} placeholder="Leave reason" className="flex-1 min-w-[160px] px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]" />
              <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold rounded-md bg-[#0B1F3A] text-white dark:bg-[#B48A3E] dark:text-[#0B1F3A] whitespace-nowrap">
                Apply Leave
              </button>
            </form>
          </div>

          <div className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">Payroll Ledger</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {data.payroll_runs.map((pr) => (
                <div key={pr.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-[#0B1F3A] dark:text-white">{pr.employee_name}</p>
                    <p className="text-slate-500">{pr.month_label} · {pr.department}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono font-semibold text-[#0B1F3A] dark:text-white tabular-nums">{formatINR(pr.net_pay)}</p>
                    <StatusText label={pr.status} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {data.employee_tasks.length > 0 && (
          <div className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">Assigned Operational Tasks</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {data.employee_tasks.map((t) => (
                <div key={t.id} className="py-2 flex items-center justify-between gap-3">
                  <span className="text-slate-700 dark:text-slate-300">{t.title} · Due {formatDate(t.due_date)}</span>
                  <StatusText label={`${t.priority} · ${t.status}`} />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (section === 'admin-ops') {
    return (
      <div className="space-y-6">
        <SectionHeading
          title="Admissions, Visitors, Inventory & Expenses"
          description="Daily institutional operations tracked in one unified console."
        />
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">Admissions Pipeline</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {data.admissions.map((adm) => (
                <div key={adm.id} className="py-2 flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-[#0B1F3A] dark:text-white">{adm.applicant_name}</p>
                    <p className="text-slate-500">Guardian: {adm.guardian_name} · {adm.guardian_phone}</p>
                  </div>
                  <StatusText label={adm.status} />
                </div>
              ))}
            </div>
          </div>
          <div className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">Visitor Register</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {data.visitors.map((v) => (
                <div key={v.id} className="py-2 flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-[#0B1F3A] dark:text-white">{v.visitor_name}</p>
                    <p className="text-slate-500">{v.purpose} · Host: {v.host_name}</p>
                  </div>
                  <StatusText label={v.check_out ? 'Checked Out' : 'On Campus'} />
                </div>
              ))}
            </div>
          </div>
          <div className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">Inventory & Assets</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {data.inventory_assets.map((inv) => (
                <div key={inv.id} className="py-2 flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-[#0B1F3A] dark:text-white">{inv.name} ({inv.quantity})</p>
                    <p className="text-slate-500 font-mono">{inv.asset_code} · {inv.location}</p>
                  </div>
                  <StatusText label={inv.condition} />
                </div>
              ))}
            </div>
          </div>
          <div className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">Expenses & Vouchers</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {data.expenses.map((ex) => (
                <div key={ex.id} className="py-2 flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-[#0B1F3A] dark:text-white">{ex.title}</p>
                    <p className="text-slate-500 font-mono">{ex.voucher_no} · {ex.department}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono font-semibold tabular-nums">{formatINR(ex.amount)}</p>
                    <StatusText label={ex.status} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (section === 'notifications') {
    const canBroadcast = hasRolePermission(session.role, 'sendBroadcastNotifications');
    return (
      <div className="space-y-6">
        <SectionHeading
          title="Notifications & Delivery Truthfulness Centre"
          description="Every dispatch records its real state: Successful (in-app), Queued, Simulated, Awaiting config, or Failed. External channels never claim delivery without provider confirmation."
        />
        {canBroadcast && (
          <form onSubmit={handleBroadcast} className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <div className="grid sm:grid-cols-3 gap-3">
              <input required value={ntfTitle} onChange={(e) => setNtfTitle(e.target.value)} placeholder="Broadcast title" className="px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]" />
              <select value={ntfChannel} onChange={(e) => setNtfChannel(e.target.value as any)} className="px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]">
                <option value="in_app">In-App Inbox (Live)</option>
                <option value="whatsapp">WhatsApp Cloud API</option>
                <option value="email">Transactional Email</option>
                <option value="push">PWA Web Push</option>
                <option value="sms">SMS Gateway</option>
              </select>
              <button type="submit" disabled={busy} className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-[#0B1F3A] text-white dark:bg-[#B48A3E] dark:text-[#0B1F3A] whitespace-nowrap">
                <Bell className="w-3.5 h-3.5" />
                Dispatch Notice
              </button>
            </div>
            <input required value={ntfBody} onChange={(e) => setNtfBody(e.target.value)} placeholder="Message content" className="w-full px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]" />
          </form>
        )}
        <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#0D1E35]">
          {data.notifications.map((n) => (
            <div key={n.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5">
                <p className="font-semibold text-[#0B1F3A] dark:text-white">{n.title}</p>
                <p className="text-slate-600 dark:text-slate-300">{n.message}</p>
                <p className="text-slate-400 font-mono">{n.channel} · {formatDateTime(n.created_at)} · {n.provider_response}</p>
              </div>
              <StatusText label={DELIVERY_STATUS_LABEL[n.delivery_status]} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Backup Verification & Honest Audit Implementation Report
  return (
    <div className="space-y-6">
      <SectionHeading
        title="System Readiness, Backups & Audit Report"
        description="Honest status matrix separating verified local implementations from external providers requiring credentials or hardware."
        action={
          hasRolePermission(session.role, 'manageBackups') ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleRestoreDrill}
                className="inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-md bg-[#0B1F3A] text-white dark:bg-[#B48A3E] dark:text-[#0B1F3A] whitespace-nowrap"
              >
                <Database className="w-3.5 h-3.5" />
                Run Restore Drill
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleResetSandbox}
                className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Sandbox
              </button>
            </div>
          ) : undefined
        }
      />

      {data.last_backup_meta && (
        <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#0D1E35] text-xs flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <p className="font-semibold text-[#0B1F3A] dark:text-white">
              Last Verified Restore Drill · {formatDateTime(data.last_backup_meta.last_restore_test_at)}
            </p>
            <p className="font-mono text-slate-500">
              SHA-256 checksum {data.last_backup_meta.checksum} · {data.last_backup_meta.record_counts.accounts} accounts · {data.last_backup_meta.record_counts.payments} payments
            </p>
          </div>
          <StatusText label={data.last_backup_meta.restore_verified ? 'Restore Verified' : 'Check Failed'} />
        </div>
      )}

      <div className="overflow-x-auto bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <th className="px-4 py-3 font-semibold">Provider / Subsystem</th>
              <th className="px-4 py-3 font-semibold">Configuration Detail</th>
              <th className="px-4 py-3 text-right font-semibold">Current Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {Object.entries(data.providers).map(([key, prov]) => (
              <tr key={key}>
                <td className="px-4 py-2.5 font-medium text-[#0B1F3A] dark:text-white">{prov.label}</td>
                <td className="px-4 py-2.5 text-slate-500">{prov.detail}</td>
                <td className="px-4 py-2.5 text-right">
                  <StatusText label={prov.status === 'awaiting_config' ? 'Awaiting config' : prov.status === 'active_local' ? 'Active (Local Server)' : 'Configured'} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3 text-xs">
        <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">
          Repository Audit Resolution Summary ({ALL_ROLES.length} Roles Hardened)
        </h3>
        <div className="grid sm:grid-cols-2 gap-4 text-slate-600 dark:text-slate-300">
          <div className="space-y-1.5">
            <p className="font-semibold text-emerald-700 dark:text-emerald-400">Completed & Test-Verified</p>
            <p>1. Single authoritative RBAC matrix (super_admin included in create/reset).</p>
            <p>2. Transactional account provisioning with linked records & automatic rollback.</p>
            <p>3. Atomic RFID pipeline (card resolution, 180s cooldown, attendance upsert, alert queue).</p>
            <p>4. Immutable payment ledger, HTTP 409 lock guard, maker-checker self-approval block.</p>
            <p>5. Server-side parent-child & teacher-section data isolation.</p>
            <p>6. Automated test suite (`npm test`) & CSV formula sanitization.</p>
          </div>
          <div className="space-y-1.5">
            <p className="font-semibold text-amber-700 dark:text-amber-400">Awaiting External Infrastructure / Hardware</p>
            <p>1. Hosted SQL database (Cloud SQL quota exceeded; Firebase setup declined — running atomic local server store).</p>
            <p>2. Physical ESP32/PN532 RFID readers with per-device HMAC env secrets.</p>
            <p>3. WhatsApp Cloud API, Resend Email, VAPID Push, and SMS gateway keys.</p>
            <p>4. Live payment gateway webhook secret & bank feed reconciliation.</p>
            <p>5. Live bus GPS tracking provider feed.</p>
            <p>Copy-ready SQL & Edge Function patches are included under <span className="font-mono">/supabase-upgrades/</span>.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
