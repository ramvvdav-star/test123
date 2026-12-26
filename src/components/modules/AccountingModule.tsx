import React, { useState } from 'react';
import { Lock, Receipt } from 'lucide-react';
import type { FeeReceipt, PaymentMethod } from '../../shared/types';
import { apiRequest, type PortalBootstrapPayload } from '../../lib/api';
import { formatDateTime, formatINR } from '../../lib/format';
import { KpiStrip, ReceiptModal, SectionHeading, StatusText } from '../DataPrimitives';

interface Props {
  data: PortalBootstrapPayload;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function AccountingModule({ data, onRefresh, onNotify }: Props) {
  const [tab, setTab] = useState<'queue' | 'ledger' | 'adjustments' | 'dues'>('queue');
  const [receiptOpen, setReceiptOpen] = useState<FeeReceipt | null>(null);
  const [busy, setBusy] = useState(false);

  // Offline entry form
  const [stuId, setStuId] = useState(data.students[0]?.id ?? '');
  const [amount, setAmount] = useState('5000');
  const [method, setMethod] = useState<PaymentMethod>('Cash');
  const [refNo, setRefNo] = useState('');
  const [autoConfirm, setAutoConfirm] = useState(true);

  // Adjustment request form
  const confirmedPayments = data.payment_transactions.filter((p) => p.status === 'Confirmed');
  const [adjPayId, setAdjPayId] = useState(confirmedPayments[0]?.id ?? '');
  const [adjType, setAdjType] = useState<'Refund' | 'Reversal' | 'Concession' | 'Late Fee Waiver'>('Refund');
  const [adjAmount, setAdjAmount] = useState('1000');
  const [adjReason, setAdjReason] = useState('');

  const totalGross = data.student_balances.reduce((s, b) => s + b.gross_payable, 0);
  const totalConfirmed = data.student_balances.reduce((s, b) => s + b.net_paid, 0);
  const totalPending = data.payment_transactions
    .filter((p) => p.status === 'Pending Verification')
    .reduce((s, p) => s + p.amount, 0);
  const totalOutstanding = data.student_balances.reduce((s, b) => s + b.outstanding, 0);

  async function handleVerify(id: string) {
    setBusy(true);
    try {
      const res = await apiRequest(`/api/accounting/payments/${id}/verify`, { method: 'POST' });
      onNotify('success', `Verified & permanently locked. Issued ${res.receipt.receipt_number}.`);
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleReject(id: string) {
    setBusy(true);
    try {
      await apiRequest(`/api/accounting/payments/${id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Reference not matched against bank credit statement.' }),
      });
      onNotify('info', 'Payment marked Rejected and logged for parent visibility.');
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTestDeleteLock(id: string) {
    try {
      await apiRequest(`/api/accounting/payments/${id}`, { method: 'DELETE' });
    } catch (err: any) {
      onNotify('info', `Ledger protection active: ${err.message}`);
      await onRefresh();
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest('/api/accounting/payments', {
        method: 'POST',
        body: JSON.stringify({
          student_id: stuId,
          amount: Number(amount),
          method,
          reference_number: refNo,
          idempotency_key: `idem-${refNo.trim().toLowerCase()}`,
          auto_confirm_offline: method !== 'UPI' && autoConfirm,
        }),
      });
      onNotify(
        'success',
        res.receipt
          ? `Confirmed & locked with receipt ${res.receipt.receipt_number}.`
          : 'Submitted to Pending Verification queue (UPI screenshots never auto-confirm).'
      );
      setRefNo('');
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestAdjustment(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/accounting/adjustments', {
        method: 'POST',
        body: JSON.stringify({
          original_payment_id: adjPayId,
          type: adjType,
          amount: Number(adjAmount),
          reason: adjReason,
        }),
      });
      onNotify('success', 'Adjustment queued for separate maker-checker approval.');
      setAdjReason('');
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDecideAdjustment(id: string, decision: 'Approved' | 'Rejected') {
    setBusy(true);
    try {
      await apiRequest(`/api/accounting/adjustments/${id}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision, decision_note: `${decision} in reconciliation centre.` }),
      });
      onNotify('success', `Adjustment ${decision.toLowerCase()}.`);
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  const pendingQueue = data.payment_transactions.filter((p) => p.status === 'Pending Verification');

  return (
    <div className="space-y-6">
      <SectionHeading
        title="Immutable Fee Accounting & Reconciliation"
        description="Confirmed payments are permanently locked for all roles including Super Admin. Uploaded screenshots strictly require manual bank verification before receipts are issued."
      />

      <KpiStrip
        items={[
          { label: 'Total Assessed Fees', value: formatINR(totalGross), meta: 'Current session' },
          { label: 'Net Confirmed Collected', value: formatINR(totalConfirmed), meta: `${confirmedPayments.length} locked entries` },
          { label: 'Pending Verification', value: formatINR(totalPending), meta: `${pendingQueue.length} awaiting check` },
          { label: 'Outstanding Dues', value: formatINR(totalOutstanding), meta: 'Across active students' },
        ]}
      />

      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg w-fit">
        {[
          { id: 'queue', label: `Verification Queue (${pendingQueue.length})` },
          { id: 'ledger', label: `Immutable Ledger (${data.payment_transactions.length})` },
          { id: 'adjustments', label: `Maker-Checker (${data.financial_adjustments.length})` },
          { id: 'dues', label: 'Student Balances' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as any)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              tab === t.id
                ? 'bg-white dark:bg-[#0D1E35] text-[#0B1F3A] dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#0B1F3A] dark:hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'queue' && (
        <div className="space-y-6">
          <div className="overflow-x-auto bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500">
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Method & UTR</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Verification Note</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {pendingQueue.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                      No pending payments awaiting bank verification.
                    </td>
                  </tr>
                ) : (
                  pendingQueue.map((p) => {
                    const stu = data.students.find((s) => s.id === p.student_id);
                    return (
                      <tr key={p.id}>
                        <td className="px-4 py-3 font-medium text-[#0B1F3A] dark:text-white">
                          {stu?.full_name ?? p.student_id}
                          <p className="text-xs text-slate-500 font-normal">by {p.submitted_by_name}</p>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">
                          {p.method} · {p.reference_number}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                          {formatINR(p.amount)}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                          {p.screenshot_note || 'Pending statement check'}
                        </td>
                        <td className="px-4 py-3 text-right space-x-3 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleVerify(p.id)}
                            className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                          >
                            Verify & Lock
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleReject(p.id)}
                            className="text-xs font-semibold text-red-700 dark:text-red-400 hover:underline"
                          >
                            Reject
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <form
            onSubmit={handleRecordPayment}
            className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Record Payment Entry (Offline Cash / Cheque / Bank Transfer / UPI)
            </h3>
            <div className="grid sm:grid-cols-4 gap-3">
              <select
                value={stuId}
                onChange={(e) => setStuId(e.target.value)}
                className="px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
              >
                {data.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                required
                min={1}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Amount (INR)"
                className="px-3 py-2 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
              />
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                className="px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
              >
                <option value="Cash">Cash</option>
                <option value="Cheque">Cheque</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="UPI">UPI (Always Pending)</option>
              </select>
              <input
                required
                value={refNo}
                onChange={(e) => setRefNo(e.target.value)}
                placeholder="Unique Ref / UTR"
                className="px-3 py-2 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <input
                  type="checkbox"
                  checked={method !== 'UPI' && autoConfirm}
                  disabled={method === 'UPI'}
                  onChange={(e) => setAutoConfirm(e.target.checked)}
                />
                Confirm & issue immutable receipt immediately (disabled for UPI screenshots)
              </label>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold rounded-md bg-[#0B1F3A] text-white hover:bg-[#152D4F] dark:bg-[#B48A3E] dark:text-[#0B1F3A] whitespace-nowrap"
              >
                Record Entry
              </button>
            </div>
          </form>
        </div>
      )}

      {tab === 'ledger' && (
        <div className="overflow-x-auto bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="px-4 py-3 font-semibold">Date</th>
                <th className="px-4 py-3 font-semibold">Student</th>
                <th className="px-4 py-3 font-semibold">Reference</th>
                <th className="px-4 py-3 text-right font-semibold">Amount</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Receipt / Lock</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {data.payment_transactions.map((p) => {
                const stu = data.students.find((s) => s.id === p.student_id);
                const rcp = data.fee_receipts.find((r) => r.id === p.receipt_id);
                return (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                      {formatDateTime(p.submitted_at)}
                    </td>
                    <td className="px-4 py-3 font-medium text-[#0B1F3A] dark:text-white">
                      {stu?.full_name ?? p.student_id}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-300">
                      {p.method} · {p.reference_number}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                      {formatINR(p.amount)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText label={p.is_locked ? `${p.status} · Locked` : p.status} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-3">
                      {rcp && (
                        <button
                          type="button"
                          onClick={() => setReceiptOpen(rcp)}
                          className="inline-flex items-center gap-1 font-medium text-[#0B1F3A] dark:text-[#E5C989] hover:underline"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          {rcp.receipt_number}
                        </button>
                      )}
                      {p.is_locked && (
                        <button
                          type="button"
                          onClick={() => handleTestDeleteLock(p.id)}
                          className="inline-flex items-center gap-1 text-slate-500 hover:text-red-700"
                          title="Verify immutable deletion block"
                        >
                          <Lock className="w-3 h-3" />
                          Test Lock
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'adjustments' && (
        <div className="space-y-6">
          <div className="overflow-x-auto bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="px-4 py-3 font-semibold">Type & Payment</th>
                  <th className="px-4 py-3 text-right font-semibold">Amount</th>
                  <th className="px-4 py-3 font-semibold">Requested By</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 text-right font-semibold">Maker-Checker Decision</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {data.financial_adjustments.map((adj) => (
                  <tr key={adj.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#0B1F3A] dark:text-white">{adj.type}</p>
                      <p className="text-slate-500 font-mono">{adj.original_payment_id} · {adj.reason}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                      {formatINR(adj.amount)}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {adj.requested_by_name}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText label={adj.status} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-3">
                      {adj.status === 'Pending Approval' ? (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDecideAdjustment(adj.id, 'Approved')}
                            className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDecideAdjustment(adj.id, 'Rejected')}
                            className="font-semibold text-red-700 dark:text-red-400 hover:underline"
                          >
                            Reject
                          </button>
                        </>
                      ) : (
                        <span className="text-slate-500">by {adj.decided_by_name}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form
            onSubmit={handleRequestAdjustment}
            className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Request Linked Refund / Reversal / Waiver (Requires Separate Approver)
            </h3>
            <div className="grid sm:grid-cols-4 gap-3">
              <select
                value={adjPayId}
                onChange={(e) => setAdjPayId(e.target.value)}
                className="px-3 py-2 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
              >
                {confirmedPayments.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id} ({formatINR(p.amount)})
                  </option>
                ))}
              </select>
              <select
                value={adjType}
                onChange={(e) => setAdjType(e.target.value as any)}
                className="px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
              >
                <option value="Refund">Refund</option>
                <option value="Reversal">Reversal</option>
                <option value="Concession">Concession</option>
                <option value="Late Fee Waiver">Late Fee Waiver</option>
              </select>
              <input
                type="number"
                min={1}
                required
                value={adjAmount}
                onChange={(e) => setAdjAmount(e.target.value)}
                className="px-3 py-2 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
              />
              <input
                required
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="Audit reason"
                className="px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-xs font-semibold rounded-md bg-[#0B1F3A] text-white hover:bg-[#152D4F] dark:bg-[#B48A3E] dark:text-[#0B1F3A]"
            >
              Submit Maker Request
            </button>
          </form>
        </div>
      )}

      {tab === 'dues' && (
        <div className="overflow-x-auto bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="px-4 py-3 font-semibold">Student</th>
                <th className="px-4 py-3 text-right font-semibold">Gross Payable</th>
                <th className="px-4 py-3 text-right font-semibold">Confirmed Paid</th>
                <th className="px-4 py-3 text-right font-semibold">Pending Check</th>
                <th className="px-4 py-3 text-right font-semibold">Outstanding</th>
                <th className="px-4 py-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {data.student_balances.map((b) => {
                const stu = data.students.find((s) => s.id === b.student_id);
                return (
                  <tr key={b.student_id}>
                    <td className="px-4 py-3 font-medium text-[#0B1F3A] dark:text-white">
                      {stu?.full_name ?? b.student_id}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{formatINR(b.gross_payable)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{formatINR(b.net_paid)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                      {formatINR(b.total_pending_verification)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                      {formatINR(b.outstanding)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText label={b.status} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ReceiptModal
        receipt={receiptOpen}
        student={data.students.find((s) => s.id === receiptOpen?.student_id)}
        school={data.school}
        onClose={() => setReceiptOpen(null)}
      />
    </div>
  );
}
