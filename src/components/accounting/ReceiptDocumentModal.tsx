import React, { useState } from 'react';
import { CheckCircle2, Copy, Lock, Mail, Printer, RotateCcw, Share2, X } from 'lucide-react';
import { SchoolCrest } from '../SchoolCrest';
import { useAuth } from '../../context/AuthContext';
import { useSchoolData } from '../../context/SchoolDataContext';
import { canRoleMutateAccounting, formatINR } from '../../services/accountingEngine';
import { buildWhatsAppUrl } from '../../services/repository';
import type { FeeReceipt, FinancialAdjustmentType } from '../../types/school';

export const ReceiptDocumentModal: React.FC<{
  receipt: FeeReceipt;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}> = ({ receipt, onClose, onNotify }) => {
  const { user } = useAuth();
  const { data, createFinancialAdjustment } = useSchoolData();
  const [adjMode, setAdjMode] = useState(false);
  const [adjType, setAdjType] = useState<FinancialAdjustmentType>('Reversal');
  const [adjAmount, setAdjAmount] = useState<number>(receipt.total_paid);
  const [adjReason, setAdjReason] = useState('');
  const [submittingAdj, setSubmittingAdj] = useState(false);
  const [copied, setCopied] = useState(false);

  const student = data.students.find((s) => s.id === receipt.student_id);
  const studentClass = data.classes.find((c) => c.id === student?.class_id);
  const studentSection = data.sections.find((s) => s.id === student?.section_id);
  const session = data.academicSessions.find((s) => s.id === receipt.academic_session_id);
  const parentLink = data.studentParents.find((sp) => sp.student_id === student?.id);
  const parent = parentLink ? data.parents.find((p) => p.id === parentLink.parent_id) : undefined;

  const canMutate = user ? canRoleMutateAccounting(user.role) : false;

  // Prefer immutable payment-time snapshots over mutable live profile values
  const snapSchool = receipt.school_name_snapshot || data.settings.school_name;
  const snapStudentName = receipt.student_name_snapshot || student?.full_name || receipt.student_id;
  const snapAdmNo = receipt.admission_number_snapshot || student?.admission_number || '—';
  const snapClass = receipt.class_name_snapshot || studentClass?.name || '—';
  const snapSection = receipt.section_name_snapshot || studentSection?.name || '—';
  const snapSession = receipt.session_name_snapshot || session?.name || receipt.academic_session_id;
  const snapConfirmedBy = receipt.confirmed_by_name_snapshot || receipt.verified_by;
  const linkedAdjustments = data.financialAdjustments.filter(
    (a) =>
      a.original_receipt_id === receipt.id ||
      (receipt.linked_adjustment_ids || []).includes(a.id)
  );

  const shareSummaryText = [
    `${snapSchool} — Official Fee Receipt (Locked Snapshot)`,
    `Receipt No: ${receipt.receipt_number}`,
    `Transaction ID: ${receipt.payment_transaction_id || receipt.source_id}`,
    `Status: ${receipt.status}`,
    `Student: ${snapStudentName} (Adm: ${snapAdmNo})`,
    `Class at Payment: ${snapClass} – Section ${snapSection}`,
    `Session: ${snapSession}`,
    `Payment Date: ${receipt.payment_date}`,
    `Method & Ref: ${receipt.payment_method} (${receipt.transaction_ref || 'N/A'})`,
    `Amount Paid: ${formatINR(receipt.total_paid)}`,
    `Remaining Balance: ${formatINR(receipt.remaining_balance)}`,
    `Confirmed By: ${snapConfirmedBy}`,
  ].join('\n');

  const handleCopyShare = async () => {
    try {
      await navigator.clipboard.writeText(shareSummaryText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      onNotify?.('Receipt summary copied to clipboard.');
    } catch {
      onNotify?.('Copy unavailable in this browser context.');
    }
  };

  const handleRequestAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !adjReason.trim()) return;
    setSubmittingAdj(true);
    try {
      const adj = await createFinancialAdjustment({
        originalTransactionId: receipt.payment_transaction_id || null,
        originalReceiptId: receipt.id,
        studentId: receipt.student_id,
        academicSessionId: receipt.academic_session_id,
        adjustmentType: adjType,
        executionMode: adjType === 'Refund' ? 'Offline Payout' : 'Bookkeeping Adjustment',
        amount: Number(adjAmount),
        reason: adjReason.trim(),
        actorId: user.id || user.email,
        actorName: user.fullName,
        actorEmail: user.email,
        actorRole: user.role,
      });
      onNotify?.(
        `Linked ${adjType} request ${adj.adjustment_number} submitted for maker-checker approval. Original receipt remains permanently locked.`
      );
      setAdjMode(false);
      setAdjReason('');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Could not submit adjustment request.');
    } finally {
      setSubmittingAdj(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#091B33]/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={`Fee Receipt ${receipt.receipt_number}`}
    >
      <div className="bg-white w-full max-w-3xl border-2 border-[#0F294A] shadow-2xl overflow-hidden my-6">
        {/* Top Action Bar (hidden on print) */}
        <div className="px-6 py-3 bg-[#F7F6F1] border-b border-[#0F294A]/12 flex flex-wrap items-center justify-between gap-2 no-print">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#0F294A]">
            <Lock className="w-3.5 h-3.5 text-[#B68F43]" aria-hidden="true" />
            <span>Permanently Locked Receipt Snapshot · {receipt.status}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0F294A] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Print / PDF</span>
            </button>
            <button
              type="button"
              onClick={handleCopyShare}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#0F294A]/20 bg-white text-[#0F294A] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{copied ? 'Copied' : 'Copy Details'}</span>
            </button>
            <a
              href={buildWhatsAppUrl(
                data.settings.whatsapp_number || data.settings.phone,
                shareSummaryText
              )}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#0F294A]/20 bg-white text-[#0F294A] text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>WhatsApp</span>
            </a>
            <a
              href={`mailto:${encodeURIComponent(parent?.email || student?.email || '')}?subject=${encodeURIComponent(`Fee Receipt ${receipt.receipt_number} - ${snapSchool}`)}&body=${encodeURIComponent(shareSummaryText)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#0F294A]/20 bg-white text-[#0F294A] text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <Mail className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Email</span>
            </a>
            {canMutate && receipt.status !== 'Cancelled' && (
              <button
                type="button"
                onClick={() => setAdjMode((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#B68F43] bg-[#FDF9F0] text-[#0F294A] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Request Adjustment</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close receipt"
              className="p-1.5 text-[#525B66] hover:bg-[#0F294A]/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Receipt Body */}
        <div className="p-6 sm:p-8 space-y-6 text-xs">
          {/* School Header */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#0F294A] pb-5">
            <div className="flex items-center gap-4">
              {data.settings.logo_url ? (
                <img
                  src={data.settings.logo_url}
                  alt={snapSchool}
                  className="w-14 h-14 object-contain"
                />
              ) : (
                <SchoolCrest className="w-14 h-14 shrink-0" />
              )}
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-widest text-[#B68F43]">
                  Official Verified Fee Receipt
                </p>
                <h2 className="font-serif text-2xl font-semibold text-[#0F294A]">
                  {snapSchool}
                </h2>
                <p className="text-[#525B66]">
                  {data.settings.address_line}, {data.settings.city} – {data.settings.postal_code}
                </p>
                <p className="font-mono text-[11px] text-[#525B66]">
                  CBSE Aff. No. {data.settings.affiliation_number} · DOE ID{' '}
                  {data.settings.doe_school_id} · Tel: {data.settings.phone}
                </p>
              </div>
            </div>

            <div className="text-left sm:text-right space-y-1">
              <p className="text-[11px] uppercase tracking-wider text-[#525B66]">Receipt Number</p>
              <p className="font-mono text-base font-bold text-[#0F294A]">
                {receipt.receipt_number}
              </p>
              <p className="font-mono text-[11px] text-[#525B66]">
                TXN ID: {receipt.payment_transaction_id || receipt.source_id}
              </p>
              <p className="font-mono text-[#525B66]">Date: {receipt.payment_date}</p>
              <p className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {receipt.status} · Immutable
              </p>
            </div>
          </div>

          {linkedAdjustments.length > 0 && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 text-amber-900 space-y-1">
              <p className="font-semibold">Linked Reversal / Refund / Adjustment References</p>
              {linkedAdjustments.map((a) => (
                <p key={a.id} className="font-mono text-[11px]">
                  {a.adjustment_number} · {a.adjustment_type} · {formatINR(a.amount)} · {a.status} ({a.reason})
                </p>
              ))}
            </div>
          )}

          {/* Student & Parent Snapshot Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#F7F6F1] p-4 border border-[#0F294A]/10">
            <div className="space-y-1.5">
              <p className="text-[11px] uppercase tracking-wider text-[#B68F43] font-semibold">
                Student Snapshot at Payment Time
              </p>
              <p className="text-sm font-semibold text-[#0F294A]">{snapStudentName}</p>
              <p className="text-[#525B66]">
                Admission No:{' '}
                <span className="font-mono font-semibold text-[#0F294A]">{snapAdmNo}</span>
              </p>
              <p className="text-[#525B66]">
                Class &amp; Section:{' '}
                <strong className="text-[#0F294A]">
                  {snapClass} – {snapSection}
                </strong>
              </p>
              <p className="text-[#525B66]">
                Academic Session:{' '}
                <span className="font-mono font-semibold text-[#0F294A]">{snapSession}</span>
              </p>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] uppercase tracking-wider text-[#B68F43] font-semibold">
                Payment Reference &amp; Category
              </p>
              <p className="text-sm font-semibold text-[#0F294A]">
                {receipt.fee_category_snapshot || 'School Fees'}
              </p>
              <p className="text-[#525B66]">
                Installment: <strong className="text-[#0F294A]">{receipt.installment_snapshot || snapSession}</strong>
              </p>
              <p className="text-[#525B66]">
                Payment Mode: <strong className="text-[#0F294A]">{receipt.payment_method}</strong>{' '}
                ({receipt.payment_source})
              </p>
              <p className="text-[#525B66]">
                Ref / UTR No.:{' '}
                <span className="font-mono font-semibold text-[#0F294A]">
                  {receipt.transaction_ref || '—'}
                </span>
              </p>
            </div>
          </div>

          {/* Fee Component Breakdown */}
          <div className="border border-[#0F294A]/15 overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#0F294A] text-white">
                  <th className="py-2.5 px-4 font-semibold">#</th>
                  <th className="py-2.5 px-4 font-semibold">Fee Component</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Amount Paid</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#0F294A]/10">
                {receipt.component_breakdown.length === 0 ? (
                  <tr>
                    <td className="py-3 px-4 font-mono">1</td>
                    <td className="py-3 px-4">{receipt.fee_category_snapshot || 'General Fee Ledger Payment'}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatINR(receipt.total_paid)}
                    </td>
                  </tr>
                ) : (
                  receipt.component_breakdown.map((item, idx) => (
                    <tr key={`${item.assignment_id}-${idx}`}>
                      <td className="py-2.5 px-4 font-mono text-[#525B66]">{idx + 1}</td>
                      <td className="py-2.5 px-4 font-medium text-[#0F294A]">
                        {item.component_name}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#0F294A]">
                        {formatINR(item.allocated_amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Balance Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-[#F7F6F1] p-4 border border-[#0F294A]/12">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-[#525B66]">Previous Balance</p>
              <p className="font-mono tabular-nums text-base font-semibold text-[#0F294A]">
                {formatINR(receipt.previous_balance)}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-[#525B66]">Total Amount Paid</p>
              <p className="font-mono tabular-nums text-lg font-bold text-emerald-700">
                {formatINR(receipt.total_paid)}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-[#525B66]">Remaining Balance</p>
              <p className="font-mono tabular-nums text-base font-semibold text-[#0F294A]">
                {formatINR(receipt.remaining_balance)}
              </p>
            </div>
          </div>

          {/* Signatory Footer */}
          <div className="pt-4 border-t border-[#0F294A]/15 flex flex-wrap items-end justify-between gap-4 text-[11px] text-[#525B66]">
            <div>
              <p>
                Confirmed By: <strong className="text-[#0F294A]">{snapConfirmedBy}</strong>
                {receipt.confirmed_by_role_snapshot ? ` (${receipt.confirmed_by_role_snapshot})` : ''}
              </p>
              <p className="font-mono">
                Locked Timestamp: {new Date(receipt.confirmed_at_snapshot || receipt.created_at).toLocaleString('en-IN')}
              </p>
            </div>
            <p className="italic">
              Immutable verified receipt snapshot · Original record cannot be altered or deleted.
            </p>
          </div>

          {/* Linked Reversal / Refund Adjustment Request Form */}
          {adjMode && canMutate && (
            <form
              onSubmit={handleRequestAdjustment}
              className="p-4 bg-[#FDF9F0] border border-[#D4AD60] space-y-3 no-print"
            >
              <p className="font-semibold text-[#0F294A]">
                Request Linked Reversal / Refund (Maker-Checker Approval Required)
              </p>
              <p className="text-stone-700">
                This receipt is permanently locked and cannot be cancelled directly. Submitting creates a separate linked adjustment request that requires approval by a second authorized staff member.
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <select
                  value={adjType}
                  onChange={(e) => setAdjType(e.target.value as FinancialAdjustmentType)}
                  className="border border-stone-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="Reversal">Reversal</option>
                  <option value="Refund">Refund</option>
                  <option value="Correction">Correction</option>
                </select>
                <input
                  type="number"
                  required
                  min={1}
                  max={receipt.total_paid}
                  step="0.01"
                  value={adjAmount}
                  onChange={(e) => setAdjAmount(Number(e.target.value))}
                  className="border border-stone-300 bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
              <input
                type="text"
                required
                minLength={5}
                placeholder="Enter mandatory audit reason (min 5 characters) *"
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                className="w-full px-3 py-2 border border-stone-300 bg-white text-xs"
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={submittingAdj}
                  className="px-4 py-2 bg-[#0F294A] text-white font-semibold cursor-pointer"
                >
                  {submittingAdj ? 'Submitting...' : 'Submit Linked Adjustment'}
                </button>
                <button
                  type="button"
                  onClick={() => setAdjMode(false)}
                  className="px-4 py-2 border border-stone-300 bg-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

