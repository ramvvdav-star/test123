import React, { useMemo, useState } from 'react';
import { Banknote, CheckCircle2, FileText, Lock, ShieldAlert, XCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSchoolData } from '../../context/SchoolDataContext';
import { formatINR, getAssignmentRemaining } from '../../services/accountingEngine';
import { IMMUTABLE_PAYMENT_WARNING } from '../../services/immutableLedgerEngine';
import { StudentProfileLink } from '../erp/ProfileLink';
import type { FeeReceipt, OfflinePayment } from '../../types/school';

export const OfflinePaymentsTab: React.FC<{
  selectedSessionId: string;
  canMutate: boolean;
  onViewReceipt: (receipt: FeeReceipt) => void;
  notify: (msg: string) => void;
}> = ({ selectedSessionId, canMutate, onViewReceipt, notify }) => {
  const { user } = useAuth();
  const { data, recordOfflinePayment, updateChequeStatus } = useSchoolData();

  const effectiveSessionId =
    selectedSessionId === 'all'
      ? data.academicSessions.find((s) => s.is_current)?.id || data.academicSessions[0]?.id || 'sess-2026-27'
      : selectedSessionId;

  const [form, setForm] = useState({
    student_id: data.students[0]?.id || 'stu-1',
    payment_method: 'Cash' as OfflinePayment['payment_method'],
    method_label: 'Cash at School Counter',
    amount: 1000,
    payment_date: new Date().toISOString().slice(0, 10),
    reference_number: '',
    cheque_number: '',
    bank_name: '',
    cheque_status: 'Pending Clearance' as OfflinePayment['cheque_status'],
    fee_category_label: data.feeCategories[0]?.name || 'Tuition Fee',
    installment_label: 'December 2026',
    supporting_doc_name: '',
    notes: '',
  });
  const [reviewOpen, setReviewOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const studentUnpaidAssignments = useMemo(
    () =>
      data.studentFeeAssignments.filter(
        (a) =>
          a.student_id === form.student_id &&
          a.academic_session_id === effectiveSessionId &&
          getAssignmentRemaining(a) > 0
      ),
    [data.studentFeeAssignments, form.student_id, effectiveSessionId]
  );

  const studentOutstanding = studentUnpaidAssignments.reduce(
    (s, a) => s + getAssignmentRemaining(a),
    0
  );

  const selectedStudent = data.students.find((s) => s.id === form.student_id);
  const isPendingCheque =
    form.payment_method === 'Cheque' && form.cheque_status === 'Pending Clearance';

  const handleOpenReview = (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !canMutate) return;
    if (!(Number(form.amount) > 0)) {
      notify('Payment amount must be greater than ₹0.');
      return;
    }
    setReviewOpen(true);
  };

  const handleConfirmOffline = async () => {
    if (!user || !canMutate) return;
    setSubmitting(true);
    try {
      const res = await recordOfflinePayment({
        studentId: form.student_id,
        academicSessionId: effectiveSessionId,
        paymentMethod: form.payment_method,
        methodLabel: form.method_label,
        amount: Number(form.amount),
        paymentDate: form.payment_date,
        referenceNumber: form.reference_number,
        chequeNumber: form.cheque_number,
        bankName: form.bank_name,
        chequeStatus: form.payment_method === 'Cheque' ? form.cheque_status : 'N/A',
        feeCategoryLabel: form.fee_category_label,
        installmentLabel: form.installment_label,
        supportingDocName: form.supporting_doc_name,
        notes: form.notes,
        recordedBy: user.fullName,
        recordedByRole: user.role,
        actorEmail: user.email,
        actorId: user.id || user.email,
      });

      setReviewOpen(false);
      setForm({
        ...form,
        reference_number: '',
        cheque_number: '',
        bank_name: '',
        supporting_doc_name: '',
        notes: '',
      });
      if (res.receipt) {
        notify(`Payment confirmed & permanently locked. Receipt ${res.receipt.receipt_number} generated.`);
        onViewReceipt(res.receipt);
      } else {
        notify('Cheque recorded as Pending Clearance. Receipt & ledger credit held until cleared.');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not record offline payment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Record Offline Payment Form */}
      {canMutate && (
        <form
          onSubmit={handleOpenReview}
          className="bg-white border border-[#0F294A]/12 p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-serif text-lg font-semibold text-[#0F294A] flex items-center gap-2">
                <Banknote className="w-5 h-5 text-[#B68F43]" aria-hidden="true" />
                <span>Record Offline Fee Payment</span>
              </h3>
              <p className="text-[#525B66]">
                Every confirmed payment is permanently locked after the final review screen. Pending-clearance cheques hold ledger credit until cleared.
              </p>
            </div>
            <div className="text-right">
              <span className="text-[#525B66]">Selected Student Outstanding:</span>
              <p className="font-mono tabular-nums text-base font-bold text-[#0F294A]">
                {formatINR(studentOutstanding)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block font-semibold text-[#525B66] mb-1">Student *</label>
              <select
                value={form.student_id}
                onChange={(e) => setForm({ ...form, student_id: e.target.value })}
                className="w-full px-3 py-2 border border-[#0F294A]/20 bg-white"
              >
                {data.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} ({s.admission_number})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#525B66] mb-1">Payment Method *</label>
              <select
                value={form.payment_method}
                onChange={(e) => {
                  const method = e.target.value as OfflinePayment['payment_method'];
                  setForm({
                    ...form,
                    payment_method: method,
                    method_label:
                      method === 'Cash'
                        ? 'Cash at School Counter'
                        : method === 'UPI'
                        ? 'UPI Verified at Desk'
                        : method === 'Cheque'
                        ? 'Bank Cheque'
                        : method === 'Bank Transfer'
                        ? 'Bank Transfer (NEFT / IMPS / RTGS)'
                        : 'Other (DD / Card)',
                  });
                }}
                className="w-full px-3 py-2 border border-[#0F294A]/20 bg-white"
              >
                <option value="Cash">Cash</option>
                <option value="Cheque">Cheque</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="UPI">UPI at Accounts Desk</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#525B66] mb-1">Amount (₹) *</label>
              <input
                type="number"
                min={1}
                step="0.01"
                required
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-[#0F294A]/20 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#525B66] mb-1">Payment Date *</label>
              <input
                type="date"
                required
                value={form.payment_date}
                onChange={(e) => setForm({ ...form, payment_date: e.target.value })}
                className="w-full px-3 py-2 border border-[#0F294A]/20 font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <select
              value={form.fee_category_label}
              onChange={(e) => setForm({ ...form, fee_category_label: e.target.value })}
              className="px-3 py-2 border border-[#0F294A]/20 bg-white"
            >
              {data.feeCategories.map((c) => (
                <option key={c.id} value={c.name}>{c.name}</option>
              ))}
              <option value="Composite School Fees">Composite School Fees</option>
            </select>
            <input
              type="text"
              placeholder="Installment / Term *"
              required
              value={form.installment_label}
              onChange={(e) => setForm({ ...form, installment_label: e.target.value })}
              className="px-3 py-2 border border-[#0F294A]/20"
            />
            <input
              type="text"
              placeholder={
                form.payment_method === 'UPI' || form.payment_method === 'Bank Transfer'
                  ? 'UTR / Bank Reference No. *'
                  : 'Receipt / Slip / Reference No.'
              }
              required={form.payment_method === 'UPI' || form.payment_method === 'Bank Transfer'}
              value={form.reference_number}
              onChange={(e) => setForm({ ...form, reference_number: e.target.value })}
              className="px-3 py-2 border border-[#0F294A]/20 font-mono"
            />
            <input
              type="text"
              placeholder="Supporting Doc Name / Ref (optional)"
              value={form.supporting_doc_name}
              onChange={(e) => setForm({ ...form, supporting_doc_name: e.target.value })}
              className="px-3 py-2 border border-[#0F294A]/20"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {form.payment_method === 'Cheque' ? (
              <>
                <input
                  type="text"
                  required
                  placeholder="Cheque Number *"
                  value={form.cheque_number}
                  onChange={(e) => setForm({ ...form, cheque_number: e.target.value })}
                  className="px-3 py-2 border border-[#0F294A]/20 font-mono"
                />
                <input
                  type="text"
                  required
                  placeholder="Issuing Bank Name *"
                  value={form.bank_name}
                  onChange={(e) => setForm({ ...form, bank_name: e.target.value })}
                  className="px-3 py-2 border border-[#0F294A]/20"
                />
                <select
                  value={form.cheque_status}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      cheque_status: e.target.value as OfflinePayment['cheque_status'],
                    })
                  }
                  className="px-3 py-2 border border-[#0F294A]/20 bg-white"
                >
                  <option value="Pending Clearance">Pending Clearance (Hold Balance)</option>
                  <option value="Cleared">Cleared Immediately</option>
                </select>
                <input
                  type="text"
                  placeholder="Remarks"
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="px-3 py-2 border border-[#0F294A]/20"
                />
              </>
            ) : (
              <input
                type="text"
                placeholder="Desk Remarks / Payer Details *"
                required
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="px-3 py-2 border border-[#0F294A]/20 sm:col-span-4"
              />
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2.5 bg-[#0F294A] text-white font-semibold cursor-pointer hover:bg-[#091B33]"
          >
            {isPendingCheque
              ? 'Review & Record Cheque (Pending Clearance)'
              : 'Review Payment Before Confirming'}
          </button>
        </form>
      )}

      {/* Mandatory Final Review & Immutability Confirmation Screen */}
      {reviewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg border-2 border-[#0F294A] bg-white p-6 space-y-4">
            <div className="flex items-start gap-3 border-b border-stone-200 pb-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div>
                <h3 className="font-serif text-lg font-semibold text-[#0F294A]">
                  Final Payment Review
                </h3>
                <p className="text-xs text-stone-600">
                  Verify every field carefully before confirming.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 border border-stone-200 bg-[#F7F6F1] p-4 text-xs">
              <span className="text-stone-500">Student</span>
              <span className="font-semibold text-[#0F294A]">{selectedStudent?.full_name} ({selectedStudent?.admission_number})</span>
              <span className="text-stone-500">Payment Method</span>
              <span className="font-semibold text-[#0F294A]">{form.method_label}</span>
              <span className="text-stone-500">Fee Category / Term</span>
              <span className="font-semibold text-[#0F294A]">{form.fee_category_label} · {form.installment_label}</span>
              <span className="text-stone-500">Amount</span>
              <span className="font-mono text-sm font-bold text-emerald-700">{formatINR(Number(form.amount))}</span>
              <span className="text-stone-500">Payment Date</span>
              <span className="font-mono text-[#0F294A]">{form.payment_date}</span>
              <span className="text-stone-500">Reference / Cheque</span>
              <span className="font-mono text-[#0F294A]">{form.cheque_number || form.reference_number || 'Counter Entry'}</span>
              <span className="text-stone-500">Status on Save</span>
              <span className="font-semibold text-[#0F294A]">{isPendingCheque ? 'Pending Clearance' : 'Confirmed & Permanently Locked'}</span>
            </div>

            <div className="border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-900">
              {IMMUTABLE_PAYMENT_WARNING}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReviewOpen(false)}
                className="border border-stone-300 px-4 py-2 text-xs font-semibold text-stone-700"
              >
                Go Back &amp; Edit
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmOffline}
                className="inline-flex items-center gap-1.5 bg-[#0F294A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#091B33] disabled:opacity-50"
              >
                <Lock className="h-3.5 w-3.5" />
                {submitting
                  ? 'Confirming...'
                  : isPendingCheque
                  ? 'Confirm Pending Cheque'
                  : 'Confirm & Lock Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Offline Payments & Cheque Clearance Register */}
      <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-4">
        <h3 className="font-serif text-lg font-semibold text-[#0F294A]">
          Offline Payments &amp; Cheque Clearance Register
        </h3>
        {data.offlinePayments.length === 0 ? (
          <p className="p-6 text-center rounded-xl bg-[#F7F6F1] text-[#525B66]">
            No offline payments recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F7F6F1] border-b border-[#0F294A]/12 text-[#525B66]">
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Student</th>
                  <th className="py-2.5 px-3">Method &amp; Ref</th>
                  <th className="py-2.5 px-3">Amount</th>
                  <th className="py-2.5 px-3">Cheque / Settlement Status</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#0F294A]/10">
                {data.offlinePayments.map((op) => {
                  const stu = data.students.find((s) => s.id === op.student_id);
                  const linkedReceipt = data.feeReceipts.find(
                    (r) => r.payment_source === 'Offline Payment' && r.source_id === op.id
                  );
                  return (
                    <tr key={op.id}>
                      <td className="py-2.5 px-3 font-mono">{op.payment_date}</td>
                      <td className="py-2.5 px-3 font-semibold text-[#0F294A]">
                        <StudentProfileLink studentId={op.student_id} label={stu?.full_name || op.student_id} />
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="font-semibold text-[#0F294A]">{op.method_label}</p>
                        <p className="font-mono text-[#525B66]">
                          {op.payment_method === 'Cheque'
                            ? `Cheque #${op.cheque_number} · ${op.bank_name}`
                            : op.reference_number || 'Counter Entry'}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums font-bold text-[#0F294A]">
                        {formatINR(op.amount)}
                      </td>
                      <td className="py-2.5 px-3">
                        {op.payment_method === 'Cheque' ? (
                          <span
                            className={`font-semibold ${
                              op.cheque_status === 'Cleared'
                                ? 'text-emerald-700'
                                : op.cheque_status === 'Bounced'
                                ? 'text-red-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {op.cheque_status}
                          </span>
                        ) : (
                          <span className="text-emerald-700 font-semibold">Settled</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right space-x-2 whitespace-nowrap">
                        {canMutate &&
                          op.payment_method === 'Cheque' &&
                          op.cheque_status === 'Pending Clearance' && (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  if (!user) return;
                                  const rcp = await updateChequeStatus(
                                    op.id,
                                    'Cleared',
                                    'Cleared in bank',
                                    user.fullName,
                                    user.email,
                                    user.role
                                  );
                                  notify('Cheque marked Cleared and official receipt issued.');
                                  if (rcp) onViewReceipt(rcp);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold cursor-pointer"
                              >
                                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                <span>Mark Cleared</span>
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  if (!user) return;
                                  await updateChequeStatus(
                                    op.id,
                                    'Bounced',
                                    'Cheque returned unpaid by bank',
                                    user.fullName,
                                    user.email,
                                    user.role
                                  );
                                  notify('Cheque marked Bounced. Parent notified.');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-red-50 border border-red-300 text-red-800 font-semibold cursor-pointer"
                              >
                                <XCircle className="w-3 h-3" aria-hidden="true" />
                                <span>Mark Bounced</span>
                              </button>
                            </>
                          )}
                        {linkedReceipt && (
                          <button
                            type="button"
                            onClick={() => onViewReceipt(linkedReceipt)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0F294A] text-white font-semibold cursor-pointer"
                          >
                            <FileText className="w-3 h-3" aria-hidden="true" />
                            <span>Receipt</span>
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
      </div>
    </div>
  );
};
