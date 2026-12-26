import React, { useState } from 'react';
import {
  Award,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  Clock,
  CreditCard,
  FolderLock,
  LayoutDashboard,
  Library,
  Lock,
  Printer,
  Upload,
  User,
} from 'lucide-react';
import { ReceiptDocumentModal } from '../../components/accounting/ReceiptDocumentModal';
import { DocumentManagementModule } from '../../components/erp/DocumentManagementModule';
import { ExaminationManagementModule } from '../../components/erp/ExaminationManagementModule';
import { LibraryManagementModule } from '../../components/erp/LibraryManagementModule';
import { SchoolCalendarModule } from '../../components/erp/SchoolCalendarModule';
import { SeoHead } from '../../components/SeoHead';
import { useAuth } from '../../context/AuthContext';
import { useSchoolData } from '../../context/SchoolDataContext';
import { PortalLayout, type PortalNavItem } from '../../layouts/PortalLayout';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  formatINR,
  getAssignmentNetPayable,
  getAssignmentRemaining,
} from '../../services/accountingEngine';
import { sanitizeUrl, schoolRepository } from '../../services/repository';
import type { FeeReceipt } from '../../types/school';

type StudentTab =
  | 'overview'
  | 'academics'
  | 'exams'
  | 'attendance'
  | 'fees'
  | 'library'
  | 'documents'
  | 'calendar'
  | 'profile';

