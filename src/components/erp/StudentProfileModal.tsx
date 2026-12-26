import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  BookOpen,
  CalendarCheck,
  CreditCard,
  ExternalLink,
  History,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  MessageSquarePlus,
  Phone,
  ShieldCheck,
  User,
  UserMinus,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSchoolData } from '../../context/SchoolDataContext';
import {
  canRoleAccessAccounting,
  formatINR,
  getAssignmentNetPayable,
  getAssignmentRemaining,
} from '../../services/accountingEngine';
import {
  canManageTargetAccount,
  canResetPasswordFor,
  canViewCounsellingNotes,
  getProfileRoute,
} from '../../services/rbacEngine';
import type { StudentBehaviourRemark } from '../../types/school';

interface StudentProfileModalProps {
  studentId: string | null;
  onClose: () => void;
}

type ProfileTab =
  | 'overview'
  | 'attendance'
  | 'academics'
  | 'fees'
  | 'assignments'
  | 'behaviour'
  | 'activity'
  | 'history';

export const StudentProfileModal: React.FC<StudentProfileModalProps> = ({
  studentId,
  onClose,
}) => {
  const { user } = useAuth();
  const {
    data,
    addStudentRemark,
    updateAccountStatus,
    initiatePasswordReset,
  } = useSchoolData();

  const [tab, setTab] = useState<ProfileTab>('overview');
  const [notice, setNotice] = useState('');
  const [remarkTitle, setRemarkTitle] = useState('');
  const [remarkDesc, setRemarkDesc] = useState('');
  const [remarkCat, setRemarkCat] = useState<StudentBehaviourRemark['category']>('Observation');
  const [remarkSeverity, setRemarkSeverity] = useState<StudentBehaviourRemark['severity']>('Neutral');

  const student = useMemo(
    () => (studentId ? data.students.find((s) => s.id === studentId) || null : null),
    [studentId, data.students]
  );

  if (!studentId || !student) return null;

  const role = user?.role || 'teacher';
  const matchedTeacher =
    role === 'teacher'
      ? data.teachers.find((t) => t.id === user?.linkedEntityId || t.user_id === user?.id)
      : undefined;

  const canViewFees =
    canRoleAccessAccounting(role, Boolean(matchedTeacher?.can_access_finance)) ||
    (role === 'student' && user?.linkedEntityId === student.id) ||
    (role === 'parent' &&
      data.studentParents.some(
        (sp) => sp.parent_id === user?.linkedEntityId && sp.student_id === student.id
      ));

  const canSeeCounselling = canViewCounsellingNotes(role);
  const canAddRemark =
    role === 'super_admin' || role === 'admin' || role === 'principal' || role === 'teacher';
  const canManage = canManageTargetAccount(role, 'student');
  const canReset = canResetPasswordFor(role, 'student');

  const className = data.classes.find((c) => c.id === student.class_id)?.name || student.class_id;
  const sectionName =
    data.sections.find((s) => s.id === student.section_id)?.name || student.section_id;

  const attendanceRows = data.attendance
    .filter((a) => a.student_id === student.id)
    .sort((a, b) => b.date.localeCompare(a.date));
  const presentCount = attendanceRows.filter((a) => a.status === 'Present').length;
  const lateCount = attendanceRows.filter((a) => a.status === 'Late').length;
  const absentCount = attendanceRows.filter((a) => a.status === 'Absent').length;
  const attendancePct =
    attendanceRows.length > 0
      ? Math.round(((presentCount + lateCount) / attendanceRows.length) * 1000) / 10
      : 0;

  const studentMarks = data.marks.filter((m) => m.student_id === student.id);
  const avgMarksPct =
    studentMarks.length > 0
      ? Math.round(
          (studentMarks.reduce((s, m) => s + m.marks_obtained, 0) /
            Math.max(1, studentMarks.reduce((s, m) => s + m.max_marks, 0))) *
            1000
        ) / 10
      : null;

  const studentHomework = data.homework.filter(
    (h) => h.class_id === student.class_id && h.section_id === student.section_id
  );
  const studentSubmissions = data.homeworkSubmissions.filter((s) => s.student_id === student.id);

  const visibleRemarks = data.studentRemarks.filter(
    (r) => r.student_id === student.id && (!r.is_confidential || canSeeCounselling)
  );

  const enrollmentHistory = data.studentEnrollments
    .filter((e) => e.student_id === student.id)
    .sort((a, b) => b.effective_from.localeCompare(a.effective_from));

  const activityLogs = data.accountAuditLogs.filter(
    (l) => l.entity_id === student.id || l.new_value.includes(student.admission_number)
  );

  const linkedParents = data.studentParents
    .filter((sp) => sp.student_id === student.id)
    .map((sp) => data.parents.find((p) => p.id === sp.parent_id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  const feeAssignments = canViewFees
    ? data.studentFeeAssignments.filter((a) => a.student_id === student.id)
    : [];
  const totalNet = feeAssignments.reduce((s, a) => s + getAssignmentNetPayable(a), 0);
  const totalPending = feeAssignments.reduce((s, a) => s + getAssignmentRemaining(a), 0);
  const receipts = canViewFees
    ? data.feeReceipts.filter((r) => r.student_id === student.id)
    : [];
  const studentAdjustments = canViewFees
    ? data.financialAdjustments.filter((a) => a.student_id === student.id)
    : [];

  const tabs: Array<{
    id: ProfileTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    visible?: boolean;
  }> = [
    { id: 'overview', label: 'Overview', icon: User, visible: true },
    { id: 'attendance', label: 'Attendance', icon: CalendarCheck, visible: true },
    { id: 'academics', label: 'Academics', icon: Award, visible: true },
    { id: 'fees', label: 'Fees', icon: CreditCard, visible: canViewFees },
    { id: 'assignments', label: 'Assignments', icon: BookOpen, visible: true },
    { id: 'behaviour', label: 'Behaviour & Remarks', icon: MessageSquarePlus, visible: true },
    { id: 'activity', label: 'Account Activity', icon: ShieldCheck, visible: true },
    { id: 'history', label: 'Academic History', icon: History, visible: true },
  ];

  const handleAddRemark = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !remarkTitle.trim() || !remarkDesc.trim()) return;
    await addStudentRemark({
      studentId: student.id,
      category: remarkCat,
      severity: remarkSeverity,
      title: remarkTitle,
      description: remarkDesc,
      isConfidential: remarkCat === 'Counselling',
      actorId: user.id || user.email,
      actorName: user.fullName,
      actorEmail: user.email,
      actorRole: role,
    });
    setRemarkTitle('');
    setRemarkDesc('');
    setNotice('Remark recorded and logged.');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Student 360 Profile: ${student.full_name}`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[92vh] flex flex-col bg-white shadow-2xl border border-[#0F294A]/20 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#091B33] text-white px-6 py-5 flex flex-wrap items-start justify-between gap-4 shrink-0">
          <div className="flex items-center gap-4 min-w-0">
            {student.photo_url ? (
              <img
                src={student.photo_url}
                alt={student.full_name}
                className="w-12 h-12 object-cover border border-[#D4AD60] shrink-0"
              />
            ) : (
              <div className="w-12 h-12 bg-[#D4AD60] text-[#091B33] font-serif text-xl font-bold flex items-center justify-center shrink-0">
                {student.full_name.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-serif text-xl sm:text-2xl font-semibold truncate">
                  {student.full_name}
                </h2>
                <span className="px-2 py-0.5 bg-white/15 font-mono text-[11px] text-[#D4AD60]">
                  {student.admission_number}
                </span>
              </div>
              <p className="text-xs text-[#F7F6F1]/80 mt-1 flex flex-wrap items-center gap-2">
                <span>{className} – Section {sectionName}</span>
                <span>·</span>
                <span>Roll #{student.roll_number || '—'}</span>
                <span>·</span>
                <span>{student.account_status || (student.is_active ? 'Active' : 'Inactive')}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to={getProfileRoute('student', student.id)}
              onClick={onClose}
              className="inline-flex items-center gap-1 border border-[#D4AD60]/60 bg-[#D4AD60]/15 px-2.5 py-1.5 text-[11px] font-semibold text-[#D4AD60] hover:bg-[#D4AD60]/25"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Full 360° Page
            </Link>
            {canReset && user && (
              <button
                type="button"
                onClick={async () => {
                  const res = await initiatePasswordReset({
                    targetRole: 'student',
                    targetId: student.id,
                    targetEmail: student.email,
                    targetName: student.full_name,
                    actorId: user.id || user.email,
                    actorName: user.fullName,
                    actorEmail: user.email,
                    actorRole: role,
                  });
                  setNotice(res.message);
                }}
                className="inline-flex items-center gap-1 border border-white/25 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-white/10"
              >
                <KeyRound className="h-3.5 w-3.5" /> Reset Password
              </button>
            )}
            {canManage && user && (
              <button
                type="button"
                onClick={async () => {
                  const next = student.is_active ? 'Suspended' : 'Active';
                  await updateAccountStatus({
                    entityKind: 'student',
                    entityId: student.id,
                    status: next,
                    reason: `Updated from Student 360 profile by ${user.fullName}.`,
                    actorId: user.id || user.email,
                    actorName: user.fullName,
                    actorEmail: user.email,
                    actorRole: role,
                  });
                  setNotice(`Account status updated to ${next}.`);
                }}
                className="inline-flex items-center gap-1 border border-[#D4AD60]/60 px-2.5 py-1.5 text-[11px] font-semibold text-[#D4AD60] hover:bg-white/10"
              >
                <UserMinus className="h-3.5 w-3.5" /> {student.is_active ? 'Suspend' : 'Activate'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close student profile"
              className="p-2 text-white/75 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 8-Tab Navigation */}
        <div className="bg-[#F7F6F1] border-b border-[#0F294A]/10 px-4 py-2 flex flex-wrap gap-1.5 shrink-0">
          {tabs
            .filter((t) => t.visible !== false)
            .map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  tab === t.id
                    ? 'bg-[#0F294A] text-white'
                    : 'bg-white text-[#0F294A] border border-[#0F294A]/12 hover:border-[#D4AD60]'
                }`}
              >
                <t.icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.label}</span>
              </button>
            ))}
        </div>

        {notice && (
          <div className="bg-emerald-50 border-b border-emerald-200 px-6 py-2 text-xs text-emerald-800">
            {notice}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          {tab === 'overview' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-[#F7F6F1] p-3.5 border border-stone-200">
                  <p className="text-stone-500">Attendance Rate</p>
                  <p className="font-mono text-xl font-semibold text-[#0F294A] mt-0.5 tabular-nums">
                    {attendanceRows.length > 0 ? `${attendancePct}%` : '—'}
                  </p>
                </div>
                <div className="bg-[#F7F6F1] p-3.5 border border-stone-200">
                  <p className="text-stone-500">Exam Average</p>
                  <p className="font-mono text-xl font-semibold text-[#0F294A] mt-0.5 tabular-nums">
                    {avgMarksPct !== null ? `${avgMarksPct}%` : '—'}
                  </p>
                </div>
                <div className="bg-[#F7F6F1] p-3.5 border border-stone-200">
                  <p className="text-stone-500">Remarks &amp; Awards</p>
                  <p className="font-mono text-xl font-semibold text-[#0F294A] mt-0.5 tabular-nums">
                    {visibleRemarks.length}
                  </p>
                </div>
                <div className="bg-[#F7F6F1] p-3.5 border border-stone-200">
                  <p className="text-stone-500">{canViewFees ? 'Outstanding Dues' : 'Financial Access'}</p>
                  <p className="font-mono text-lg font-semibold text-[#0F294A] mt-0.5 tabular-nums">
                    {canViewFees ? formatINR(totalPending) : 'Restricted'}
                  </p>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="border border-stone-200 p-4 space-y-2">
                  <h3 className="font-serif text-base font-semibold text-[#0F294A]">Personal Details</h3>
                  <p><span className="text-stone-500">DOB:</span> <strong className="text-[#0F294A]">{student.date_of_birth || '—'}</strong></p>
                  <p><span className="text-stone-500">Gender:</span> <strong className="text-[#0F294A]">{student.gender || '—'}</strong></p>
                  <p><span className="text-stone-500">Admission Date:</span> <strong className="text-[#0F294A]">{student.admission_date || student.created_at.slice(0, 10)}</strong></p>
                  <p className="flex items-start gap-1.5 text-stone-600"><MapPin className="h-3.5 w-3.5 mt-0.5 text-[#0F294A]" /> {student.address || 'Not recorded'}</p>
                </div>
                <div className="border border-stone-200 p-4 space-y-2">
                  <h3 className="font-serif text-base font-semibold text-[#0F294A]">Guardian &amp; Contact</h3>
                  <p className="font-semibold text-[#0F294A]">{student.guardian_name || '—'}</p>
                  <p className="flex items-center gap-1.5 text-stone-600"><Phone className="h-3.5 w-3.5 text-[#0F294A]" /> <span className="font-mono">{student.phone || '—'}</span></p>
                  <p className="flex items-center gap-1.5 text-stone-600"><Mail className="h-3.5 w-3.5 text-[#0F294A]" /> {student.email || '—'}</p>
                  {linkedParents.length > 0 && (
                    <p className="text-[11px] text-stone-500">Linked portal account: {linkedParents.map((p) => p.full_name).join(', ')}</p>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'attendance' && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="border border-emerald-200 bg-emerald-50 p-3">
                  <p className="text-emerald-700 font-medium">Present</p>
                  <p className="font-mono text-xl font-semibold text-emerald-800 tabular-nums">{presentCount}</p>
                </div>
                <div className="border border-amber-200 bg-amber-50 p-3">
                  <p className="text-amber-700 font-medium">Late</p>
                  <p className="font-mono text-xl font-semibold text-amber-800 tabular-nums">{lateCount}</p>
                </div>
                <div className="border border-red-200 bg-red-50 p-3">
                  <p className="text-red-700 font-medium">Absent</p>
                  <p className="font-mono text-xl font-semibold text-red-800 tabular-nums">{absentCount}</p>
                </div>
              </div>
              {attendanceRows.length > 0 && (
                <div className="border border-stone-200 p-4">
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-stone-500">Attendance Distribution Bar</p>
                  <div className="flex h-3 w-full overflow-hidden bg-stone-100">
                    <div className="bg-emerald-600" style={{ width: `${(presentCount / attendanceRows.length) * 100}%` }} />
                    <div className="bg-amber-500" style={{ width: `${(lateCount / attendanceRows.length) * 100}%` }} />
                    <div className="bg-red-600" style={{ width: `${(absentCount / attendanceRows.length) * 100}%` }} />
                  </div>
                </div>
              )}
              <table className="w-full text-left border border-stone-200">
                <thead className="bg-[#F7F6F1]">
                  <tr><th className="p-2.5">Date</th><th className="p-2.5">Status</th><th className="p-2.5">Remarks</th></tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {attendanceRows.slice(0, 40).map((row) => (
                    <tr key={row.id}>
                      <td className="p-2.5 font-mono">{row.date}</td>
                      <td className="p-2.5 font-semibold">{row.status}</td>
                      <td className="p-2.5 text-stone-600">{row.remarks || '—'}</td>
                    </tr>
                  ))}
                  {attendanceRows.length === 0 && (
                    <tr><td colSpan={3} className="p-4 text-center text-stone-500">No attendance entries yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'academics' && (
            <div className="space-y-4">
              <table className="w-full text-left border border-stone-200">
                <thead className="bg-[#F7F6F1]">
                  <tr><th className="p-2.5">Exam</th><th className="p-2.5">Subject</th><th className="p-2.5 text-right">Marks</th><th className="p-2.5">Status / Remarks</th></tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {studentMarks.map((m) => (
                    <tr key={m.id}>
                      <td className="p-2.5 font-medium text-[#0F294A]">{data.examinations.find((e) => e.id === m.examination_id)?.name || m.examination_id}</td>
                      <td className="p-2.5">{data.subjects.find((s) => s.id === m.subject_id)?.name || m.subject_id}</td>
                      <td className="p-2.5 text-right font-mono font-semibold tabular-nums">{m.marks_obtained} / {m.max_marks}</td>
                      <td className="p-2.5 text-stone-600">{m.workflow_status || 'Published'} {m.remarks ? `· ${m.remarks}` : ''}</td>
                    </tr>
                  ))}
                  {studentMarks.length === 0 && (
                    <tr><td colSpan={4} className="p-4 text-center text-stone-500">No marks recorded yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'fees' && canViewFees && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="border border-stone-200 bg-[#F7F6F1] p-3">
                  <p className="text-stone-500">Applicable Fees</p>
                  <p className="font-mono text-lg font-semibold text-[#0F294A]">{formatINR(totalNet)}</p>
                </div>
                <div className="border border-stone-200 bg-[#F7F6F1] p-3">
                  <p className="text-stone-500">Total Paid</p>
                  <p className="font-mono text-lg font-semibold text-emerald-700">{formatINR(Math.max(0, totalNet - totalPending))}</p>
                </div>
                <div className="border border-stone-200 bg-[#F7F6F1] p-3">
                  <p className="text-stone-500">Outstanding</p>
                  <p className="font-mono text-lg font-semibold text-red-700">{formatINR(totalPending)}</p>
                </div>
              </div>
              {receipts.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">Verified Receipts (Locked Snapshots)</p>
                  {receipts.map((r) => (
                    <div key={r.id} className="flex items-center justify-between border border-stone-200 p-3">
                      <div>
                        <p className="font-mono font-semibold text-[#0F294A]">{r.receipt_number}</p>
                        <p className="text-stone-500">{r.payment_date} · {r.payment_method} · {r.status}</p>
                      </div>
                      <span className="font-mono font-semibold text-emerald-700">{formatINR(r.total_paid)}</span>
                    </div>
                  ))}
                </div>
              )}
              {studentAdjustments.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">Linked Adjustments</p>
                  {studentAdjustments.map((a) => (
                    <div key={a.id} className="flex items-center justify-between border border-amber-200 bg-amber-50 p-3">
                      <span className="font-mono">{a.adjustment_number} · {a.adjustment_type} · {a.status}</span>
                      <span className="font-mono font-semibold">{formatINR(a.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'assignments' && (
            <div className="space-y-2.5">
              {studentHomework.map((hw) => {
                const sub = studentSubmissions.find((s) => s.homework_id === hw.id);
                return (
                  <div key={hw.id} className="border border-stone-200 p-3.5 flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-[#0F294A]">{hw.title}</p>
                      <p className="text-stone-500">Due: {hw.due_date} · {data.subjects.find((s) => s.id === hw.subject_id)?.name || ''}</p>
                    </div>
                    <span className="border border-stone-200 bg-[#F7F6F1] px-2 py-0.5 text-[11px] font-semibold">
                      {sub ? `${sub.status}${sub.marks_obtained !== null ? ` (${sub.marks_obtained}/${sub.max_marks})` : ''}` : 'Pending'}
                    </span>
                  </div>
                );
              })}
              {studentHomework.length === 0 && (
                <p className="border border-stone-200 bg-[#F7F6F1] p-6 text-center text-stone-500">No assignments posted for this class yet.</p>
              )}
            </div>
          )}

          {tab === 'behaviour' && (
            <div className="space-y-4">
              {canAddRemark && (
                <form onSubmit={handleAddRemark} className="border border-stone-200 bg-[#F7F6F1] p-4 space-y-2.5">
                  <p className="font-semibold text-[#0F294A]">Add Observation / Award / Counselling Note</p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <select value={remarkCat} onChange={(e) => setRemarkCat(e.target.value as StudentBehaviourRemark['category'])} className="border border-stone-300 bg-white px-2 py-1.5">
                      <option value="Observation">Observation</option>
                      <option value="Academic">Academic Remark</option>
                      <option value="Disciplinary">Disciplinary</option>
                      <option value="Achievement">Achievement</option>
                      <option value="Award">Award</option>
                      {canSeeCounselling && <option value="Counselling">Counselling (Restricted)</option>}
                    </select>
                    <select value={remarkSeverity} onChange={(e) => setRemarkSeverity(e.target.value as StudentBehaviourRemark['severity'])} className="border border-stone-300 bg-white px-2 py-1.5">
                      <option value="Positive">Positive</option>
                      <option value="Neutral">Neutral</option>
                      <option value="Attention">Attention</option>
                      <option value="Critical">Critical</option>
                    </select>
                    <input required placeholder="Title *" value={remarkTitle} onChange={(e) => setRemarkTitle(e.target.value)} className="border border-stone-300 bg-white px-2 py-1.5" />
                  </div>
                  <input required placeholder="Detailed note *" value={remarkDesc} onChange={(e) => setRemarkDesc(e.target.value)} className="w-full border border-stone-300 bg-white px-2 py-1.5" />
                  <button type="submit" className="bg-[#0F294A] px-4 py-1.5 font-semibold text-white">Save Remark</button>
                </form>
              )}

              <div className="space-y-2.5">
                {visibleRemarks.map((r) => (
                  <div key={r.id} className="border border-stone-200 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#0F294A]">{r.title}</span>
                      <span className="inline-flex items-center gap-1 border border-stone-200 bg-[#F7F6F1] px-2 py-0.5 text-[11px]">
                        {r.is_confidential && <Lock className="h-3 w-3 text-[#B68F43]" />}
                        {r.category} · {r.severity}
                      </span>
                    </div>
                    <p className="mt-1 text-stone-700">{r.description}</p>
                    <p className="mt-1 text-[11px] text-stone-400">
                      Recorded by {r.recorded_by_name} ({r.recorded_by_role}) on {r.recorded_at.slice(0, 10)}
                    </p>
                  </div>
                ))}
                {visibleRemarks.length === 0 && (
                  <p className="border border-stone-200 bg-[#F7F6F1] p-6 text-center text-stone-500">No remarks recorded yet.</p>
                )}
              </div>
            </div>
          )}

          {tab === 'activity' && (
            <div className="divide-y divide-stone-100 border border-stone-200">
              {activityLogs.map((l) => (
                <div key={l.id} className="p-3">
                  <div className="flex justify-between">
                    <span className="font-semibold text-[#0F294A]">{l.action.replace(/_/g, ' ')}</span>
                    <span className="font-mono text-[11px] text-stone-500">{l.created_at.slice(0, 16).replace('T', ' ')}</span>
                  </div>
                  <p className="mt-0.5 text-stone-600">{l.new_value || l.reason}</p>
                  <p className="text-[11px] text-stone-400">Actor: {l.actor_name} ({l.actor_role}) · {l.status}</p>
                </div>
              ))}
              {activityLogs.length === 0 && (
                <p className="p-6 text-center text-stone-500">
                  Created by {student.created_by_name || 'School Office'} on {student.created_at.slice(0, 10)}.
                </p>
              )}
            </div>
          )}

          {tab === 'history' && (
            <div className="space-y-2.5">
              {enrollmentHistory.map((e) => {
                const cls = data.classes.find((c) => c.id === e.class_id)?.name || e.class_id;
                const sec = data.sections.find((s) => s.id === e.section_id)?.name || e.section_id;
                const sess = data.academicSessions.find((s) => s.id === e.academic_session_id)?.name || e.academic_session_id;
                return (
                  <div key={e.id} className="border border-stone-200 bg-[#F7F6F1]/60 p-3.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-[#0F294A]">{cls} – Section {sec} ({sess})</p>
                      <p className="text-stone-600">{e.enrollment_type} · Roll #{e.roll_number || '—'} · {e.reason}</p>
                      <p className="text-[11px] text-stone-400">Recorded by {e.recorded_by_name} ({e.recorded_by_role})</p>
                    </div>
                    <div className="text-right font-mono text-[11px]">
                      <p className="font-semibold text-[#0F294A]">{e.status}</p>
                      <p className="text-stone-500">{e.effective_from} → {e.effective_to || 'Present'}</p>
                    </div>
                  </div>
                );
              })}
              {enrollmentHistory.length === 0 && (
                <p className="border border-stone-200 bg-[#F7F6F1] p-6 text-center text-stone-500">No historical enrollment changes recorded yet.</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
