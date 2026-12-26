import React, { useMemo, useState } from 'react';
import { Lock, Search, ShieldCheck } from 'lucide-react';
import { useSchoolData } from '../../context/SchoolDataContext';
import { canViewAuditLogs } from '../../services/rbacEngine';
import type { UserRole } from '../../types/school';

interface AuditLogViewerModuleProps {
  actorRole: UserRole;
}

export const AuditLogViewerModule: React.FC<AuditLogViewerModuleProps> = ({ actorRole }) => {
  const { data } = useSchoolData();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | 'ACCOUNT' | 'ACCOUNTING' | 'SYSTEM'>('ALL');

  const mergedLogs = useMemo(() => {
    const accountRows = data.accountAuditLogs.map((l) => ({
      id: l.id,
      source: 'ACCOUNT' as const,
      actor: l.actor_name || l.actor_email,
      role: l.actor_role,
      action: l.action,
      entity: `${l.entity_type}${l.entity_id ? ` · ${l.entity_id}` : ''}`,
      summary: l.new_value ? `${l.previous_value ? `${l.previous_value} → ` : ''}${l.new_value}` : l.reason,
      status: l.status,
      created_at: l.created_at,
    }));

    const financeRows = data.accountingAuditLogs.map((l) => ({
      id: l.id,
      source: 'ACCOUNTING' as const,
      actor: l.actor_email,
      role: l.actor_role,
      action: l.action,
      entity: `${l.entity_type} · ${l.entity_id}`,
      summary: `${l.previous_value ? `${l.previous_value} → ` : ''}${l.updated_value || l.details}`,
      status: l.action.includes('BLOCKED') || l.action.includes('DENIED') ? 'Denied' : 'Success',
      created_at: l.created_at,
    }));

    const systemRows = data.auditLogs.map((l) => ({
      id: l.id,
      source: 'SYSTEM' as const,
      actor: l.actor_email,
      role: l.actor_role,
      action: l.action,
      entity: l.entity_type,
      summary: l.details,
      status: 'Success',
      created_at: l.created_at,
    }));

    return [...accountRows, ...financeRows, ...systemRows].sort((a, b) =>
      b.created_at.localeCompare(a.created_at)
    );
  }, [data.accountAuditLogs, data.accountingAuditLogs, data.auditLogs]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mergedLogs.filter((row) => {
      if (sourceFilter !== 'ALL' && row.source !== sourceFilter) return false;
      if (statusFilter !== 'ALL' && row.status !== statusFilter) return false;
      if (!q) return true;
      return (
        row.actor.toLowerCase().includes(q) ||
        row.action.toLowerCase().includes(q) ||
        row.entity.toLowerCase().includes(q) ||
        row.summary.toLowerCase().includes(q)
      );
    });
  }, [mergedLogs, query, sourceFilter, statusFilter]);

  if (!canViewAuditLogs(actorRole)) {
    return (
      <div className="border border-red-200 bg-red-50 p-6 text-sm text-red-800">
        Access restricted: Only Administrators and Super Admins may inspect centralized security & financial audit logs.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#B68F43]">
            <Lock className="h-3.5 w-3.5" /> Append-Only Immutable Trail
          </p>
          <h2 className="mt-1 font-serif text-2xl font-semibold text-[#0F294A]">
            Security, Account & Financial Audit Logs
          </h2>
        </div>
        <div className="inline-flex items-center gap-1.5 border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
          <ShieldCheck className="h-4 w-4" /> {mergedLogs.length} Logged Events
        </div>
      </div>

      <div className="grid gap-3 border border-stone-200 bg-white p-4 sm:grid-cols-4">
        <div className="relative sm:col-span-2">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
          <input
            type="text"
            placeholder="Search actor, action, entity, or detail..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full border border-stone-300 py-2 pl-9 pr-3 text-xs"
          />
        </div>
        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value as 'ALL' | 'ACCOUNT' | 'ACCOUNTING' | 'SYSTEM')}
          className="border border-stone-300 bg-white px-3 py-2 text-xs"
        >
          <option value="ALL">All Domains</option>
          <option value="ACCOUNT">Account & RBAC</option>
          <option value="ACCOUNTING">Immutable Ledger</option>
          <option value="SYSTEM">System</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="border border-stone-300 bg-white px-3 py-2 text-xs"
        >
          <option value="ALL">All Outcomes</option>
          <option value="Success">Success</option>
          <option value="Denied">Denied / Blocked</option>
          <option value="Failed">Failed</option>
        </select>
      </div>

      <div className="overflow-x-auto border border-stone-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-stone-200 bg-[#F7F6F1] text-[11px] uppercase tracking-wider text-stone-600">
            <tr>
              <th className="px-4 py-3">Timestamp</th>
              <th className="px-4 py-3">Domain</th>
              <th className="px-4 py-3">Actor</th>
              <th className="px-4 py-3">Action & Entity</th>
              <th className="px-4 py-3">Details / Change</th>
              <th className="px-4 py-3">Outcome</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {filtered.map((row) => (
              <tr key={`${row.source}-${row.id}`} className="hover:bg-[#F7F6F1]/60">
                <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] tabular-nums text-stone-600">
                  {row.created_at.slice(0, 19).replace('T', ' ')}
                </td>
                <td className="px-4 py-3 font-semibold text-[#0F294A]">{row.source}</td>
                <td className="px-4 py-3">
                  <p className="font-medium text-[#0F294A]">{row.actor}</p>
                  <p className="text-[11px] text-stone-500">{row.role}</p>
                </td>
                <td className="px-4 py-3">
                  <p className="font-mono text-[11px] font-semibold text-[#0F294A]">{row.action}</p>
                  <p className="text-[11px] text-stone-500">{row.entity}</p>
                </td>
                <td className="max-w-md px-4 py-3 text-stone-700">{row.summary}</td>
                <td className="px-4 py-3">
                  <span
                    className={`inline-block border px-2 py-0.5 text-[11px] font-medium ${
                      row.status === 'Success'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-red-200 bg-red-50 text-red-700'
                    }`}
                  >
                    {row.status}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
