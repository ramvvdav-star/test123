import React, { useMemo, useState } from 'react';
import { CheckCircle2, Lock, RotateCcw, ShieldAlert, XCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSchoolData } from '../../context/SchoolDataContext';
import { formatINR } from '../../services/accountingEngine';
import { getEligibleAdjustableAmount } from '../../services/immutableLedgerEngine';
import type { FinancialAdjustmentRecord, FinancialAdjustmentType } from '../../types/school';

export const FinancialAdjustmentsTab: React.FC<{
  selectedSessionId: string;
  canMutate: boolean;
  notify: (msg: string) => void;
}> = ({ selectedSessionId, canMutate, notify }) => {
  const { user } = useAuth();
  const { data, createFinancialAdjustment, decideFinancialAdjustment } = useSchoolData();

  const confirmedTxns = useMemo(
    () =>
      data.paymentTransactions.filter(
        (t) =>
          t.status === 'Confirmed' &&
          (selectedSessionId === 'all' || t.academic_session_id === selectedSessionId)
      ),
    [data.paymentTransactions, selectedSessionId]
  );

  const [txnId, setTxnId] = useState(confirmedTxns[0]?.id || '');
  const [studentId, setStudentId] = useState(data.students[0]?.id || '');
  const [adjType, setAdjType] = useState<FinancialAdjustmentType>('Reversal');
  const [execMode, setExecMode] = useState<FinancialAdjustmentRecord['execution_mode']>('Bookkeeping Adjustment');
  const [amount, setAmount] = useState<number>(0);
  const [reason, setReason] = useState('');
  const [supportRef, setSupportRef] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const selectedTxn = confirmedTxns.find((t) => t.id === txnId);
  const eligibility = useMemo(
    () => (selectedTxn ? getEligibleAdjustableAmount(selectedTxn, data.financialAdjustments) : null),
    [selectedTxn, data.financialAdjustments]
  );

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !canMutate) return;
    setSubmitting(true);
    try {
      const targetStudentId = selectedTxn?.student_id || studentId;
      const targetSessionId =
        selectedTxn?.academic_session_id ||
        (selectedSessionId === 'all'
          ? data.academicSessions.find((s) => s.is_current)?.id || 'sess-2026-27'
          : selectedSessionId);

      const adj = await createFinancialAdjustment({
        originalTransactionId:
          adjType === 'Reversal' || adjType === 'Refund' || adjType === 'Correction'
            ? selectedTxn?.id || null
            : null,
        originalReceiptId: selectedTxn?.receipt_id || null,
        studentId: targetStudentId,
        academicSessionId: targetSessionId,
        adjustmentType: adjType,
        executionMode: execMode,
        amount: Number(amount),
        reason,
        supportingReference: supportRef,
        actorId: user.id || user.email,
        actorName: user.fullName,
        actorEmail: user.email,
        actorRole: user.role,
      });

      setAmount(0);
      setReason('');
      setSupportRef('');
      notify(`Adjustment request ${adj.adjustment_number} submitted for maker-checker approval.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to submit adjustment request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecision = async (adj: FinancialAdjustmentRecord, decision: 'Approve' | 'Reject') => {
    if (!user) return;
    try {
      await decideFinancialAdjustment({
        adjustmentId: adj.id,
        decision,
        decisionNotes: `${decision}d via Financial Adjustments queue by ${user.fullName}.`,
        actorId: user.id || user.email,
        actorName: user.fullName,
        actorEmail: user.email,
        actorRole: user.role,
      });
      notify(`Adjustment ${adj.adjustment_number} ${decision.toLowerCase()}d. Original transaction remains immutable.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Decision blocked.');
    }
  };

  return (
    <div className="space-y-6 text-xs">
      <div className="flex flex-wrap items-start gap-3 border border-[#D4AD60]/60 bg-[#FDF9F0] p-4 text-[#0F294A]">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#B68F43]" />
        <div>
          <p className="font-semibold">Immutable Correction &amp; Maker-Checker Governance</p>
          <p className="mt-0.5 text-stone-700">
            Confirmed payments and receipts can never be edited or deleted. All reversals, refunds, corrections, and additional adjustments require a linked entry, a mandatory reason, and approval by a <strong>different</strong> authorized staff member.
          </p>
        </div>
      </div>

      {canMutate && (
        <form onSubmit={handleRequest} className="space-y-4 border border-[#0F294A]/12 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 font-serif text-lg font-semibold text-[#0F294A]">
              <RotateCcw className="h-4 w-4 text-[#B68F43]" />
              Submit Linked Financial Adjustment Request
            </h3>
            {eligibility && (adjType === 'Reversal' || adjType === 'Refund') && (
              <span className="font-mono text-xs text-stone-700">
                Eligible Balance: <strong className="text-[#0F294A]">{formatINR(eligibility.remainingEligible)}</strong> of {formatINR(eligibility.originalAmount)}
              </span>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block font-semibold text-[#525B66]">Adjustment Type *</label>
              <select
                value={adjType}
                onChange={(e) => setAdjType(e.target.value as FinancialAdjustmentType)}
                className="w-full border border-stone-300 bg-white px-3 py-2"
              >
                <option value="Reversal">Reversal (linked to confirmed txn)</option>
                <option value="Refund">Refund (payout / gateway refund)</option>
                <option value="Correction">Correction</option>
                <option value="Additional Payment">Additional Payment</option>
                <option value="Fee Adjustment">Fee Adjustment</option>
              </select>
            </div>

            {adjType === 'Reversal' || adjType === 'Refund' || adjType === 'Correction' ? (
              <div>
                <label className="mb-1 block font-semibold text-[#525B66]">Original Confirmed Txn *</label>
                <select
                  required
                  value={txnId}
                  onChange={(e) => setTxnId(e.target.value)}
                  className="w-full border border-stone-300 bg-white px-3 py-2"
                >
                  <option value="">Select locked transaction...</option>
                  {confirmedTxns.map((t) => {
                    const stu = data.students.find((s) => s.id === t.student_id);
                    return (
                      <option key={t.id} value={t.id}>
                        {stu?.full_name || t.student_id} · {formatINR(t.amount)} · {t.reference_number || t.id}
                      </option>
                    );
                  })}
                </select>
              </div>
            ) : (
              <div>
                <label className="mb-1 block font-semibold text-[#525B66]">Student *</label>
                <select
                  value={studentId}
                  onChange={(e) => setStudentId(e.target.value)}
                  className="w-full border border-stone-300 bg-white px-3 py-2"
                >
                  {data.students.map((s) => (
                    <option key={s.id} value={s.id}>{s.full_name} ({s.admission_number})</option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block font-semibold text-[#525B66]">Execution Mode *</label>
              <select
                value={execMode}
                onChange={(e) => setExecMode(e.target.value as FinancialAdjustmentRecord['execution_mode'])}
                className="w-full border border-stone-300 bg-white px-3 py-2"
              >
                <option value="Bookkeeping Adjustment">Bookkeeping Adjustment</option>
                <option value="Gateway Refund">Gateway Refund (Online Verified)</option>
                <option value="Offline Payout">Offline Payout (Bank / Cheque)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-[#525B66]">Amount (₹) *</label>
              <input
                type="number"
                required
                min={1}
                step="0.01"
                value={amount || ''}
                onChange={(e) => setAmount(Number(e.target.value))}
                className="w-full border border-stone-300 px-3 py-2 font-mono"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <input
              type="text"
              required
              minLength={5}
              placeholder="Mandatory audit reason (min 5 chars) *"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="border border-stone-300 px-3 py-2 sm:col-span-2"
            />
            <input
              type="text"
              placeholder="Supporting reference / voucher no."
              value={supportRef}
              onChange={(e) => setSupportRef(e.target.value)}
              className="border border-stone-300 px-3 py-2 font-mono"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="bg-[#0F294A] px-5 py-2.5 font-semibold text-white hover:bg-[#091B33] disabled:opacity-50"
          >
            {submitting ? 'Submitting...' : 'Submit for Checker Approval'}
          </button>
        </form>
      )}

      {/* Adjustment Register */}
      <div className="space-y-3 border border-[#0F294A]/12 bg-white p-5">
        <h3 className="font-serif text-lg font-semibold text-[#0F294A]">
          Financial Adjustments &amp; Maker-Checker Queue ({data.financialAdjustments.length})
        </h3>
        {data.financialAdjustments.length === 0 ? (
          <p className="border border-stone-200 bg-[#F7F6F1] p-6 text-center text-stone-500">
            No financial adjustment requests recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="border-b border-stone-200 bg-[#F7F6F1] text-[11px] uppercase tracking-wider text-stone-600">
                <tr>
                  <th className="px-3 py-2.5">Adjustment #</th>
                  <th className="px-3 py-2.5">Student &amp; Original Txn</th>
                  <th className="px-3 py-2.5">Type / Mode</th>
                  <th className="px-3 py-2.5">Amount</th>
                  <th className="px-3 py-2.5">Maker / Checker</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {data.financialAdjustments.map((adj) => {
                  const stu = data.students.find((s) => s.id === adj.student_id);
                  const callerId = user?.id || user?.email || '';
                  const isSelf = adj.requested_by_id === callerId;
                  return (
                    <tr key={adj.id}>
                      <td className="px-3 py-2.5 font-mono font-semibold text-[#0F294A]">
                        {adj.adjustment_number}
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-[#0F294A]">{stu?.full_name || adj.student_id}</p>
                        <p className="font-mono text-[11px] text-stone-500">
                          Ref: {adj.original_transaction_id || 'Standalone'} · {adj.reason}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-[#0F294A]">{adj.adjustment_type}</p>
                        <p className="text-[11px] text-stone-500">{adj.execution_mode}</p>
                      </td>
                      <td className="px-3 py-2.5 font-mono font-semibold tabular-nums text-[#0F294A]">
                        {formatINR(adj.amount)}
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-stone-600">
                        <p>Maker: {adj.requested_by_name}</p>
                        {adj.approved_by_name && <p>Checker: {adj.approved_by_name}</p>}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-block border px-2 py-0.5 text-[11px] font-medium ${
                            adj.status === 'Approved' || adj.status === 'Processed'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : adj.status === 'Rejected'
                              ? 'border-red-200 bg-red-50 text-red-700'
                              : 'border-amber-200 bg-amber-50 text-amber-800'
                          }`}
                        >
                          {adj.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {canMutate && adj.status === 'Pending Approval' && (
                          <div className="inline-flex items-center gap-1.5">
                            {isSelf ? (
                              <span
                                title="Maker-checker policy blocks self-approval"
                                className="inline-flex items-center gap-1 border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800"
                              >
                                <ShieldAlert className="h-3 w-3" /> Awaiting 2nd Approver
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleDecision(adj, 'Approve')}
                                className="inline-flex items-center gap-1 bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                              >
                                <CheckCircle2 className="h-3 w-3" /> Approve
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDecision(adj, 'Reject')}
                              className="inline-flex items-center gap-1 border border-red-300 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-800"
                            >
                              <XCircle className="h-3 w-3" /> Reject
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
