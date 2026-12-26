import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  BookOpen,
  CalendarCheck,
  ChevronRight,
  CreditCard,
  Edit3,
  History,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  MessageSquarePlus,
  Phone,
  Printer,
  ShieldAlert,
  ShieldCheck,
  User,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { ReceiptDocumentModal } from '../../components/accounting/ReceiptDocumentModal';
import { ProfileAvatar, StaffProfileLink, type ProfileReturnState } from '../../components/erp/ProfileLink';
import { SeoHead } from '../../components/SeoHead';
import { getPortalPathForRole, useAuth } from '../../context/AuthContext';
import { useSchoolData } from '../../context/SchoolDataContext';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import {
  formatINR,
  getAssignmentNetPayable,
  getAssignmentRemaining,
} from '../../services/accountingEngine';
import {
  canViewStudentProfile,
  getStudentProfileEditPermissions,
} from '../../services/rbacEngine';
import type { FeeReceipt, StudentBehaviourRemark, StudentRecord } from '../../types/school';

type StudentProfileTab =
  | 'overview'
  | 'attendance'
  | 'academics'
  | 'fees'
  | 'assignments'
  | 'parents'
  | 'remarks'
  | 'history'
  | 'account';

export const StudentProfilePage: React.FC = () => {
  const { studentId } = useParams<{ studentId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const {
    data,
    addStudentRemark,
    updateStudentProfile,
    updateAccountStatus,
    initiatePasswordReset,
  } = useSchoolData();

  const returnState = (location.state as ProfileReturnState | null) || null;
  const fallbackBack = user ? getPortalPathForRole(user.role) : '/';
  const backTarget = returnState?.returnTo || fallbackBack;

  const [activeTab, setActiveTab] = useState<StudentProfileTab>('overview');
  const [loadingRemote, setLoadingRemote] = useState<boolean>(false);
  const [remoteStudent, setRemoteStudent] = useState<StudentRecord | null>(null);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [selectedReceipt, setSelectedReceipt] = useState<FeeReceipt | null>(null);
  const [editing, setEditing] = useState(false);

  // Lazy tab-visit tracker so heavy sub-views compute/load on demand only
  const [loadedTabs, setLoadedTabs] = useState<Record<StudentProfileTab, boolean>>({
    overview: true,
    attendance: false,
    academics: false,
    fees: false,
    assignments: false,
    parents: false,
    remarks: false,
    history: false,
    account: false,
  });

  const switchTab = (next: StudentProfileTab) => {
    setActiveTab(next);
    setLoadedTabs((prev) => (prev[next] ? prev : { ...prev, [next]: true }));
  };

  // Fetch directly from Supabase when configured so direct links/refreshes always resolve live DB state
  useEffect(() => {
    if (!studentId) return;
    if (!isSupabaseConfigured || !supabase) {
      setRemoteStudent(null);
      setRemoteError(null);
      return;
    }
    let cancelled = false;
    setLoadingRemote(true);
    setRemoteError(null);
    const sb = supabase;
    void (async () => {
      try {
        const { data: row, error } = await sb
          .from('students')
          .select('*')
          .eq('id', studentId)
          .maybeSingle();
        if (cancelled) return;
        if (error) {
          setRemoteError(error.message);
        } else if (row) {
          setRemoteStudent(row as StudentRecord);
        }
      } finally {
        if (!cancelled) setLoadingRemote(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [studentId]);

  const contextStudent = useMemo(
    () => (studentId ? data.students.find((s) => s.id === studentId) || null : null),
    [studentId, data.students]
  );
  const student = remoteStudent || contextStudent;

  const matchedTeacher = useMemo(
    () =>
      user?.role === 'teacher'
        ? data.teachers.find((t) => t.id === user.linkedEntityId || t.user_id === user.id)
        : undefined,
    [user, data.teachers]
  );

  // Edit form state
  const [editDraft, setEditDraft] = useState({
    full_name: '',
    roll_number: '',
    date_of_birth: '',
    gender: '',
    guardian_name: '',
    phone: '',
    email: '',
    address: '',
    blood_group: '',
    photo_url: '',
  });

  // Remark form state
  const [remarkTitle, setRemarkTitle] = useState('');
  const [remarkDesc, setRemarkDesc] = useState('');
  const [remarkCat, setRemarkCat] = useState<StudentBehaviourRemark['category']>('Observation');
  const [remarkSeverity, setRemarkSeverity] =
    useState<StudentBehaviourRemark['severity']>('Neutral');

  useEffect(() => {
    if (student) {
      setEditDraft({
        full_name: student.full_name,
        roll_number: student.roll_number,
        date_of_birth: student.date_of_birth,
        gender: student.gender,
        guardian_name: student.guardian_name,
        phone: student.phone,
        email: student.email,
        address: student.address,
        blood_group: student.blood_group,
        photo_url: student.photo_url,
      });
    }
  }, [student]);

  const notify = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 4000);
  };

  if (loadingRemote && !student) {
    return (
      <div className="min-h-screen bg-[#F7F6F1] flex items-center justify-center p-6">
        <div className="bg-white border border-[#0F294A]/12 rounded-2xl px-8 py-6 text-center space-y-2 shadow-sm">
          <div className="w-7 h-7 border-2 border-[#0F294A] border-t-[#D4AD60] rounded-full animate-spin mx-auto" />
          <p className="text-sm font-semibold text-[#0F294A]">Loading Student 360° Profile…</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#F7F6F1] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-rose-200 rounded-2xl p-6 text-center space-y-3">
          <ShieldAlert className="w-8 h-8 text-rose-700 mx-auto" />
          <h1 className="font-serif text-xl font-bold text-[#0F294A]">Authentication Required</h1>
          <p className="text-xs text-[#525B66]">Sign in to access authorized student profiles.</p>
          <Link
            to="/login"
            className="inline-flex px-4 py-2 rounded-lg bg-[#0F294A] text-white text-xs font-semibold"
          >
            Go to Sign In
          </Link>
        </div>
      </div>
    );
  }

  if (!student) {
    return (
      <div className="min-h-screen bg-[#F7F6F1] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-[#0F294A]/12 rounded-2xl p-6 text-center space-y-3">
          <ShieldAlert className="w-8 h-8 text-amber-700 mx-auto" />
          <h1 className="font-serif text-xl font-bold text-[#0F294A]">Student Record Not Found</h1>
          <p className="text-xs text-[#525B66]">
            {remoteError || `No student profile exists for ID "${studentId}".`}
          </p>
          <button
            type="button"
            onClick={() => navigate(backTarget)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F294A] text-white text-xs font-semibold cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Return to Portal
          </button>
        </div>
      </div>
    );
  }

  const allowedToView = canViewStudentProfile({
    actorRole: user.role,
    actorLinkedEntityId: user.linkedEntityId,
    actorTeacherId: matchedTeacher?.id,
    student,
    assignments: data.teacherAssignments,
    studentParentLinks: data.studentParents,
  });

  if (!allowedToView) {
    return (
      <div className="min-h-screen bg-[#F7F6F1] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-rose-200 rounded-2xl p-6 text-center space-y-3 shadow-sm">
          <ShieldAlert className="w-9 h-9 text-rose-700 mx-auto" />
          <h1 className="font-serif text-xl font-bold text-[#0F294A]">Access Restricted</h1>
          <p className="text-xs text-[#525B66]">
            You do not have permission to view this student&apos;s profile. Teachers may only open
            students enrolled in their assigned classes and sections.
          </p>
          <button
            type="button"
            onClick={() => navigate(backTarget)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F294A] text-white text-xs font-semibold cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {returnState?.returnLabel || 'Back to Portal'}
          </button>
        </div>
      </div>
    );
  }

  const perms = getStudentProfileEditPermissions({
    actorRole: user.role,
    actorTeacherId: matchedTeacher?.id,
    student,
    assignments: data.teacherAssignments,
  });

  const canViewFees =
    perms.canViewFees ||
    (user.role === 'student' && user.linkedEntityId === student.id) ||
    (user.role === 'parent' &&
      data.studentParents.some(
        (sp) => sp.parent_id === user.linkedEntityId && sp.student_id === student.id
      ));
  const canAddRemark =
    user.role === 'super_admin' ||
    user.role === 'admin' ||
    user.role === 'principal' ||
    user.role === 'teacher';

  const className = data.classes.find((c) => c.id === student.class_id)?.name || student.class_id;
  const sectionName =
    data.sections.find((s) => s.id === student.section_id)?.name || student.section_id;
  const sessionName =
    data.academicSessions.find((s) => s.id === student.academic_session_id)?.name ||
    data.academicSessions.find((s) => s.is_current)?.name ||
    '2026-27';
  const accountStatus = student.account_status || (student.is_active ? 'Active' : 'Inactive');

  const classTeacherAssignment = data.teacherAssignments.find(
    (ta) => ta.section_id === student.section_id && ta.is_class_teacher
  );

  // Compute on-demand datasets
  const attendanceRows = loadedTabs.attendance || activeTab === 'overview'
    ? data.attendance
        .filter((a) => a.student_id === student.id)
        .sort((a, b) => b.date.localeCompare(a.date))
    : [];
  const presentCount = attendanceRows.filter((a) => a.status === 'Present').length;
  const lateCount = attendanceRows.filter((a) => a.status === 'Late').length;
  const absentCount = attendanceRows.filter((a) => a.status === 'Absent').length;
  const attendancePct =
    attendanceRows.length > 0
      ? Math.round(((presentCount + lateCount) / attendanceRows.length) * 1000) / 10
      : 0;
  const monthlyAttendance = loadedTabs.attendance
    ? Array.from(
        attendanceRows.reduce((map, row) => {
          const month = row.date.slice(0, 7);
          const cur = map.get(month) || { month, total: 0, present: 0, late: 0, absent: 0 };
          cur.total += 1;
          if (row.status === 'Present') cur.present += 1;
          else if (row.status === 'Late') cur.late += 1;
          else cur.absent += 1;
          map.set(month, cur);
          return map;
        }, new Map<string, { month: string; total: number; present: number; late: number; absent: number }>())
      ).map(([, v]) => v)
    : [];

  const studentMarks = loadedTabs.academics
    ? data.marks.filter((m) => m.student_id === student.id)
    : [];
  const avgMarksPct =
    studentMarks.length > 0
      ? Math.round(
          (studentMarks.reduce((s, m) => s + m.marks_obtained, 0) /
            Math.max(1, studentMarks.reduce((s, m) => s + m.max_marks, 0))) *
            1000
        ) / 10
      : null;

  const feeAssignments = loadedTabs.fees && canViewFees
    ? data.studentFeeAssignments.filter((fa) => fa.student_id === student.id)
    : [];
  const studentReceipts = loadedTabs.fees && canViewFees
    ? data.feeReceipts
        .filter((r) => r.student_id === student.id)
        .sort((a, b) => b.payment_date.localeCompare(a.payment_date))
    : [];
  const totalFeeApplicable = feeAssignments.reduce((s, fa) => s + getAssignmentNetPayable(fa), 0);
  const totalFeePaid = feeAssignments.reduce((s, fa) => s + fa.amount_paid, 0);
  const totalFeeDue = feeAssignments.reduce((s, fa) => s + getAssignmentRemaining(fa), 0);

  const studentHomework = loadedTabs.assignments
    ? data.homework.filter((hw) => hw.class_id === student.class_id && hw.section_id === student.section_id)
    : [];

  const parentLinks = loadedTabs.parents
    ? data.studentParents.filter((sp) => sp.student_id === student.id)
    : [];

  const visibleRemarks = loadedTabs.remarks
    ? data.studentRemarks
        .filter((r) => r.student_id === student.id)
        .filter((r) => (r.is_confidential ? perms.canViewCounselling : true))
    : [];

  const enrollments = loadedTabs.history
    ? data.studentEnrollments.filter((e) => e.student_id === student.id)
    : [];

  const activityLogs = loadedTabs.account
    ? data.accountAuditLogs
        .filter((l) => l.entity_id === student.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
    : [];

  const tabs: Array<{ id: StudentProfileTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview', icon: User },
    { id: 'attendance', label: 'Attendance', icon: CalendarCheck },
    { id: 'academics', label: 'Academics', icon: Award },
    ...(canViewFees ? [{ id: 'fees' as const, label: 'Fees & Receipts', icon: CreditCard }] : []),
    { id: 'assignments', label: 'Assignments', icon: BookOpen },
    { id: 'parents', label: 'Parent Info', icon: Users },
    { id: 'remarks', label: 'Remarks', icon: MessageSquarePlus },
    { id: 'history', label: 'Academic History', icon: History },
    { id: 'account', label: 'Account Management', icon: ShieldCheck },
  ];

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateStudentProfile({
        studentId: student.id,
        patch: editDraft,
        actorId: user.id,
        actorName: user.fullName,
        actorEmail: user.email,
        actorRole: user.role,
        actorTeacherId: matchedTeacher?.id,
      });
      setEditing(false);
      notify('ok', 'Student profile updated and recorded in audit log.');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Unable to update student profile.');
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F6F1] text-[#1E242B]">
      <SeoHead
        title={`${student.full_name} — Student 360° | ${data.settings.school_name}`}
        description={`Centralized Student 360° profile for ${student.full_name}.`}
      />

      {/* Top Navigation Bar with Breadcrumbs */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#0F294A]/12 px-4 sm:px-6 lg:px-8 py-3 no-print">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate(backTarget)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#0F294A]/15 text-xs font-semibold text-[#0F294A] hover:bg-[#F7F6F1] cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{returnState?.returnLabel || 'Back'}</span>
            </button>
            <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-1.5 text-xs text-[#525B66] truncate">
              <Link to={fallbackBack} className="hover:text-[#0F294A]">
                Portal
              </Link>
              <ChevronRight className="w-3.5 h-3.5" />
              <span>Students</span>
              <ChevronRight className="w-3.5 h-3.5" />
              <span className="font-semibold text-[#0F294A] truncate">{student.full_name}</span>
            </nav>
          </div>
          {(perms.canEditPersonal || perms.canEditAcademic) && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F294A] text-white text-xs font-semibold hover:bg-[#1B4170] cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit Profile</span>
            </button>
          )}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {feedback && (
          <div
            role="status"
            className={`px-4 py-3 rounded-xl text-xs font-medium flex items-center justify-between ${
              feedback.type === 'ok'
                ? 'bg-[#0F294A] text-white'
                : 'bg-rose-50 border border-rose-200 text-rose-800'
            }`}
          >
            <span>{feedback.text}</span>
            <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Royal School Student Profile Header */}
        <section className="bg-[#091B33] text-white rounded-2xl p-6 border border-[#D4AD60]/25 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-6">
            <div className="flex items-center gap-5 min-w-0">
              <ProfileAvatar name={student.full_name} photoUrl={student.photo_url} size="lg" tone="gold" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="font-serif text-2xl sm:text-3xl font-bold text-white truncate">
                    {student.full_name}
                  </h1>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold ${
                      accountStatus === 'Active'
                        ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30'
                        : 'bg-amber-500/20 text-amber-200 border border-amber-400/30'
                    }`}
                  >
                    {accountStatus}
                  </span>
                </div>
                <p className="mt-1 text-xs font-mono text-[#D4AD60]">
                  Adm. {student.admission_number} · Roll #{student.roll_number} · {className} – Section{' '}
                  {sectionName} · Session {sessionName}
                </p>
                {classTeacherAssignment && (
                  <p className="mt-1.5 text-xs text-white/80">
                    Class Teacher:{' '}
                    <StaffProfileLink
                      kind="teacher"
                      id={classTeacherAssignment.teacher_id}
                      className="!text-[#D4AD60] hover:!text-white"
                    />
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-6 shrink-0">
              <div className="text-right">
                <p className="text-[11px] uppercase tracking-wider text-white/65">Attendance</p>
                <p className="font-mono text-2xl font-bold text-white">{attendancePct}%</p>
              </div>
              {canViewFees && (
                <div className="text-right border-l border-white/15 pl-6">
                  <p className="text-[11px] uppercase tracking-wider text-white/65">Fee Balance</p>
                  <p
                    className={`font-mono text-2xl font-bold ${
                      data.studentFeeAssignments
                        .filter((fa) => fa.student_id === student.id)
                        .reduce((s, fa) => s + getAssignmentRemaining(fa), 0) > 0
                        ? 'text-amber-300'
                        : 'text-emerald-300'
                    }`}
                  >
                    {formatINR(
                      data.studentFeeAssignments
                        .filter((fa) => fa.student_id === student.id)
                        .reduce((s, fa) => s + getAssignmentRemaining(fa), 0)
                    )}
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Tabs */}
        <div className="flex gap-1.5 overflow-x-auto pb-1 border-b border-[#0F294A]/12 no-print">
          {tabs.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => switchTab(t.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-t-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0F294A] text-white'
                    : 'text-[#525B66] hover:bg-white hover:text-[#0F294A]'
                }`}
              >
                <t.icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB CONTENT */}
        {activeTab === 'overview' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 text-xs">
            <div className="lg:col-span-2 bg-white border border-[#0F294A]/12 rounded-2xl p-6 space-y-4">
              <h2 className="font-serif text-lg font-semibold text-[#0F294A]">Personal Details</h2>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <dt className="text-[#525B66]">Admission Number</dt>
                  <dd className="font-mono font-semibold text-[#0F294A] mt-0.5">{student.admission_number}</dd>
                </div>
                <div>
                  <dt className="text-[#525B66]">Roll Number</dt>
                  <dd className="font-mono font-semibold text-[#0F294A] mt-0.5">{student.roll_number}</dd>
                </div>
                <div>
                  <dt className="text-[#525B66]">Date of Birth</dt>
                  <dd className="font-mono mt-0.5">{perms.canEditSensitive ? student.date_of_birth : 'Restricted'}</dd>
                </div>
                <div>
                  <dt className="text-[#525B66]">Gender / Blood Group</dt>
                  <dd className="mt-0.5">
                    {student.gender} · {perms.canEditSensitive ? student.blood_group || '—' : 'Restricted'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#525B66]">Class &amp; Section</dt>
                  <dd className="font-semibold mt-0.5">{className} – Section {sectionName}</dd>
                </div>
                <div>
                  <dt className="text-[#525B66]">Academic Session</dt>
                  <dd className="font-mono mt-0.5">{sessionName}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-[#525B66]">Residential Address</dt>
                  <dd className="mt-0.5 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#B68F43]" />
                    <span>{student.address || '—'}</span>
                  </dd>
                </div>
              </dl>
            </div>

            <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 space-y-4">
              <h2 className="font-serif text-lg font-semibold text-[#0F294A]">Contact Summary</h2>
              <div className="space-y-3">
                <p className="flex items-center gap-2">
                  <Phone className="w-3.5 h-3.5 text-[#B68F43]" />
                  <span className="font-mono">{student.phone || '—'}</span>
                </p>
                <p className="flex items-center gap-2">
                  <Mail className="w-3.5 h-3.5 text-[#B68F43]" />
                  <span className="font-mono truncate">{student.email || '—'}</span>
                </p>
                <div className="pt-3 border-t border-[#0F294A]/10 space-y-1 text-[#525B66]">
                  <p>Primary Guardian: <strong className="text-[#0F294A]">{student.guardian_name}</strong></p>
                  <p>Created by: {student.created_by_name || 'School Administration'}</p>
                  <p className="font-mono text-[11px]">
                    Updated: {student.updated_at ? new Date(student.updated_at).toLocaleDateString('en-IN') : '—'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'attendance' && (
          <div className="space-y-6 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-4">
                <p className="text-[#525B66]">Attendance %</p>
                <p className="font-mono text-2xl font-bold text-[#0F294A] mt-1">{attendancePct}%</p>
              </div>
              <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-4">
                <p className="text-[#525B66]">Present</p>
                <p className="font-mono text-2xl font-bold text-emerald-700 mt-1">{presentCount}</p>
              </div>
              <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-4">
                <p className="text-[#525B66]">Late</p>
                <p className="font-mono text-2xl font-bold text-amber-700 mt-1">{lateCount}</p>
              </div>
              <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-4">
                <p className="text-[#525B66]">Absent</p>
                <p className="font-mono text-2xl font-bold text-rose-700 mt-1">{absentCount}</p>
              </div>
            </div>

            {monthlyAttendance.length > 0 && (
              <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3">
                <h3 className="font-serif text-lg font-semibold text-[#0F294A]">Monthly Summary</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {monthlyAttendance.map((m) => (
                    <div key={m.month} className="p-3 rounded-xl bg-[#F7F6F1] flex items-center justify-between">
                      <div>
                        <p className="font-mono font-bold text-[#0F294A]">{m.month}</p>
                        <p className="text-[#525B66]">P:{m.present} · L:{m.late} · A:{m.absent}</p>
                      </div>
                      <span className="font-mono font-bold text-[#0F294A]">
                        {Math.round(((m.present + m.late) / Math.max(1, m.total)) * 100)}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="bg-white border border-[#0F294A]/12 rounded-2xl overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F7F6F1] border-b border-[#0F294A]/12 text-[#525B66]">
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Marked By</th>
                    <th className="py-2.5 px-4">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0F294A]/10">
                  {attendanceRows.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 px-4 text-center text-[#525B66]">
                        No attendance records logged yet.
                      </td>
                    </tr>
                  ) : (
                    attendanceRows.map((row) => (
                      <tr key={row.id}>
                        <td className="py-2.5 px-4 font-mono">{row.date}</td>
                        <td className="py-2.5 px-4 font-semibold text-[#0F294A]">{row.status}</td>
                        <td className="py-2.5 px-4">
                          {row.marked_by_teacher_id ? (
                            <StaffProfileLink kind="teacher" id={row.marked_by_teacher_id} />
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-[#525B66]">{row.remarks || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'academics' && (
          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-serif text-lg font-semibold text-[#0F294A]">
                Examination Marks &amp; Report Card History
              </h2>
              {avgMarksPct !== null && (
                <span className="font-mono font-bold text-[#0F294A] bg-[#F7F6F1] px-3 py-1 rounded-full">
                  Overall Average: {avgMarksPct}%
                </span>
              )}
            </div>
            {studentMarks.length === 0 ? (
              <p className="text-[#525B66]">No examination marks recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F7F6F1] border-b border-[#0F294A]/12 text-[#525B66]">
                      <th className="py-2.5 px-3">Examination</th>
                      <th className="py-2.5 px-3">Subject</th>
                      <th className="py-2.5 px-3 text-right">Score</th>
                      <th className="py-2.5 px-3">Grade</th>
                      <th className="py-2.5 px-3">Teacher Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#0F294A]/10">
                    {studentMarks.map((m) => {
                      const exam = data.examinations.find((ex) => ex.id === m.examination_id);
                      const sub = data.subjects.find((sb) => sb.id === m.subject_id);
                      const pct = m.max_marks > 0 ? (m.marks_obtained / m.max_marks) * 100 : 0;
                      const computedGrade =
                        pct >= 91 ? 'A1' : pct >= 81 ? 'A2' : pct >= 71 ? 'B1' : pct >= 61 ? 'B2' : pct >= 51 ? 'C1' : pct >= 41 ? 'C2' : pct >= 33 ? 'D' : 'E';
                      return (
                        <tr key={m.id}>
                          <td className="py-2.5 px-3 font-semibold text-[#0F294A]">{exam?.name || m.examination_id}</td>
                          <td className="py-2.5 px-3">{sub?.name || m.subject_id}</td>
                          <td className="py-2.5 px-3 font-mono text-right">
                            {m.marks_obtained} / {m.max_marks}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-bold">{computedGrade}</td>
                          <td className="py-2.5 px-3 text-[#525B66]">{m.remarks || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === 'fees' && canViewFees && (
          <div className="space-y-6 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5">
                <p className="text-[#525B66]">Total Applicable Fees</p>
                <p className="font-mono text-2xl font-bold text-[#0F294A] mt-1">{formatINR(totalFeeApplicable)}</p>
              </div>
              <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5">
                <p className="text-[#525B66]">Total Paid</p>
                <p className="font-mono text-2xl font-bold text-emerald-700 mt-1">{formatINR(totalFeePaid)}</p>
              </div>
              <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5">
                <p className="text-[#525B66]">Outstanding</p>
                <p className="font-mono text-2xl font-bold text-rose-700 mt-1">{formatINR(totalFeeDue)}</p>
              </div>
            </div>

            <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-serif text-lg font-semibold text-[#0F294A]">
                  Immutable Transaction History &amp; Locked Receipts ({studentReceipts.length})
                </h3>
                <span className="inline-flex items-center gap-1 text-[11px] text-[#525B66]">
                  <Lock className="w-3.5 h-3.5 text-[#B68F43]" />
                  Confirmed records are read-only
                </span>
              </div>
              {studentReceipts.length === 0 ? (
                <p className="text-[#525B66]">No confirmed fee receipts recorded yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#F7F6F1] border-b border-[#0F294A]/12 text-[#525B66]">
                        <th className="py-2.5 px-3">Receipt No.</th>
                        <th className="py-2.5 px-3">Date</th>
                        <th className="py-2.5 px-3">Method &amp; Ref</th>
                        <th className="py-2.5 px-3 text-right">Amount</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#0F294A]/10">
                      {studentReceipts.map((rc) => (
                        <tr key={rc.id}>
                          <td className="py-2.5 px-3 font-mono font-semibold text-[#0F294A]">{rc.receipt_number}</td>
                          <td className="py-2.5 px-3 font-mono">{rc.payment_date}</td>
                          <td className="py-2.5 px-3">{rc.payment_method} {rc.transaction_ref ? `· ${rc.transaction_ref}` : ''}</td>
                          <td className="py-2.5 px-3 font-mono text-right text-emerald-700 font-semibold">{formatINR(rc.total_paid)}</td>
                          <td className="py-2.5 px-3 inline-flex items-center gap-1">
                            <Lock className="w-3 h-3 text-[#B68F43]" />
                            {rc.status}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedReceipt(rc)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#0F294A]/20 font-semibold text-[#0F294A] hover:bg-[#F7F6F1] cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              Receipt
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

        {activeTab === 'assignments' && (
          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 space-y-3 text-xs">
            <h2 className="font-serif text-lg font-semibold text-[#0F294A]">
              Assignments &amp; Homework Submissions ({studentHomework.length})
            </h2>
            {studentHomework.length === 0 ? (
              <p className="text-[#525B66]">No assignments published for this class section yet.</p>
            ) : (
              studentHomework.map((hw) => {
                const sub = data.homeworkSubmissions.find(
                  (s) => s.homework_id === hw.id && s.student_id === student.id
                );
                const subjectName = data.subjects.find((sb) => sb.id === hw.subject_id)?.name || '';
                return (
                  <div key={hw.id} className="p-4 rounded-xl bg-[#F7F6F1] flex flex-wrap justify-between gap-3">
                    <div>
                      <p className="text-[11px] uppercase tracking-wider text-[#B68F43] font-semibold">
                        {subjectName} · Assigned by <StaffProfileLink kind="teacher" id={hw.teacher_id} />
                      </p>
                      <p className="font-semibold text-[#0F294A] mt-0.5">{hw.title}</p>
                      <p className="text-[#525B66] mt-0.5">Due: {hw.due_date}</p>
                    </div>
                    <div className="text-right">
                      <span
                        className={`px-2.5 py-0.5 rounded-full font-mono text-[11px] font-bold ${
                          sub?.status === 'Graded'
                            ? 'bg-emerald-100 text-emerald-800'
                            : sub
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {sub ? sub.status : 'Pending'}
                      </span>
                      {sub?.marks_obtained !== null && sub?.marks_obtained !== undefined && (
                        <p className="font-mono font-bold text-[#0F294A] mt-1">
                          {sub.marks_obtained} / {sub.max_marks}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {activeTab === 'parents' && (
          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 space-y-4 text-xs">
            <h2 className="font-serif text-lg font-semibold text-[#0F294A]">
              Parent &amp; Guardian Information
            </h2>
            <div className="p-4 rounded-xl bg-[#F7F6F1] grid sm:grid-cols-2 gap-3">
              <div>
                <p className="text-[#525B66]">Primary Guardian on Record</p>
                <p className="font-semibold text-[#0F294A] mt-0.5">{student.guardian_name}</p>
              </div>
              <div>
                <p className="text-[#525B66]">Authorized Contact Number</p>
                <p className="font-mono mt-0.5">{student.phone || '—'}</p>
              </div>
            </div>
            {parentLinks.length > 0 && (
              <div className="space-y-3">
                {parentLinks.map((pl) => {
                  const par = data.parents.find((p) => p.id === pl.parent_id);
                  if (!par) return null;
                  return (
                    <div key={pl.id} className="p-4 rounded-xl border border-[#0F294A]/12 grid sm:grid-cols-3 gap-3">
                      <div>
                        <p className="text-[#525B66]">{pl.relationship}</p>
                        <p className="font-semibold text-[#0F294A]">{par.full_name}</p>
                      </div>
                      <div>
                        <p className="text-[#525B66]">Phone</p>
                        <p className="font-mono">{par.phone}</p>
                      </div>
                      <div>
                        <p className="text-[#525B66]">Email</p>
                        <p className="font-mono truncate">{perms.canEditSensitive ? par.email : 'Authorized admin only'}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'remarks' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 text-xs">
            {canAddRemark && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!remarkTitle.trim() || !remarkDesc.trim()) return;
                  await addStudentRemark({
                    studentId: student.id,
                    category: remarkCat,
                    severity: remarkSeverity,
                    title: remarkTitle.trim(),
                    description: remarkDesc.trim(),
                    isConfidential: remarkCat === 'Counselling',
                    actorId: user.id,
                    actorName: user.fullName,
                    actorEmail: user.email,
                    actorRole: user.role,
                  });
                  setRemarkTitle('');
                  setRemarkDesc('');
                  notify('ok', 'Remark saved to student record.');
                }}
                className="lg:col-span-5 bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3"
              >
                <h3 className="font-serif text-lg font-semibold text-[#0F294A]">Add Observation / Remark</h3>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={remarkCat}
                    onChange={(e) => setRemarkCat(e.target.value as StudentBehaviourRemark['category'])}
                    className="px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
                  >
                    <option value="Observation">Observation</option>
                    <option value="Award">Achievement / Award</option>
                    <option value="Disciplinary">Disciplinary</option>
                    {perms.canViewCounselling && <option value="Counselling">Counselling (Restricted)</option>}
                  </select>
                  <select
                    value={remarkSeverity}
                    onChange={(e) => setRemarkSeverity(e.target.value as StudentBehaviourRemark['severity'])}
                    className="px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
                  >
                    <option value="Positive">Positive</option>
                    <option value="Neutral">Neutral</option>
                    <option value="Attention">Attention</option>
                  </select>
                </div>
                <input
                  type="text"
                  required
                  placeholder="Title *"
                  value={remarkTitle}
                  onChange={(e) => setRemarkTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20"
                />
                <textarea
                  rows={3}
                  required
                  placeholder="Observation details *"
                  value={remarkDesc}
                  onChange={(e) => setRemarkDesc(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20"
                />
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-lg bg-[#0F294A] text-white font-semibold cursor-pointer"
                >
                  Record Remark
                </button>
              </form>
            )}

            <div className={`${canAddRemark ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-3`}>
              {visibleRemarks.length === 0 ? (
                <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 text-[#525B66]">
                  No remarks recorded yet.
                </div>
              ) : (
                visibleRemarks.map((rem) => (
                  <div key={rem.id} className="bg-white border border-[#0F294A]/12 rounded-2xl p-4 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#0F294A]">{rem.title}</span>
                      <span className="text-[11px] font-mono text-[#B68F43]">
                        {rem.category}{rem.is_confidential ? ' · RESTRICTED' : ''}
                      </span>
                    </div>
                    <p className="text-[#1E242B]">{rem.description}</p>
                    <p className="text-[11px] text-[#525B66]">
                      Recorded by {rem.recorded_by_name} · {new Date(rem.recorded_at).toLocaleDateString('en-IN')}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {activeTab === 'history' && (
          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 space-y-4 text-xs">
            <h2 className="font-serif text-lg font-semibold text-[#0F294A]">
              Academic Enrollment, Promotions &amp; Transfers
            </h2>
            {enrollments.length === 0 ? (
              <p className="text-[#525B66]">Current placement: {className} – Section {sectionName} ({sessionName}).</p>
            ) : (
              <div className="space-y-3">
                {enrollments.map((en) => {
                  const eCls = data.classes.find((c) => c.id === en.class_id)?.name || en.class_id;
                  const eSec = data.sections.find((s) => s.id === en.section_id)?.name || en.section_id;
                  const eSess = data.academicSessions.find((s) => s.id === en.academic_session_id)?.name || en.academic_session_id;
                  return (
                    <div key={en.id} className="p-4 rounded-xl bg-[#F7F6F1] flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-[#0F294A]">{eCls} – Section {eSec} ({eSess})</p>
                        <p className="text-[#525B66]">Roll #{en.roll_number} · Status: {en.status}</p>
                      </div>
                      <span className="font-mono text-[#525B66]">{(en.effective_from || en.created_at).slice(0, 10)}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'account' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
            <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 space-y-4">
              <h2 className="font-serif text-lg font-semibold text-[#0F294A]">Account Status &amp; Controls</h2>
              <dl className="space-y-2">
                <div className="flex justify-between py-1.5 border-b border-[#0F294A]/8">
                  <dt className="text-[#525B66]">Status</dt>
                  <dd className="font-semibold text-[#0F294A]">{accountStatus}</dd>
                </div>
                <div className="flex justify-between py-1.5 border-b border-[#0F294A]/8">
                  <dt className="text-[#525B66]">Created By</dt>
                  <dd>{student.created_by_name || 'School Administration'}</dd>
                </div>
                <div className="flex justify-between py-1.5 border-b border-[#0F294A]/8">
                  <dt className="text-[#525B66]">Created At</dt>
                  <dd className="font-mono">{student.created_at.slice(0, 10)}</dd>
                </div>
              </dl>
              <div className="flex flex-wrap gap-2 pt-2">
                {perms.canResetPassword && (
                  <button
                    type="button"
                    onClick={async () => {
                      await initiatePasswordReset({
                        targetRole: 'student',
                        targetId: student.id,
                        targetEmail: student.email,
                        targetName: student.full_name,
                        actorId: user.id,
                        actorName: user.fullName,
                        actorEmail: user.email,
                        actorRole: user.role,
                      });
                      notify('ok', `Password reset workflow initiated for ${student.full_name}.`);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#0F294A]/20 font-semibold text-[#0F294A] hover:bg-[#F7F6F1] cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Initiate Password Reset
                  </button>
                )}
                {perms.canToggleStatus && (
                  <button
                    type="button"
                    onClick={async () => {
                      const next = accountStatus === 'Active' ? 'Suspended' : 'Active';
                      await updateAccountStatus({
                        entityKind: 'student',
                        entityId: student.id,
                        status: next,
                        reason: `Updated from Student 360° profile by ${user.fullName}.`,
                        actorId: user.id,
                        actorName: user.fullName,
                        actorEmail: user.email,
                        actorRole: user.role,
                      });
                      notify('ok', `Account status updated to ${next}.`);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer"
                  >
                    <UserMinus className="w-3.5 h-3.5" />
                    {accountStatus === 'Active' ? 'Suspend Account' : 'Activate Account'}
                  </button>
                )}
              </div>
            </div>

            <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 space-y-3">
              <h2 className="font-serif text-lg font-semibold text-[#0F294A]">Account Activity &amp; Audit Log</h2>
              {activityLogs.length === 0 ? (
                <p className="text-[#525B66]">No profile change events recorded yet.</p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {activityLogs.map((log) => (
                    <div key={log.id} className="p-3 rounded-xl bg-[#F7F6F1] space-y-0.5">
                      <p className="font-semibold text-[#0F294A]">{log.action}</p>
                      <p className="text-[#525B66]">{log.reason || log.new_value}</p>
                      <p className="font-mono text-[10px] text-[#525B66]">
                        {log.actor_name} ({log.actor_role}) · {new Date(log.created_at).toLocaleString('en-IN')}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Edit Student Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 bg-[#091B33]/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditing(false)}
        >
          <form
            onSubmit={handleSaveProfile}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-white rounded-2xl p-6 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-lg font-bold text-[#0F294A]">Edit Permitted Student Fields</h3>
              <button type="button" onClick={() => setEditing(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              {perms.canEditSensitive && (
                <input
                  type="text"
                  value={editDraft.full_name}
                  onChange={(e) => setEditDraft({ ...editDraft, full_name: e.target.value })}
                  placeholder="Full Name"
                  className="px-3 py-2 rounded-lg border border-[#0F294A]/20"
                />
              )}
              <input
                type="text"
                value={editDraft.roll_number}
                onChange={(e) => setEditDraft({ ...editDraft, roll_number: e.target.value })}
                placeholder="Roll Number"
                className="px-3 py-2 rounded-lg border border-[#0F294A]/20"
              />
              <input
                type="text"
                value={editDraft.phone}
                onChange={(e) => setEditDraft({ ...editDraft, phone: e.target.value })}
                placeholder="Contact Number"
                className="px-3 py-2 rounded-lg border border-[#0F294A]/20"
              />
              {perms.canEditSensitive && (
                <input
                  type="email"
                  value={editDraft.email}
                  onChange={(e) => setEditDraft({ ...editDraft, email: e.target.value })}
                  placeholder="Email"
                  className="px-3 py-2 rounded-lg border border-[#0F294A]/20"
                />
              )}
              {perms.canEditSensitive && (
                <input
                  type="text"
                  value={editDraft.guardian_name}
                  onChange={(e) => setEditDraft({ ...editDraft, guardian_name: e.target.value })}
                  placeholder="Guardian Name"
                  className="px-3 py-2 rounded-lg border border-[#0F294A]/20"
                />
              )}
              <input
                type="text"
                value={editDraft.address}
                onChange={(e) => setEditDraft({ ...editDraft, address: e.target.value })}
                placeholder="Address"
                className="px-3 py-2 rounded-lg border border-[#0F294A]/20 sm:col-span-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-4 py-2 rounded-lg border border-[#0F294A]/20 font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#0F294A] text-white font-semibold cursor-pointer"
              >
                Save &amp; Log Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {selectedReceipt && (
        <ReceiptDocumentModal
          receipt={selectedReceipt}
          onClose={() => setSelectedReceipt(null)}
          onNotify={(msg) => notify('ok', msg)}
        />
      )}
    </div>
  );
};
