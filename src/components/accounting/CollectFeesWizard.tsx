import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Printer,
  Search,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSchoolData } from '../../context/SchoolDataContext';
import { formatINR, getAssignmentRemaining, roundCurrency } from '../../services/accountingEngine';
import { computeCollectFeesAllocation } from '../../services/erpWorkflowsEngine';
import type { FeeReceipt, OfflinePayment } from '../../types/school';

export const CollectFeesWizard: React.FC<{
  selectedSessionId: string;
  canMutate: boolean;
  onViewReceipt: (receipt: FeeReceipt) => void;
  notify: (msg: string) => void;
}> = ({ selectedSessionId, canMutate, onViewReceipt, notify }) => {
  const { user } = useAuth();
  const { data, recordOfflinePayment } = useSchoolData();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [searchQuery, setSearchQuery] = useState('');
  // Explicitly starts unselected — never prefills a random/default student
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [selectedAssignmentIds, setSelectedAssignmentIds] = useState<string[]>([]);
  // Explicitly starts empty — never prefills arbitrary payment amounts
  const [amountInput, setAmountInput] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<OfflinePayment['payment_method']>('Cash');
  const [paymentDate, setPaymentDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [referenceNumber, setReferenceNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [chequeNumber, setChequeNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [issuedReceipt, setIssuedReceipt] = useState<FeeReceipt | null>(null);

  const currentSessionId =
    selectedSessionId === 'all'
      ? data.academicSessions.find((s) => s.is_current)?.id || data.academicSessions[0]?.id || ''
      : selectedSessionId;

  const matchedStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return data.students.filter((s) => s.is_active).slice(0, 12);
    return data.students
      .filter((s) => {
        if (!s.is_active) return false;
        const rfid = data.rfidCards.find((c) => c.student_id === s.id && c.status === 'Active');
        return (
          s.full_name.toLowerCase().includes(q) ||
          s.admission_number.toLowerCase().includes(q) ||
          (s.phone || '').toLowerCase().includes(q) ||
          (s.guardian_name || '').toLowerCase().includes(q) ||
          (rfid?.card_uid || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 20);
  }, [searchQuery, data.students, data.rfidCards]);

  const student = data.students.find((s) => s.id === selectedStudentId);
  const studentClass = data.classes.find((c) => c.id === student?.class_id);
  const studentSection = data.sections.find((s) => s.id === student?.section_id);

  const unpaidAssignments = useMemo(() => {
    if (!student) return [];
    return data.studentFeeAssignments
      .filter(
        (a) =>
          a.student_id === student.id &&
          (selectedSessionId === 'all' || a.academic_session_id === selectedSessionId) &&
          getAssignmentRemaining(a) > 0
      )
      .sort((a, b) => a.due_date.localeCompare(b.due_date));
  }, [student, data.studentFeeAssignments, selectedSessionId]);

  const totalOutstanding = roundCurrency(
    unpaidAssignments.reduce((sum, a) => sum + getAssignmentRemaining(a), 0)
  );

  const preview = useMemo(
    () =>
      computeCollectFeesAllocation({
        assignments: unpaidAssignments,
        selectedAssignmentIds,
        enteredAmount: Number(amountInput),
      }),
    [unpaidAssignments, selectedAssignmentIds, amountInput]
  );

  const handleSelectStudent = (id: string) => {
    setSelectedStudentId(id);
    setSelectedAssignmentIds([]);
    setAmountInput('');
    setReferenceNumber('');
    setChequeNumber('');
    setBankName('');
    setNotes('');
    setErrorMsg(null);
    setIssuedReceipt(null);
    setStep(2);
  };

  const toggleAssignment = (assignmentId: string) => {
    setSelectedAssignmentIds((prev) =>
      prev.includes(assignmentId) ? prev.filter((id) => id !== assignmentId) : [...prev, assignmentId]
    );
    setErrorMsg(null);
  };

  const fillExactSelectedTotal = () => {
    const sum = roundCurrency(
      unpaidAssignments
        .filter((a) => selectedAssignmentIds.includes(a.id))
        .reduce((acc, a) => acc + getAssignmentRemaining(a), 0)
    );
    setAmountInput(sum > 0 ? String(sum) : '');
  };

  const handleConfirmCollection = async () => {
    if (!canMutate) {
      setErrorMsg('Your current role has read-only accounting access.');
      return;
    }
    if (!student) {
      setErrorMsg('Search and select a student first.');
      return;
    }
    if (!preview.valid) {
      setErrorMsg(preview.error);
      return;
    }
    if (paymentMethod === 'Cheque' && !chequeNumber.trim()) {
      setErrorMsg('Cheque number is required for cheque payments.');
      return;
    }
    if (
      (paymentMethod === 'UPI' || paymentMethod === 'Bank Transfer' || paymentMethod === 'Other') &&
      !referenceNumber.trim()
    ) {
      setErrorMsg(`Transaction / UTR reference number is required for ${paymentMethod}.`);
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);
    try {
      const targetSessionId =
        unpaidAssignments.find((a) => selectedAssignmentIds.includes(a.id))?.academic_session_id ||
        currentSessionId;
      const result = await recordOfflinePayment({
        studentId: student.id,
        academicSessionId: targetSessionId,
        paymentMethod,
        amount: preview.amountEntered,
        paymentDate,
        referenceNumber: referenceNumber.trim(),
        chequeNumber: chequeNumber.trim(),
        bankName: bankName.trim(),
        chequeStatus: paymentMethod === 'Cheque' ? 'Pending Clearance' : 'N/A',
        explicitAllocations: preview.allocations.map((row) => ({
          assignment_id: row.assignment_id,
          component_name: row.component_name,
          allocated_amount: row.allocated_amount,
        })),
        notes: notes.trim() || `Counter collection (${paymentMethod})`,
        recordedBy: user?.fullName || 'Accounts Officer',
        recordedByRole: user?.role || 'accountant',
        actorEmail: user?.email || 'accounts@royalinternationalschooldelhi.in',
        actorId: user?.id,
      });
      setIssuedReceipt(result.receipt);
      setStep(4);
      notify(
        result.receipt
          ? `Payment collected · Official Receipt ${result.receipt.receipt_number} issued.`
          : 'Cheque logged as Pending Clearance (no ledger credit until cleared).'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to record payment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 text-xs">
      <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-[#B68F43]">
              Unified Fee Counter
            </p>
            <h2 className="font-serif text-2xl font-semibold text-[#0F294A]">
              Collect Fees (Explicit Component Selection)
            </h2>
          </div>
          <div className="flex items-center gap-1.5 font-mono text-[11px]">
            {[1, 2, 3, 4].map((num) => (
              <span
                key={num}
                className={`px-2.5 py-1 rounded-lg font-semibold ${
                  step === num
                    ? 'bg-[#0F294A] text-white'
                    : step > num
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-[#F7F6F1] text-[#525B66]'
                }`}
              >
                {num === 1
                  ? '1. Student'
                  : num === 2
                  ? '2. Components'
                  : num === 3
                  ? '3. Payment'
                  : '4. Receipt'}
              </span>
            ))}
          </div>
        </div>

        {!canMutate && (
          <p className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
            Read-only mode: only Accountant, Admin, or Super Admin can record counter collections.
          </p>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 inline-flex items-center gap-2 w-full">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* Step 1: Search & Select Student (No default student pre-selected) */}
      {step === 1 && (
        <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-[#525B66] absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search student by Admission No., Name, Phone, Guardian, or RFID Card UID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#0F294A]/20 bg-[#F7F6F1]"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {matchedStudents.map((stu) => {
              const cls = data.classes.find((c) => c.id === stu.class_id)?.name;
              const sec = data.sections.find((s) => s.id === stu.section_id)?.name;
              const due = roundCurrency(
                data.studentFeeAssignments
                  .filter(
                    (a) =>
                      a.student_id === stu.id &&
                      (selectedSessionId === 'all' || a.academic_session_id === selectedSessionId)
                  )
                  .reduce((sum, a) => sum + getAssignmentRemaining(a), 0)
              );
              return (
                <button
                  key={stu.id}
                  type="button"
                  onClick={() => handleSelectStudent(stu.id)}
                  className="text-left p-4 rounded-xl border border-[#0F294A]/12 bg-[#F7F6F1]/70 hover:border-[#D4AD60] hover:bg-white transition-colors cursor-pointer space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#0F294A]">{stu.full_name}</span>
                    <span
                      className={`font-mono font-bold ${
                        due > 0 ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {formatINR(due)}
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-[#525B66]">
                    {stu.admission_number} · {cls}-{sec}
                  </p>
                  <p className="text-[11px] text-[#525B66]">Guardian: {stu.guardian_name}</p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Step 2: Review Student & Explicitly Select Fee Components */}
      {step === 2 && student && (
        <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#0F294A]/10">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-[#0F294A] text-[#D4AD60] flex items-center justify-center font-serif text-lg font-bold">
                {student.full_name.slice(0, 1)}
              </div>
              <div>
                <h3 className="font-serif text-xl font-semibold text-[#0F294A]">
                  {student.full_name}
                </h3>
                <p className="font-mono text-[#525B66]">
                  {student.admission_number} · {studentClass?.name}–{studentSection?.name} · Roll #
                  {student.roll_number || '—'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <p className="text-[11px] uppercase tracking-wider text-[#525B66]">Total Due</p>
                <p className="font-mono text-xl font-bold text-rose-700">
                  {formatINR(totalOutstanding)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-3 py-1.5 rounded-lg border border-[#0F294A]/20 text-[#0F294A] font-semibold cursor-pointer"
              >
                Change Student
              </button>
            </div>
          </div>

          {unpaidAssignments.length === 0 ? (
            <div className="p-6 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900">
              <p className="font-semibold inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                No pending fee balances for the selected academic session.
              </p>
            </div>
          ) : (
            <>
              <p className="font-semibold text-[#0F294A]">
                Select the exact fee components to collect (no automatic selection applied):
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F7F6F1] border-b border-[#0F294A]/12 text-[#525B66]">
                      <th className="py-2.5 px-3 w-10">Pick</th>
                      <th className="py-2.5 px-3">Fee Head &amp; Installment</th>
                      <th className="py-2.5 px-3">Due Date</th>
                      <th className="py-2.5 px-3 text-right">Remaining Due</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#0F294A]/10">
                    {unpaidAssignments.map((fa) => {
                      const rem = getAssignmentRemaining(fa);
                      const checked = selectedAssignmentIds.includes(fa.id);
                      return (
                        <tr
                          key={fa.id}
                          onClick={() => toggleAssignment(fa.id)}
                          className={`cursor-pointer ${checked ? 'bg-[#0F294A]/5' : 'hover:bg-[#F7F6F1]/50'}`}
                        >
                          <td className="py-2.5 px-3">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {}}
                              aria-label={`Select ${fa.component_name}`}
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <p className="font-semibold text-[#0F294A]">{fa.component_name}</p>
                            <p className="text-[11px] text-[#525B66]">{fa.installment_label}</p>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[#525B66]">{fa.due_date}</td>
                          <td className="py-2.5 px-3 font-mono text-right font-semibold text-rose-700">
                            {formatINR(rem)}
                          </td>
                          <td className="py-2.5 px-3">{fa.status}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <p className="font-mono text-[#0F294A] font-semibold">
                  Selected: {selectedAssignmentIds.length} component(s) · Due:{' '}
                  {formatINR(
                    unpaidAssignments
                      .filter((a) => selectedAssignmentIds.includes(a.id))
                      .reduce((s, a) => s + getAssignmentRemaining(a), 0)
                  )}
                </p>
                <button
                  type="button"
                  disabled={selectedAssignmentIds.length === 0}
                  onClick={() => {
                    fillExactSelectedTotal();
                    setStep(3);
                  }}
                  className="px-5 py-2 rounded-lg bg-[#0F294A] text-white font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Continue to Payment Details →
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Step 3: Payment Method, Amount & Allocation Preview */}
      {step === 3 && student && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-4">
            <h3 className="font-serif text-lg font-semibold text-[#0F294A] inline-flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[#B68F43]" />
              <span>Payment Instrument Details</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[#525B66] font-semibold mb-1">
                  Amount Received (INR) *
                </label>
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="Enter exact amount"
                  className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 font-mono"
                />
              </div>
              <div>
                <label className="block text-[#525B66] font-semibold mb-1">Payment Mode *</label>
                <select
                  value={paymentMethod}
                  onChange={(e) =>
                    setPaymentMethod(e.target.value as OfflinePayment['payment_method'])
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Cheque">Cheque (Pending Clearance)</option>
                  <option value="Other">Other (Card / DD)</option>
                </select>
              </div>
              <div>
                <label className="block text-[#525B66] font-semibold mb-1">Payment Date *</label>
                <input
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 font-mono"
                />
              </div>
              <div>
                <label className="block text-[#525B66] font-semibold mb-1">
                  {paymentMethod === 'Cash' ? 'Receipt Ref (Optional)' : 'Transaction / UTR Ref *'}
                </label>
                <input
                  type="text"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="UTR / Slip / POS Ref"
                  className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 font-mono"
                />
              </div>
              {paymentMethod === 'Cheque' && (
                <>
                  <div>
                    <label className="block text-[#525B66] font-semibold mb-1">
                      Cheque Number *
                    </label>
                    <input
                      type="text"
                      value={chequeNumber}
                      onChange={(e) => setChequeNumber(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[#525B66] font-semibold mb-1">Bank Name</label>
                    <input
                      type="text"
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20"
                    />
                  </div>
                </>
              )}
            </div>
            <div>
              <label className="block text-[#525B66] font-semibold mb-1">Remarks</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional counter note"
                className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20"
              />
            </div>
            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="px-4 py-2 rounded-lg border border-[#0F294A]/20 font-semibold cursor-pointer"
              >
                ← Back
              </button>
              <button
                type="button"
                disabled={submitting || !canMutate || !preview.valid}
                onClick={() => void handleConfirmCollection()}
                className="px-5 py-2 rounded-lg bg-[#0F294A] text-white font-semibold disabled:opacity-40 cursor-pointer"
              >
                {submitting
                  ? 'Posting Ledger...'
                  : paymentMethod === 'Cheque'
                  ? 'Log Pending Cheque'
                  : 'Post Payment & Issue Receipt'}
              </button>
            </div>
          </div>

          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3">
            <h3 className="font-serif text-lg font-semibold text-[#0F294A]">
              Allocation Preview (Immutable Once Posted)
            </h3>
            {!preview.valid ? (
              <p className="text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
                {preview.error}
              </p>
            ) : (
              <div className="space-y-2">
                {preview.allocations.map((row) => (
                  <div
                    key={row.assignment_id}
                    className="p-3 rounded-xl bg-[#F7F6F1] flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-semibold text-[#0F294A]">{row.component_name}</p>
                      <p className="text-[11px] text-[#525B66]">{row.installment_label}</p>
                    </div>
                    <div className="text-right font-mono">
                      <p className="font-bold text-emerald-700">
                        {formatINR(row.allocated_amount)}
                      </p>
                      <p className="text-[11px] text-[#525B66]">
                        Bal after: {formatINR(row.remaining_after)}
                      </p>
                    </div>
                  </div>
                ))}
                <div className="pt-2 border-t border-[#0F294A]/10 flex justify-between font-mono font-bold text-[#0F294A]">
                  <span>Total Allocation</span>
                  <span>{formatINR(preview.amountEntered)}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Step 4: Completed Receipt Confirmation */}
      {step === 4 && student && (
        <div className="bg-white border border-emerald-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-3 text-emerald-800">
            <UserCheck className="w-6 h-6" />
            <div>
              <h3 className="font-serif text-xl font-semibold">
                {issuedReceipt ? 'Fee Collection Confirmed & Receipt Issued' : 'Cheque Logged Pending Clearance'}
              </h3>
              <p className="text-[#525B66]">
                Student: <strong>{student.full_name}</strong> ({student.admission_number})
                {issuedReceipt ? ` · Receipt No. ${issuedReceipt.receipt_number}` : ''}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            {issuedReceipt && (
              <button
                type="button"
                onClick={() => onViewReceipt(issuedReceipt)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0F294A] text-white font-semibold cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                View &amp; Print Official Receipt
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSelectedStudentId('');
                setSelectedAssignmentIds([]);
                setAmountInput('');
                setIssuedReceipt(null);
                setStep(1);
              }}
              className="px-5 py-2.5 rounded-lg border border-[#0F294A]/20 text-[#0F294A] font-semibold cursor-pointer"
            >
              Collect Another Payment
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