export const StudentPortalPage: React.FC = () => {
  const { user } = useAuth();
  const { data, submitHomework } = useSchoolData();
  const [activeTab, setActiveTab] = useState<StudentTab>('overview');
  const [toast, setToast] = useState<string | null>(null);
  const [submissionText, setSubmissionText] = useState<Record<string, string>>({});
  const [submissionFiles, setSubmissionFiles] = useState<Record<string, { name: string; url: string }>>({});
  const [timetableView, setTimetableView] = useState<'today' | 'week'>('today');
  const [selectedReceipt, setSelectedReceipt] = useState<FeeReceipt | null>(null);

  // Strictly scoped to this student's record only — zero cross-student fallback in Production Mode
  const student =
    data.students.find((s) => s.id === user?.linkedEntityId || s.user_id === user?.id) ||
    (isSupabaseConfigured ? undefined : data.students[0]);

  const myClass = data.classes.find((c) => c.id === student?.class_id);
  const mySection = data.sections.find((s) => s.id === student?.section_id);
  const myTimetable = student
    ? data.timetable.filter(
        (tt) => tt.class_id === student.class_id && tt.section_id === student.section_id
      )
    : [];
  const todayDayName = new Date().toLocaleDateString('en-US', { weekday: 'long' });
  const visibleTimetable =
    timetableView === 'today'
      ? myTimetable.filter((tt) => tt.day_of_week.toLowerCase() === todayDayName.toLowerCase())
      : myTimetable;
  const myHomework = student
    ? data.homework.filter(
        (hw) =>
          hw.class_id === student.class_id &&
          (!hw.section_id || hw.section_id === student.section_id)
      )
    : [];
  const myMaterials = student
    ? data.studyMaterials.filter(
        (m) =>
          m.class_id === student.class_id &&
          (!m.section_id || m.section_id === student.section_id)
      )
    : [];
  const myAttendance = data.attendance.filter((a) => a.student_id === student?.id);
  const myRfidEvents = data.rfidEvents.filter((e) => e.student_id === student?.id);
  const myTransport = data.studentTransport.find(
    (st) => st.student_id === student?.id && st.is_active
  );
  const myRoute = myTransport
    ? data.transportRoutes.find((r) => r.id === myTransport.route_id)
    : undefined;
  const myStop = myTransport
    ? data.transportStops.find((s) => s.id === myTransport.stop_id)
    : undefined;
  const myCertificates = data.issuedCertificates.filter(
    (c) => c.target_kind === 'student' && c.target_id === student?.id
  );

  const presentCount = myAttendance.filter((a) => a.status !== 'Absent').length;
  const attendancePct =
    myAttendance.length > 0 ? Math.round((presentCount / myAttendance.length) * 100) : 100;

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const myFeeAssignments = data.studentFeeAssignments.filter((fa) => fa.student_id === student?.id);
  const myReceipts = data.feeReceipts
    .filter((r) => r.student_id === student?.id)
    .sort((a, b) => b.payment_date.localeCompare(a.payment_date));
  const totalFeeApplicable = myFeeAssignments.reduce((sum, fa) => sum + getAssignmentNetPayable(fa), 0);
  const totalFeePaid = myFeeAssignments.reduce((sum, fa) => sum + fa.amount_paid, 0);
  const totalFeeRemaining = myFeeAssignments.reduce((sum, fa) => sum + getAssignmentRemaining(fa), 0);

  const navItems: PortalNavItem[] = [
    { id: 'overview', label: 'My Dashboard & Timetable', icon: LayoutDashboard },
    { id: 'academics', label: 'Homework & Study Notes', icon: BookOpen, badge: myHomework.length },
    { id: 'exams', label: 'Exams & Report Card', icon: Award },
    { id: 'attendance', label: 'My Attendance', icon: CalendarCheck },
    { id: 'fees', label: 'Fee Status & Receipts', icon: CreditCard },
    { id: 'library', label: 'Library Books', icon: Library },
    { id: 'documents', label: 'My Documents', icon: FolderLock },
    { id: 'calendar', label: 'School Calendar', icon: CalendarDays },
    { id: 'profile', label: 'My Profile & Notices', icon: User },
  ];

  return (
    <PortalLayout
      portalTitle="Student Portal"
      portalSubtitle={`${student?.full_name || 'Student'} · ${myClass?.name || ''} – Section ${
        mySection?.name || ''
      }`}
      navItems={navItems}
      activeTab={activeTab}
      onSelectTab={(id) => setActiveTab(id as StudentTab)}
    >
      <SeoHead
        title={`Student Portal | ${data.settings.school_name}`}
        description="Student timetable, homework submission, study materials, exam schedule, and published results."
      />

      {toast && (
        <div
          role="status"
          className="mb-5 px-4 py-3 rounded-xl bg-[#0F294A] text-white text-xs font-medium shadow-md no-print"
        >
          {toast}
        </div>
      )}

      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="bg-[#0F294A] text-white rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-widest text-[#D4AD60]">
                Welcome Back, Scholar
              </p>
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold mt-1">
                {student?.full_name}
              </h2>
              <p className="text-xs font-mono text-[#F7F6F1]/80 mt-1">
                {myClass?.name} – Section {mySection?.name} · Roll #{student?.roll_number} · Adm.{' '}
                {student?.admission_number}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-[#D4AD60]">Attendance</p>
              <p className="text-3xl font-mono font-semibold">{attendancePct}%</p>
            </div>
          </div>

          {!student && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-xs text-amber-900">
              <p className="font-semibold">Student Record Not Linked Yet</p>
              <p className="mt-1">
                Your login account is not yet linked to an enrolled student profile. Please contact
                the school administration office to complete onboarding.
              </p>
            </div>
          )}

          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#B68F43]" aria-hidden="true" />
                <h3 className="font-serif text-xl font-semibold text-[#0F294A]">
                  {timetableView === 'today'
                    ? `Today's Timetable (${todayDayName})`
                    : 'Weekly Class Timetable'}
                </h3>
              </div>
              <div className="inline-flex rounded-lg border border-[#0F294A]/15 overflow-hidden text-xs">
                <button
                  type="button"
                  onClick={() => setTimetableView('today')}
                  className={`px-3 py-1.5 font-semibold cursor-pointer ${
                    timetableView === 'today'
                      ? 'bg-[#0F294A] text-white'
                      : 'bg-white text-[#525B66]'
                  }`}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setTimetableView('week')}
                  className={`px-3 py-1.5 font-semibold cursor-pointer ${
                    timetableView === 'week'
                      ? 'bg-[#0F294A] text-white'
                      : 'bg-white text-[#525B66]'
                  }`}
                >
                  Full Week
                </button>
              </div>
            </div>
            {visibleTimetable.length === 0 ? (
              <p className="text-xs text-[#525B66]">
                {timetableView === 'today'
                  ? `No classes scheduled for ${todayDayName}. Switch to Full Week to view your complete section timetable.`
                  : 'No timetable periods assigned to your section yet.'}
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                {visibleTimetable.map((slot) => {
                  const sub = data.subjects.find((s) => s.id === slot.subject_id)?.name;
                  const tch = data.teachers.find((t) => t.id === slot.teacher_id)?.full_name;
                  return (
                    <div key={slot.id} className="p-4 rounded-xl bg-[#F7F6F1] space-y-1">
                      <p className="font-mono text-[#B68F43]">
                        {slot.day_of_week} · {slot.time_range}
                      </p>
                      <p className="font-semibold text-[#0F294A]">{sub}</p>
                      <p className="text-[#525B66]">
                        {tch} · {slot.room}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'academics' && (
        <div className="space-y-6 text-xs">
          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-4">
            <h3 className="font-serif text-xl font-semibold text-[#0F294A]">
              Homework &amp; Assignment Submissions
            </h3>
            {myHomework.map((hw) => {
              const sub = data.subjects.find((s) => s.id === hw.subject_id)?.name;
              const existingSub = data.homeworkSubmissions.find(
                (s) => s.homework_id === hw.id && s.student_id === student?.id
              );
              const draft = submissionText[hw.id] || '';
              return (
                <div key={hw.id} className="p-4 rounded-xl bg-[#F7F6F1] space-y-3">
                  <div className="flex flex-wrap justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#B68F43]">
                        {sub}
                      </p>
                      <h4 className="font-serif text-base font-semibold text-[#0F294A]">
                        {hw.title}
                      </h4>
                    </div>
                    <span className="font-mono text-[#525B66]">Due {hw.due_date}</span>
                  </div>
                  <p className="text-[#1E242B]">{hw.instructions}</p>

                  {existingSub ? (
                    <div className="bg-white p-3 rounded-lg border border-[#0F294A]/12 space-y-1.5">
                      <p className="font-semibold text-emerald-700 inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>
                          {existingSub.status === 'Graded' ? 'Graded' : 'Submitted'}
                          {existingSub.marks_obtained !== null
                            ? ` — Marks: ${existingSub.marks_obtained}/${existingSub.max_marks}`
                            : ''}
                        </span>
                      </p>
                      <p className="text-[#525B66]">{existingSub.submission_text}</p>
                      {existingSub.attachment_url && (
                        <a
                          href={sanitizeUrl(existingSub.attachment_url)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-block font-mono text-[11px] text-[#1B4170] underline"
                        >
                          View Uploaded Attachment
                        </a>
                      )}
                      {existingSub.teacher_feedback && (
                        <p className="text-[#0F294A] font-medium">
                          Teacher Feedback: {existingSub.teacher_feedback}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          placeholder="Write your assignment response or link..."
                          value={draft}
                          onChange={(e) =>
                            setSubmissionText((prev) => ({ ...prev, [hw.id]: e.target.value }))
                          }
                          className="flex-1 px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
                        />
                        <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white text-[#0F294A] cursor-pointer hover:bg-[#F7F6F1]">
                          <Upload className="w-3.5 h-3.5" />
                          <span className="truncate max-w-[140px]">
                            {submissionFiles[hw.id]?.name || 'Attach PDF/Photo'}
                          </span>
                          <input
                            type="file"
                            accept="application/pdf,image/png,image/jpeg,image/webp"
                            className="sr-only"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              try {
                                const uploaded = await schoolRepository.uploadPrivateDocument(
                                  'student-documents',
                                  file
                                );
                                setSubmissionFiles((prev) => ({
                                  ...prev,
                                  [hw.id]: { name: file.name, url: uploaded.signedUrl },
                                }));
                                notify(`Attached "${file.name}" (${Math.ceil(file.size / 1024)} KB).`);
                              } catch (err) {
                                notify(
                                  err instanceof Error
                                    ? err.message
                                    : 'Unable to attach file. Allowed: PDF, JPG, PNG, WebP.'
                                );
                              }
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={async () => {
                            const attached = submissionFiles[hw.id];
                            if ((!draft.trim() && !attached) || !student) return;
                            await submitHomework({
                              id: `sub-${Date.now()}`,
                              homework_id: hw.id,
                              student_id: student.id,
                              submission_text:
                                draft.trim() || `Submitted attachment: ${attached?.name || ''}`,
                              attachment_url: attached?.url || '',
                              submitted_at: new Date().toISOString().slice(0, 10),
                              marks_obtained: null,
                              max_marks: 20,
                              teacher_feedback: '',
                              status: 'Submitted',
                            });
                            setSubmissionText((prev) => ({ ...prev, [hw.id]: '' }));
                            setSubmissionFiles((prev) => {
                              const next = { ...prev };
                              delete next[hw.id];
                              return next;
                            });
                            notify('Assignment submitted to teacher for grading.');
                          }}
                          className="px-4 py-2 rounded-lg bg-[#0F294A] text-white font-semibold cursor-pointer"
                        >
                          Submit Homework
                        </button>
                      </div>
                      <p className="text-[11px] text-[#525B66]">
                        Status: Pending submission · Optional photo or PDF worksheet supported.
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3">
            <h3 className="font-serif text-lg font-semibold text-[#0F294A]">
              Study Materials &amp; Notes
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {myMaterials.map((mat) => (
                <div key={mat.id} className="p-4 rounded-xl border border-[#0F294A]/12 space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#B68F43]">
                    {mat.material_type} · {mat.created_at}
                  </p>
                  <p className="font-semibold text-[#0F294A]">{mat.title}</p>
                  <p className="text-[#525B66]">{mat.description}</p>
                  <p className="font-mono text-[11px] text-[#1B4170]">{mat.file_name}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'exams' && (
        <ExaminationManagementModule mode="viewer" scopedStudentId={student?.id} />
      )}

      {activeTab === 'attendance' && (
        <div className="space-y-6 text-xs">
          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-4">
            <h3 className="font-serif text-xl font-semibold text-[#0F294A]">
              My Attendance Log ({attendancePct}%)
            </h3>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#0F294A]/12 text-[#525B66]">
                  <th className="py-2.5 pr-4">Date</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#0F294A]/10">
                {myAttendance.map((att) => (
                  <tr key={att.id}>
                    <td className="py-2.5 pr-4 font-mono">{att.date}</td>
                    <td className="py-2.5 pr-4 font-semibold text-[#0F294A]">{att.status}</td>
                    <td className="py-2.5 text-[#525B66]">{att.remarks || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3">
            <h3 className="font-serif text-lg font-semibold text-[#0F294A]">
              RFID Gate Activity ({myRfidEvents.length})
            </h3>
            {myRfidEvents.length === 0 ? (
              <p className="text-[#525B66]">No gate card scans recorded yet.</p>
            ) : (
              <div className="space-y-2">
                {myRfidEvents.slice(0, 8).map((ev) => (
                  <div
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between rounded-xl bg-[#F7F6F1] px-3 py-2"
                  >
                    <span className="font-semibold text-[#0F294A]">
                      {ev.direction} · {ev.card_uid}
                    </span>
                    <span className="font-mono text-[#525B66]">
                      {new Date(ev.event_timestamp).toLocaleString('en-IN')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'fees' && (
        <div className="space-y-6 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5">
              <p className="text-[11px] uppercase tracking-wider text-[#525B66]">Total Applicable Fees</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#0F294A]">{formatINR(totalFeeApplicable)}</p>
            </div>
            <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5">
              <p className="text-[11px] uppercase tracking-wider text-[#525B66]">Total Paid</p>
              <p className="mt-1 font-mono text-2xl font-bold text-emerald-700">{formatINR(totalFeePaid)}</p>
            </div>
            <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5">
              <p className="text-[11px] uppercase tracking-wider text-[#525B66]">Outstanding Balance</p>
              <p className={`mt-1 font-mono text-2xl font-bold ${totalFeeRemaining > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                {formatINR(totalFeeRemaining)}
              </p>
            </div>
          </div>

          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-serif text-lg font-semibold text-[#0F294A]">
                Fee Installments &amp; Due Status
              </h3>
              <span className="inline-flex items-center gap-1 text-[11px] text-[#525B66]">
                <Lock className="w-3.5 h-3.5 text-[#B68F43]" />
                Read-only student view
              </span>
            </div>
            {myFeeAssignments.length === 0 ? (
              <p className="text-[#525B66]">No fee installments assigned for the current session.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F7F6F1] border-b border-[#0F294A]/12 text-[#525B66]">
                      <th className="py-2.5 px-3">Installment / Fee Head</th>
                      <th className="py-2.5 px-3">Due Date</th>
                      <th className="py-2.5 px-3 text-right">Net Payable</th>
                      <th className="py-2.5 px-3 text-right">Paid</th>
                      <th className="py-2.5 px-3 text-right">Balance</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#0F294A]/10">
                    {myFeeAssignments.map((fa) => {
                      const net = getAssignmentNetPayable(fa);
                      const rem = getAssignmentRemaining(fa);
                      return (
                        <tr key={fa.id}>
                          <td className="py-2.5 px-3 font-semibold text-[#0F294A]">{fa.installment_label}</td>
                          <td className="py-2.5 px-3 font-mono text-[#525B66]">{fa.due_date}</td>
                          <td className="py-2.5 px-3 font-mono text-right">{formatINR(net)}</td>
                          <td className="py-2.5 px-3 font-mono text-right text-emerald-700">{formatINR(fa.amount_paid)}</td>
                          <td className="py-2.5 px-3 font-mono text-right">{formatINR(rem)}</td>
                          <td className="py-2.5 px-3 font-semibold">{fa.status}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3">
            <h3 className="font-serif text-lg font-semibold text-[#0F294A]">
              Payment History &amp; Official Receipts ({myReceipts.length})
            </h3>
            {myReceipts.length === 0 ? (
              <p className="text-[#525B66]">No confirmed payment receipts yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F7F6F1] border-b border-[#0F294A]/12 text-[#525B66]">
                      <th className="py-2.5 px-3">Receipt No.</th>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Method &amp; Ref</th>
                      <th className="py-2.5 px-3 text-right">Amount Paid</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Document</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#0F294A]/10">
                    {myReceipts.map((rc) => (
                      <tr key={rc.id}>
                        <td className="py-2.5 px-3 font-mono font-semibold text-[#0F294A]">
                          {rc.receipt_number}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[#525B66]">{rc.payment_date}</td>
                        <td className="py-2.5 px-3">
                          {rc.payment_method}
                          {rc.transaction_ref ? ` · ${rc.transaction_ref}` : ''}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-right font-semibold text-emerald-700">
                          {formatINR(rc.total_paid)}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F294A]">
                            <Lock className="w-3 h-3 text-[#B68F43]" />
                            {rc.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedReceipt(rc)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#0F294A]/20 text-[#0F294A] font-semibold hover:bg-[#F7F6F1] cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            View Receipt
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'library' && (
        <LibraryManagementModule
          mode="member"
          memberType="student"
          memberId={student?.id}
          memberName={student?.full_name}
          memberCode={student?.admission_number}
        />
      )}

      {activeTab === 'documents' && (
        <DocumentManagementModule
          role="student"
          scopedOwnerType="student"
          scopedOwnerId={student?.id}
        />
      )}

      {activeTab === 'calendar' && <SchoolCalendarModule role="student" canEdit={false} />}

      {activeTab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 space-y-3">
            <h3 className="font-serif text-xl font-semibold text-[#0F294A]">Personal Profile</h3>
            <dl className="space-y-2">
              <div className="flex justify-between py-1.5 border-b border-[#0F294A]/8">
                <dt className="text-[#525B66]">Full Name</dt>
                <dd className="font-semibold text-[#0F294A]">{student?.full_name}</dd>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#0F294A]/8">
                <dt className="text-[#525B66]">Admission Number</dt>
                <dd className="font-mono">{student?.admission_number}</dd>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#0F294A]/8">
                <dt className="text-[#525B66]">Class &amp; Section</dt>
                <dd>
                  {myClass?.name} – Section {mySection?.name}
                </dd>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#0F294A]/8">
                <dt className="text-[#525B66]">Guardian</dt>
                <dd>{student?.guardian_name}</dd>
              </div>
              {myRoute && (
                <div className="flex justify-between py-1.5 border-b border-[#0F294A]/8">
                  <dt className="text-[#525B66]">School Bus Route</dt>
                  <dd className="font-semibold text-[#0F294A]">
                    {myRoute.route_code} ({myStop?.stop_name} · {myStop?.pickup_time})
                  </dd>
                </div>
              )}
              {myCertificates.length > 0 && (
                <div className="flex justify-between py-1.5 border-b border-[#0F294A]/8">
                  <dt className="text-[#525B66]">Issued Certificates</dt>
                  <dd className="font-mono text-[#0F294A]">
                    {myCertificates.map((c) => `${c.certificate_type} (${c.status})`).join(', ')}
                  </dd>
                </div>
              )}
            </dl>
          </div>

          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 space-y-3">
            <h3 className="font-serif text-xl font-semibold text-[#0F294A]">School Notices</h3>
            {data.announcements
              .filter((a) => a.status === 'published')
              .slice(0, 4)
              .map((a) => (
                <div key={a.id} className="p-3 rounded-xl bg-[#F7F6F1] space-y-0.5">
                  <p className="font-mono text-[#B68F43]">{a.published_at}</p>
                  <p className="font-semibold text-[#0F294A]">{a.title}</p>
                  <p className="text-[#525B66]">{a.summary}</p>
                </div>
              ))}
          </div>
        </div>
      )}
      {selectedReceipt && (
        <ReceiptDocumentModal
          receipt={selectedReceipt}
          onClose={() => setSelectedReceipt(null)}
          onNotify={notify}
        />
      )}
    </PortalLayout>
  );
};
