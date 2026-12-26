import React, { useState } from 'react';
import { Receipt } from 'lucide-react';
import type { FeeReceipt } from '../../shared/types';
import { apiRequest, type PortalBootstrapPayload } from '../../lib/api';
import { formatDate, formatINR } from '../../lib/format';
import { KpiStrip, ReceiptModal, SectionHeading, StatusText } from '../DataPrimitives';

interface Props {
  data: PortalBootstrapPayload;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function ParentPortalView({ data, onRefresh, onNotify }: Props) {
  const [selectedChildId, setSelectedChildId] = useState(data.students[0]?.id ?? '');
  const [utrRef, setUtrRef] = useState('');
  const [payAmount, setPayAmount] = useState('5000');
  const [complaintSubj, setComplaintSubj] = useState('');
  const [complaintBody, setComplaintBody] = useState('');
  const [receiptOpen, setReceiptOpen] = useState<FeeReceipt | null>(null);
  const [busy, setBusy] = useState(false);

  const child = data.students.find((s) => s.id === selectedChildId) ?? data.students[0];
  const balance = data.student_balances.find((b) => b.student_id === child?.id);
  const childAtt = data.attendance.filter((a) => a.student_id === child?.id);
  const childMarks = data.exam_marks.filter((m) => m.student_id === child?.id);
  const childReceipts = data.fee_receipts.filter((r) => r.student_id === child?.id);
  const childHw = data.homework.filter((h) => h.section_id === child?.section_id);
  const childPayments = data.payment_transactions.filter((p) => p.student_id === child?.id);

  async function handleSubmitUpi(e: React.FormEvent) {
    e.preventDefault();
    if (!child) return;
    setBusy(true);
    try {
      await apiRequest('/api/accounting/payments', {
        method: 'POST',
        body: JSON.stringify({
          student_id: child.id,
          amount: Number(payAmount),
          method: 'UPI',
          reference_number: utrRef,
          idempotency_key: `parent-upi-${utrRef.trim().toLowerCase()}`,
          screenshot_note: 'Parent uploaded UPI screenshot — pending accountant bank verification.',
        }),
      });
      onNotify(
        'info',
        'Payment submitted as Pending Verification. Uploaded screenshots never automatically mark fees as Paid.'
      );
      setUtrRef('');
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleComplaint(e: React.FormEvent) {
    e.preventDefault();
    if (!child) return;
    setBusy(true);
    try {
      await apiRequest('/api/complaints', {
        method: 'POST',
        body: JSON.stringify({
          student_id: child.id,
          subject: complaintSubj,
          details: complaintBody,
        }),
      });
      onNotify('success', 'Complaint logged for school leadership review.');
      setComplaintSubj('');
      setComplaintBody('');
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!child) {
    return (
      <p className="text-sm text-slate-500">
        No verified children linked to this parent account. Contact school administration.
      </p>
    );
  }

  const cls = data.classes.find((c) => c.id === child.class_id)?.name ?? '';
  const sec = data.sections.find((s) => s.id === child.section_id)?.name ?? '';

  return (
    <div className="space-y-6">
      <SectionHeading
        title="Parent Workspace"
        description="Strictly isolated to your server-verified children. Switch between linked wards below."
        action={
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg">
            {data.students.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedChildId(s.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  s.id === child.id
                    ? 'bg-white dark:bg-[#0D1E35] text-[#0B1F3A] dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {s.full_name}
              </button>
            ))}
          </div>
        }
      />

      <KpiStrip
        items={[
          { label: 'Class & Roll', value: `${cls}-${sec}`, meta: `Roll ${child.roll_number}` },
          { label: 'Attendance Logged', value: `${childAtt.filter((a) => a.status !== 'Absent').length}/${childAtt.length}`, meta: 'Recent entries' },
          { label: 'Confirmed Paid', value: formatINR(balance?.net_paid ?? 0), meta: `${childReceipts.length} receipts` },
          { label: 'Outstanding Dues', value: formatINR(balance?.outstanding ?? 0), meta: `${formatINR(balance?.total_pending_verification ?? 0)} pending check` },
        ]}
      />

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">
            Submit UPI Payment Reference ({data.school.upi_id})
          </h3>
          <form onSubmit={handleSubmitUpi} className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                type="number"
                required
                min={1}
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                placeholder="Amount (INR)"
                className="px-3 py-2 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
              />
              <input
                required
                value={utrRef}
                onChange={(e) => setUtrRef(e.target.value)}
                placeholder="12-digit UPI UTR Reference"
                className="px-3 py-2 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
              />
            </div>
            <p className="text-xs text-slate-500">
              All uploaded references enter <strong>Pending Verification</strong> until the Accountant confirms credit in the bank statement.
            </p>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-xs font-semibold rounded-md bg-[#0B1F3A] text-white dark:bg-[#B48A3E] dark:text-[#0B1F3A]"
            >
              Submit Payment Reference
            </button>
          </form>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
            <p className="font-semibold text-[#0B1F3A] dark:text-white">Payment & Receipt History</p>
            {childPayments.map((p) => {
              const rcp = childReceipts.find((r) => r.id === p.receipt_id);
              return (
                <div key={p.id} className="flex items-center justify-between py-1">
                  <span className="font-mono text-slate-600 dark:text-slate-300">
                    {p.reference_number} · {formatINR(p.amount)}
                  </span>
                  <div className="flex items-center gap-3">
                    <StatusText label={p.status} />
                    {rcp && (
                      <button
                        type="button"
                        onClick={() => setReceiptOpen(rcp)}
                        className="inline-flex items-center gap-1 text-[#0B1F3A] dark:text-[#E5C989] font-medium hover:underline"
                      >
                        <Receipt className="w-3 h-3" />
                        Receipt
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">
            Academics & Recent Homework
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {childMarks.map((m) => {
              const ex = data.exams.find((e) => e.id === m.exam_id);
              return (
                <div key={m.id} className="py-2 flex items-center justify-between">
                  <span className="text-slate-700 dark:text-slate-300">{ex?.name} · {ex?.subject}</span>
                  <span className="font-mono font-semibold tabular-nums">{m.marks_obtained}/{ex?.max_marks ?? 100}</span>
                </div>
              );
            })}
            {childHw.map((h) => (
              <div key={h.id} className="py-2 flex items-center justify-between">
                <span className="text-slate-700 dark:text-slate-300">{h.title}</span>
                <span className="text-slate-500">Due {formatDate(h.due_date)}</span>
              </div>
            ))}
          </div>

          <form onSubmit={handleComplaint} className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <p className="text-xs font-semibold text-[#0B1F3A] dark:text-white">Raise Complaint / Request PTM</p>
            <input required value={complaintSubj} onChange={(e) => setComplaintSubj(e.target.value)} placeholder="Subject" className="w-full px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]" />
            <input required value={complaintBody} onChange={(e) => setComplaintBody(e.target.value)} placeholder="Details" className="w-full px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]" />
            <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800">
              Submit to School
            </button>
          </form>
        </div>
      </div>

      <ReceiptModal
        receipt={receiptOpen}
        student={child}
        school={data.school}
        onClose={() => setReceiptOpen(null)}
      />
    </div>
  );
}

export function StudentPortalView({ data, onRefresh, onNotify }: Props) {
  const [subNote, setSubNote] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const student = data.students[0];
  if (!student) return <p className="text-sm text-slate-500">Student record not linked.</p>;

  const cls = data.classes.find((c) => c.id === student.class_id)?.name ?? '';
  const sec = data.sections.find((s) => s.id === student.section_id)?.name ?? '';
  const myAtt = data.attendance.filter((a) => a.student_id === student.id);
  const myLoans = data.library_loans.filter((l) => l.borrower_id === student.id);

  async function handleSubmitHomework(hwId: string) {
    setBusy(true);
    try {
      await apiRequest(`/api/homework/${hwId}/submit`, {
        method: 'POST',
        body: JSON.stringify({ note: subNote[hwId] || 'Completed and submitted via Student Portal.' }),
      });
      onNotify('success', 'Homework submission recorded.');
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <SectionHeading
        title={`Welcome, ${student.full_name}`}
        description={`${cls} — Section ${sec} · Admission ${student.admission_number} · Roll ${student.roll_number}`}
      />

      <KpiStrip
        items={[
          { label: 'Attendance Records', value: `${myAtt.filter((a) => a.status !== 'Absent').length}/${myAtt.length}`, meta: 'Present or Late' },
          { label: 'Pending Homework', value: data.homework.filter((h) => !h.submissions.some((s) => s.student_id === student.id)).length, meta: 'Upcoming deadlines' },
          { label: 'Published Results', value: data.exam_marks.length, meta: 'Current academic year' },
          { label: 'Library Books', value: myLoans.filter((l) => l.status !== 'Returned').length, meta: 'Active loans' },
        ]}
      />

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">Homework Deadlines</h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.homework.map((hw) => {
              const existing = hw.submissions.find((s) => s.student_id === student.id);
              return (
                <div key={hw.id} className="py-3 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-[#0B1F3A] dark:text-white">{hw.title}</p>
                      <p className="text-slate-500">{hw.subject} · Due {formatDate(hw.due_date)}</p>
                    </div>
                    <StatusText label={existing ? (existing.grade ? `Graded ${existing.grade}` : 'Submitted') : 'Pending'} />
                  </div>
                  {!existing && (
                    <div className="flex gap-2">
                      <input
                        value={subNote[hw.id] ?? ''}
                        onChange={(e) => setSubNote((prev) => ({ ...prev, [hw.id]: e.target.value }))}
                        placeholder="Add submission note..."
                        className="flex-1 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleSubmitHomework(hw.id)}
                        className="px-3 py-1.5 font-semibold rounded-md bg-[#0B1F3A] text-white dark:bg-[#B48A3E] dark:text-[#0B1F3A]"
                      >
                        Submit
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">Results & Library Account</h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {data.exam_marks.map((m) => {
              const ex = data.exams.find((e) => e.id === m.exam_id);
              return (
                <div key={m.id} className="py-2 flex items-center justify-between">
                  <span>{ex?.name} · {ex?.subject}</span>
                  <span className="font-mono font-semibold tabular-nums">{m.marks_obtained}/{ex?.max_marks ?? 100}</span>
                </div>
              );
            })}
            {myLoans.map((ln) => {
              const bk = data.library_books.find((b) => b.id === ln.book_id);
              return (
                <div key={ln.id} className="py-2 flex items-center justify-between">
                  <span>Book: {bk?.title ?? ln.book_id} (Due {formatDate(ln.due_date)})</span>
                  <StatusText label={ln.status} />
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
