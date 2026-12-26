import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  ChevronRight,
  Clock,
  Edit3,
  FileText,
  History,
  KeyRound,
  Lock,
  Mail,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  User,
  UserMinus,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { ProfileAvatar, type ProfileReturnState } from '../../components/erp/ProfileLink';
import { SeoHead } from '../../components/SeoHead';
import { getPortalPathForRole, useAuth } from '../../context/AuthContext';
import { useSchoolData } from '../../context/SchoolDataContext';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { formatINR } from '../../services/accountingEngine';
import {
  canApproveLeaveForStaff,
  canEditEmployeeProfile,
  canManageClassesAndSessions,
  canManageEmployeeDocuments,
  canResetPasswordFor,
  canViewEmployeeConfidentialRemarks,
  canViewEmployeePayroll,
  canViewEmployeeProfile,
} from '../../services/rbacEngine';
import type { EmployeeRecord, EmployeeRemarkRecord, TeacherRecord, UserRole } from '../../types/school';

type EmployeeProfileTab =
  | 'personal'
  | 'responsibilities'
  | 'attendance'
  | 'leaves'
  | 'performance'
  | 'documents'
  | 'payroll'
  | 'account';

export const EmployeeProfilePage: React.FC<{ kind: 'teacher' | 'staff' }> = ({ kind }) => {
  const params = useParams<{ teacherId?: string; staffId?: string }>();
  const targetId = kind === 'teacher' ? params.teacherId || '' : params.staffId || '';
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const {
    data,
    updateTeacherProfile,
    updateEmployeeProfile,
    upsertTeacherAssignment,
    removeTeacherAssignment,
    reviewLeaveApplication,
    addEmployeeRemark,
    updateAccountStatus,
    initiatePasswordReset,
    verifyOrRejectDocument,
  } = useSchoolData();

  const returnState = (location.state as ProfileReturnState | null) || null;
  const fallbackBack = user ? getPortalPathForRole(user.role) : '/';
  const backTarget = returnState?.returnTo || fallbackBack;

  const [activeTab, setActiveTab] = useState<EmployeeProfileTab>('personal');
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [remoteTeacher, setRemoteTeacher] = useState<TeacherRecord | null>(null);
  const [remoteEmployee, setRemoteEmployee] = useState<EmployeeRecord | null>(null);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [editing, setEditing] = useState(false);

  // Lazy tab-visit tracking for on-demand rendering
  const [loadedTabs, setLoadedTabs] = useState<Record<EmployeeProfileTab, boolean>>({
    personal: true,
    responsibilities: false,
    attendance: false,
    leaves: false,
    performance: false,
    documents: false,
    payroll: false,
    account: false,
  });

  const switchTab = (next: EmployeeProfileTab) => {
    setActiveTab(next);
    setLoadedTabs((prev) => (prev[next] ? prev : { ...prev, [next]: true }));
  };

  useEffect(() => {
    if (!targetId || !isSupabaseConfigured || !supabase) return;
    let cancelled = false;
    setLoadingRemote(true);
    setRemoteError(null);
    const table = kind === 'teacher' ? 'teachers' : 'employees';
    const sb = supabase;
    void (async () => {
      try {
        const { data: row, error } = await sb.from(table).select('*').eq('id', targetId).maybeSingle();
        if (cancelled) return;
        if (error) setRemoteError(error.message);
        else if (row) {
          if (kind === 'teacher') setRemoteTeacher(row as TeacherRecord);
          else setRemoteEmployee(row as EmployeeRecord);
        }
      } finally {
        if (!cancelled) setLoadingRemote(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [kind, targetId]);

  const teacher = useMemo(
    () => (kind === 'teacher' ? remoteTeacher || data.teachers.find((t) => t.id === targetId) || null : null),
    [kind, remoteTeacher, data.teachers, targetId]
  );
  const employee = useMemo(
    () => (kind === 'staff' ? remoteEmployee || data.employees.find((e) => e.id === targetId) || null : null),
    [kind, remoteEmployee, data.employees, targetId]
  );

  const record = kind === 'teacher' ? teacher : employee;
  const targetRole: UserRole =
    kind === 'teacher' ? 'teacher' : employee?.role_override || 'employee';

  // Edit form draft
  const [draft, setDraft] = useState({
    full_name: '',
    email: '',
    phone: '',
    designation: '',
    department: '',
    department_id: '',
    qualification: '',
    experience_years: 0,
    join_date: '',
    is_class_teacher: false,
  });

  // New teaching assignment draft
  const [newAssign, setNewAssign] = useState({
    class_id: data.classes[0]?.id || '',
    section_id: data.sections[0]?.id || '',
    subject_id: data.subjects[0]?.id || '',
    is_class_teacher: false,
  });

  // Remark form draft
  const [remarkForm, setRemarkForm] = useState({
    category: 'Performance Review' as EmployeeRemarkRecord['category'],
    severity: 'Positive' as EmployeeRemarkRecord['severity'],
    title: '',
    description: '',
    is_confidential: false,
  });

  useEffect(() => {
    if (teacher) {
      setDraft({
        full_name: teacher.full_name,
        email: teacher.email,
        phone: teacher.phone,
        designation: teacher.designation,
        department: teacher.department || '',
        department_id: '',
        qualification: teacher.qualification || '',
        experience_years: teacher.experience_years || 0,
        join_date: teacher.joining_date || '',
        is_class_teacher: Boolean(teacher.is_class_teacher),
      });
    } else if (employee) {
      setDraft({
        full_name: employee.full_name,
        email: employee.email,
        phone: employee.phone,
        designation: employee.designation,
        department: '',
        department_id: employee.department_id,
        qualification: employee.qualification || '',
        experience_years: employee.experience_years || 0,
        join_date: employee.join_date || '',
        is_class_teacher: false,
      });
    }
  }, [teacher, employee]);

  const notify = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 4000);
  };

  if (loadingRemote && !record) {
    return (
      <div className="min-h-screen bg-[#F7F6F1] flex items-center justify-center p-6">
        <div className="bg-white border border-[#0F294A]/12 rounded-2xl px-8 py-6 text-center space-y-2 shadow-sm">
          <div className="w-7 h-7 border-2 border-[#0F294A] border-t-[#D4AD60] rounded-full animate-spin mx-auto" />
          <p className="text-sm font-semibold text-[#0F294A]">Loading Employee 360° Profile…</p>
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
          <Link to="/login" className="inline-flex px-4 py-2 rounded-lg bg-[#0F294A] text-white text-xs font-semibold">
            Sign In
          </Link>
        </div>
      </div>
    );
  }

  if (!record) {
    return (
      <div className="min-h-screen bg-[#F7F6F1] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-[#0F294A]/12 rounded-2xl p-6 text-center space-y-3">
          <ShieldAlert className="w-8 h-8 text-amber-700 mx-auto" />
          <h1 className="font-serif text-xl font-bold text-[#0F294A]">Profile Not Found</h1>
          <p className="text-xs text-[#525B66]">
            {remoteError || `No ${kind} profile exists for ID "${targetId}".`}
          </p>
          <button
            type="button"
            onClick={() => navigate(backTarget)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F294A] text-white text-xs font-semibold cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Return
          </button>
        </div>
      </div>
    );
  }

  const allowedToView = canViewEmployeeProfile({
    actorRole: user.role,
    actorLinkedEntityId: user.linkedEntityId,
    targetKind: kind,
    targetId,
    targetRole,
  });

  if (!allowedToView) {
    return (
      <div className="min-h-screen bg-[#F7F6F1] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-rose-200 rounded-2xl p-6 text-center space-y-3 shadow-sm">
          <ShieldAlert className="w-9 h-9 text-rose-700 mx-auto" />
          <h1 className="font-serif text-xl font-bold text-[#0F294A]">Access Restricted</h1>
          <p className="text-xs text-[#525B66]">
            You do not have permission to view this employee profile under the school&apos;s access hierarchy.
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

  const canEdit = canEditEmployeeProfile({
    actorRole: user.role,
    actorLinkedEntityId: user.linkedEntityId,
    targetKind: kind,
    targetId,
    targetRole,
  });
  const canViewPayroll = canViewEmployeePayroll({
    actorRole: user.role,
    actorLinkedEntityId: user.linkedEntityId,
    targetId,
  });
  const canSeeConfidential = canViewEmployeeConfidentialRemarks(user.role);
  const canManageDocs = canManageEmployeeDocuments({
    actorRole: user.role,
    actorLinkedEntityId: user.linkedEntityId,
    targetId,
    targetRole,
  });
  const canApproveLeave = canApproveLeaveForStaff({ actorRole: user.role, targetRole });
  const canAssignClasses = canManageClassesAndSessions(user.role) && kind === 'teacher';
  const canResetPwd = canResetPasswordFor(user.role, targetRole);

  const empCode = teacher ? teacher.employee_id : employee?.employee_code || '';
  const deptLabel = teacher
    ? teacher.department || 'Academic Faculty'
    : data.departments.find((d) => d.id === employee?.department_id)?.name || 'Operations';
  const accountStatus = record.account_status || (record.is_active ? 'Active' : 'Inactive');

  const myAssignments = loadedTabs.responsibilities && teacher
    ? data.teacherAssignments.filter((ta) => ta.teacher_id === teacher.id)
    : [];
  const myTimetable = loadedTabs.responsibilities && teacher
    ? data.timetable.filter((tt) => tt.teacher_id === teacher.id)
    : [];
  const myTasks = (loadedTabs.responsibilities || loadedTabs.performance) && employee
    ? data.employeeTasks.filter((t) => t.assigned_to_employee_id === employee.id)
    : [];

  const empAttendance = loadedTabs.attendance
    ? data.employeeAttendance
        .filter((a) => a.employee_id === targetId)
        .sort((a, b) => b.date.localeCompare(a.date))
    : [];
  const attPresent = empAttendance.filter((a) => a.status === 'Present' || a.status === 'Half-Day').length;
  const attLate = empAttendance.filter((a) => a.status === 'Late').length;
  const attAbsent = empAttendance.filter((a) => a.status === 'Absent').length;
  const attPct =
    empAttendance.length > 0
      ? Math.round(((attPresent + attLate) / empAttendance.length) * 1000) / 10
      : 100;

  const empLeaves = loadedTabs.leaves
    ? data.leaveApplications
        .filter((l) => l.applicant_id === targetId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
    : [];

  const empHistory = loadedTabs.performance
    ? data.employmentHistory
        .filter((h) => h.staff_id === targetId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
    : [];
  const empRemarks = loadedTabs.performance
    ? data.employeeRemarks
        .filter((r) => r.staff_id === targetId)
        .filter((r) => (r.is_confidential ? canSeeConfidential : true))
    : [];

  const empDocs = loadedTabs.documents
    ? data.managedDocuments.filter(
        (d) => d.owner_id === targetId && (d.owner_type === 'teacher' || d.owner_type === 'employee')
      )
    : [];

  const salaryStructure = loadedTabs.payroll && canViewPayroll
    ? data.salaryStructures.find((s) => s.staff_id === targetId) || null
    : null;
  const payrollRuns = loadedTabs.payroll && canViewPayroll
    ? data.payrollRuns
        .filter((p) => p.staff_id === targetId)
        .sort((a, b) => b.month_key.localeCompare(a.month_key))
    : [];

  const activityLogs = loadedTabs.account
    ? data.accountAuditLogs
        .filter((l) => l.entity_id === targetId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
    : [];

  const tabs: Array<{ id: EmployeeProfileTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'personal', label: 'Personal Information', icon: User },
    { id: 'responsibilities', label: kind === 'teacher' ? 'Academic Responsibilities' : 'Assigned Duties', icon: BookOpen },
    { id: 'attendance', label: 'Attendance', icon: CalendarCheck },
    { id: 'leaves', label: 'Leave Management', icon: Clock },
    { id: 'performance', label: 'Performance & History', icon: Award },
    { id: 'documents', label: 'Documents', icon: FileText },
    { id: 'payroll', label: 'Payroll', icon: Wallet },
    { id: 'account', label: 'Account Management', icon: ShieldCheck },
  ];

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (teacher) {
        await updateTeacherProfile({
          teacherId: teacher.id,
          patch: {
            full_name: draft.full_name,
            email: draft.email,
            phone: draft.phone,
            designation: draft.designation,
            department: draft.department,
            qualification: draft.qualification,
            experience_years: Number(draft.experience_years) || 0,
            joining_date: draft.join_date || null,
            is_class_teacher: draft.is_class_teacher,
          },
          actorId: user.id,
          actorName: user.fullName,
          actorEmail: user.email,
          actorRole: user.role,
        });
      } else if (employee) {
        await updateEmployeeProfile({
          employeeId: employee.id,
          patch: {
            full_name: draft.full_name,
            email: draft.email,
            phone: draft.phone,
            designation: draft.designation,
            department_id: draft.department_id,
            qualification: draft.qualification,
            experience_years: Number(draft.experience_years) || 0,
            join_date: draft.join_date,
          },
          actorId: user.id,
          actorName: user.fullName,
          actorEmail: user.email,
          actorRole: user.role,
        });
      }
      setEditing(false);
      notify('ok', 'Employee profile updated. Employment history & audit log recorded.');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Unable to save employee profile.');
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F6F1] text-[#1E242B]">
      <SeoHead
        title={`${record.full_name} — Employee 360° | ${data.settings.school_name}`}
        description={`Centralized Employee 360° profile for ${record.full_name}.`}
      />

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
              <Link to={fallbackBack} className="hover:text-[#0F294A]">Portal</Link>
              <ChevronRight className="w-3.5 h-3.5" />
              <span>{kind === 'teacher' ? 'Teachers' : 'Staff'}</span>
              <ChevronRight className="w-3.5 h-3.5" />
              <span className="font-semibold text-[#0F294A] truncate">{record.full_name}</span>
            </nav>
          </div>
          {canEdit && (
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

        {/* Header Card */}
        <section className="bg-[#091B33] text-white rounded-2xl p-6 border border-[#D4AD60]/25 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-6">
            <div className="flex items-center gap-5 min-w-0">
              <ProfileAvatar name={record.full_name} photoUrl={record.photo_url} size="lg" tone="gold" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="font-serif text-2xl sm:text-3xl font-bold text-white truncate">
                    {record.full_name}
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
                  {empCode} · {record.designation} · {deptLabel}
                </p>
                <p className="mt-1 text-xs text-white/75 capitalize">
                  Role: {targetRole.replace('_', ' ')}
                  {teacher?.is_class_teacher ? ' · Designated Class Teacher' : ''}
                </p>
              </div>
            </div>
            {employee && (
              <div className="flex items-center gap-5 text-right text-xs">
                <div>
                  <p className="text-white/60">Casual</p>
                  <p className="font-mono text-lg font-bold text-[#D4AD60]">{employee.leave_balance_casual}</p>
                </div>
                <div>
                  <p className="text-white/60">Sick</p>
                  <p className="font-mono text-lg font-bold text-[#D4AD60]">{employee.leave_balance_sick}</p>
                </div>
                <div>
                  <p className="text-white/60">Earned</p>
                  <p className="font-mono text-lg font-bold text-[#D4AD60]">{employee.leave_balance_earned}</p>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Tabs */}
        <div className="flex gap-1.5 overflow-x-auto pb-1 border-b border-[#0F294A]/12 no-print">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => switchTab(t.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-t-xl text-xs font-semibold whitespace-nowrap cursor-pointer ${
                activeTab === t.id
                  ? 'bg-[#0F294A] text-white'
                  : 'text-[#525B66] hover:bg-white hover:text-[#0F294A]'
              }`}
            >
              <t.icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {activeTab === 'personal' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 text-xs">
            <div className="lg:col-span-2 bg-white border border-[#0F294A]/12 rounded-2xl p-6 space-y-4">
              <h2 className="font-serif text-lg font-semibold text-[#0F294A]">Personal &amp; Employment Details</h2>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <dt className="text-[#525B66]">Employee ID</dt>
                  <dd className="font-mono font-semibold text-[#0F294A] mt-0.5">{empCode}</dd>
                </div>
                <div>
                  <dt className="text-[#525B66]">Designation</dt>
                  <dd className="font-semibold mt-0.5">{record.designation}</dd>
                </div>
                <div>
                  <dt className="text-[#525B66]">Department</dt>
                  <dd className="mt-0.5">{deptLabel}</dd>
                </div>
                <div>
                  <dt className="text-[#525B66]">Joining Date</dt>
                  <dd className="font-mono mt-0.5">{teacher ? teacher.joining_date || '—' : employee?.join_date || '—'}</dd>
                </div>
                <div>
                  <dt className="text-[#525B66]">Qualifications</dt>
                  <dd className="mt-0.5">{record.qualification || '—'}</dd>
                </div>
                <div>
                  <dt className="text-[#525B66]">Experience</dt>
                  <dd className="font-mono mt-0.5">{record.experience_years ? `${record.experience_years} yrs` : '—'}</dd>
                </div>
                <div>
                  <dt className="text-[#525B66]">Employment Status</dt>
                  <dd className="mt-0.5 font-semibold text-[#0F294A]">{accountStatus}</dd>
                </div>
                {employee && (
                  <div>
                    <dt className="text-[#525B66]">Employment Type</dt>
                    <dd className="mt-0.5">{employee.employment_type}</dd>
                  </div>
                )}
              </dl>
            </div>
            <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 space-y-3">
              <h2 className="font-serif text-lg font-semibold text-[#0F294A]">Contact Information</h2>
              <p className="flex items-center gap-2"><Phone className="w-3.5 h-3.5 text-[#B68F43]" /><span className="font-mono">{record.phone || '—'}</span></p>
              <p className="flex items-center gap-2"><Mail className="w-3.5 h-3.5 text-[#B68F43]" /><span className="font-mono truncate">{record.email || '—'}</span></p>
              {teacher && teacher.subjects.length > 0 && (
                <div className="pt-3 border-t border-[#0F294A]/10">
                  <p className="text-[#525B66] mb-1">Subjects Specialization</p>
                  <p className="font-semibold text-[#0F294A]">{teacher.subjects.join(', ')}</p>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'responsibilities' && (
          <div className="space-y-6 text-xs">
            {teacher && (
              <>
                <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 space-y-4">
                  <h2 className="font-serif text-lg font-semibold text-[#0F294A]">
                    Assigned Classes, Sections &amp; Subjects ({myAssignments.length})
                  </h2>
                  {myAssignments.length === 0 ? (
                    <p className="text-[#525B66]">No teaching allocations assigned yet.</p>
                  ) : (
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {myAssignments.map((a) => {
                        const cls = data.classes.find((c) => c.id === a.class_id)?.name || a.class_id;
                        const sec = data.sections.find((s) => s.id === a.section_id)?.name || a.section_id;
                        const sub = data.subjects.find((sb) => sb.id === a.subject_id)?.name || a.subject_id;
                        return (
                          <div key={a.id} className="p-4 rounded-xl bg-[#F7F6F1] flex items-start justify-between gap-2">
                            <div>
                              <p className="font-semibold text-[#0F294A]">{cls} – Section {sec}</p>
                              <p className="text-[#525B66]">{sub}</p>
                              {a.is_class_teacher && (
                                <p className="text-[11px] font-bold text-[#B68F43] mt-1">Class Teacher</p>
                              )}
                            </div>
                            {canAssignClasses && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await removeTeacherAssignment({
                                    assignmentId: a.id,
                                    actorId: user.id,
                                    actorName: user.fullName,
                                    actorEmail: user.email,
                                    actorRole: user.role,
                                  });
                                  notify('ok', 'Assignment removed and logged in employment history.');
                                }}
                                aria-label="Remove assignment"
                                className="p-1 text-rose-700 hover:bg-rose-50 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {canAssignClasses && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!newAssign.class_id || !newAssign.section_id || !newAssign.subject_id) return;
                        await upsertTeacherAssignment({
                          id: `ta-${Date.now()}`,
                          teacher_id: teacher.id,
                          class_id: newAssign.class_id,
                          section_id: newAssign.section_id,
                          subject_id: newAssign.subject_id,
                          is_class_teacher: newAssign.is_class_teacher,
                        });
                        notify('ok', 'New class/subject assignment saved.');
                      }}
                      className="pt-4 border-t border-[#0F294A]/10 flex flex-wrap items-end gap-2"
                    >
                      <select
                        value={newAssign.class_id}
                        onChange={(e) => setNewAssign({ ...newAssign, class_id: e.target.value })}
                        className="px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
                      >
                        {data.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                      <select
                        value={newAssign.section_id}
                        onChange={(e) => setNewAssign({ ...newAssign, section_id: e.target.value })}
                        className="px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
                      >
                        {data.sections
                          .filter((s) => !newAssign.class_id || s.class_id === newAssign.class_id)
                          .map((s) => <option key={s.id} value={s.id}>Section {s.name}</option>)}
                      </select>
                      <select
                        value={newAssign.subject_id}
                        onChange={(e) => setNewAssign({ ...newAssign, subject_id: e.target.value })}
                        className="px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
                      >
                        {data.subjects.map((sb) => <option key={sb.id} value={sb.id}>{sb.name}</option>)}
                      </select>
                      <label className="inline-flex items-center gap-1.5 px-2 py-2">
                        <input
                          type="checkbox"
                          checked={newAssign.is_class_teacher}
                          onChange={(e) => setNewAssign({ ...newAssign, is_class_teacher: e.target.checked })}
                        />
                        <span>Class Teacher</span>
                      </label>
                      <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F294A] text-white font-semibold cursor-pointer">
                        Assign
                      </button>
                    </form>
                  )}
                </div>

                <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 space-y-3">
                  <h3 className="font-serif text-lg font-semibold text-[#0F294A]">Weekly Teaching Timetable</h3>
                  {myTimetable.length === 0 ? (
                    <p className="text-[#525B66]">No timetable slots assigned yet.</p>
                  ) : (
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {myTimetable.map((slot) => (
                        <div key={slot.id} className="p-3 rounded-xl bg-[#F7F6F1]">
                          <p className="font-mono text-[#B68F43]">{slot.day_of_week} · {slot.time_range}</p>
                          <p className="font-semibold text-[#0F294A]">
                            {data.subjects.find((s) => s.id === slot.subject_id)?.name}
                          </p>
                          <p className="text-[#525B66]">
                            {data.classes.find((c) => c.id === slot.class_id)?.name} –{' '}
                            {data.sections.find((s) => s.id === slot.section_id)?.name} · {slot.room}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {employee && (
              <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 space-y-3">
                <h2 className="font-serif text-lg font-semibold text-[#0F294A]">
                  Assigned Duties &amp; Tasks ({myTasks.length})
                </h2>
                {myTasks.length === 0 ? (
                  <p className="text-[#525B66]">No active tasks assigned.</p>
                ) : (
                  myTasks.map((t) => (
                    <div key={t.id} className="p-4 rounded-xl bg-[#F7F6F1] flex flex-wrap justify-between gap-2">
                      <div>
                        <p className="font-semibold text-[#0F294A]">{t.title}</p>
                        <p className="text-[#525B66]">{t.description}</p>
                      </div>
                      <span className="font-mono font-bold text-[#0F294A]">{t.status}</span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'attendance' && (
          <div className="space-y-6 text-xs">
            <div className="grid grid-cols-3 gap-4">
              <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-4">
                <p className="text-[#525B66]">Attendance %</p>
                <p className="font-mono text-2xl font-bold text-[#0F294A] mt-1">{attPct}%</p>
              </div>
              <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-4">
                <p className="text-[#525B66]">Late Arrivals</p>
                <p className="font-mono text-2xl font-bold text-amber-700 mt-1">{attLate}</p>
              </div>
              <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-4">
                <p className="text-[#525B66]">Absences</p>
                <p className="font-mono text-2xl font-bold text-rose-700 mt-1">{attAbsent}</p>
              </div>
            </div>

            <div className="bg-white border border-[#0F294A]/12 rounded-2xl overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F7F6F1] border-b border-[#0F294A]/12 text-[#525B66]">
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4">Check-In</th>
                    <th className="py-2.5 px-4">Check-Out</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0F294A]/10">
                  {empAttendance.length === 0 ? (
                    <tr><td colSpan={5} className="py-6 px-4 text-center text-[#525B66]">No check-in/out records logged yet.</td></tr>
                  ) : (
                    empAttendance.map((a) => (
                      <tr key={a.id}>
                        <td className="py-2.5 px-4 font-mono">{a.date}</td>
                        <td className="py-2.5 px-4 font-mono">{a.check_in_time || '—'}</td>
                        <td className="py-2.5 px-4 font-mono">{a.check_out_time || '—'}</td>
                        <td className="py-2.5 px-4 font-semibold">{a.status}</td>
                        <td className="py-2.5 px-4 text-[#525B66]">{a.remarks || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'leaves' && (
          <div className="space-y-4 text-xs">
            <h2 className="font-serif text-lg font-semibold text-[#0F294A]">Leave Applications ({empLeaves.length})</h2>
            {empLeaves.length === 0 ? (
              <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 text-[#525B66]">No leave requests on file.</div>
            ) : (
              empLeaves.map((lv) => (
                <div key={lv.id} className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-[#0F294A]">
                      {lv.leave_type} Leave ({lv.days_count} day{lv.days_count > 1 ? 's' : ''})
                    </p>
                    <p className="font-mono text-[#525B66]">{lv.start_date} to {lv.end_date}</p>
                    <p className="text-[#1E242B] mt-1">{lv.reason}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-[#0F294A]">{lv.status.toUpperCase()}</span>
                    {lv.status === 'Pending' && canApproveLeave && (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            await reviewLeaveApplication({
                              leaveId: lv.id,
                              status: 'Approved',
                              reviewerNotes: `Approved via Employee 360° by ${user.fullName}.`,
                              reviewerName: user.fullName,
                              actorEmail: user.email,
                              actorRole: user.role,
                            });
                            notify('ok', 'Leave approved.');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-emerald-700 text-white font-semibold cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await reviewLeaveApplication({
                              leaveId: lv.id,
                              status: 'Rejected',
                              reviewerNotes: `Rejected via Employee 360° by ${user.fullName}.`,
                              reviewerName: user.fullName,
                              actorEmail: user.email,
                              actorRole: user.role,
                            });
                            notify('ok', 'Leave rejected.');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-rose-700 text-white font-semibold cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Reject
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'performance' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 text-xs">
            <div className="lg:col-span-7 space-y-4">
              <h2 className="font-serif text-lg font-semibold text-[#0F294A]">Reviews, Achievements &amp; Remarks</h2>
              {empRemarks.length === 0 ? (
                <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 text-[#525B66]">No remarks recorded.</div>
              ) : (
                empRemarks.map((r) => (
                  <div key={r.id} className="bg-white border border-[#0F294A]/12 rounded-2xl p-4 space-y-1">
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold text-[#0F294A]">{r.title}</span>
                      <span className="font-mono text-[11px] text-[#B68F43]">
                        {r.category}{r.is_confidential ? ' · CONFIDENTIAL' : ''}
                      </span>
                    </div>
                    <p className="text-[#1E242B]">{r.description}</p>
                    <p className="text-[11px] text-[#525B66]">
                      {r.recorded_by_name} · {new Date(r.created_at).toLocaleDateString('en-IN')}
                    </p>
                  </div>
                ))
              )}

              {canEdit && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!remarkForm.title.trim() || !remarkForm.description.trim()) return;
                    await addEmployeeRemark({
                      staffType: kind === 'teacher' ? 'teacher' : 'employee',
                      staffId: targetId,
                      category: remarkForm.category,
                      severity: remarkForm.severity,
                      title: remarkForm.title.trim(),
                      description: remarkForm.description.trim(),
                      isConfidential: remarkForm.is_confidential,
                      actorId: user.id,
                      actorName: user.fullName,
                      actorEmail: user.email,
                      actorRole: user.role,
                    });
                    setRemarkForm({ ...remarkForm, title: '', description: '' });
                    notify('ok', 'Performance remark recorded.');
                  }}
                  className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3"
                >
                  <h3 className="font-serif text-base font-semibold text-[#0F294A]">Add Administrative / Performance Remark</h3>
                  <div className="grid sm:grid-cols-2 gap-2">
                    <select
                      value={remarkForm.category}
                      onChange={(e) => setRemarkForm({ ...remarkForm, category: e.target.value as EmployeeRemarkRecord['category'] })}
                      className="px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
                    >
                      <option value="Performance Review">Performance Review</option>
                      <option value="Achievement">Achievement</option>
                      <option value="Administrative Remark">Administrative Remark</option>
                      <option value="Training">Training</option>
                      <option value="Warning">Warning</option>
                    </select>
                    <label className="inline-flex items-center gap-2 px-3 py-2">
                      <input
                        type="checkbox"
                        checked={remarkForm.is_confidential}
                        onChange={(e) => setRemarkForm({ ...remarkForm, is_confidential: e.target.checked })}
                      />
                      <span>Mark Confidential</span>
                    </label>
                  </div>
                  <input
                    type="text"
                    required
                    placeholder="Remark title *"
                    value={remarkForm.title}
                    onChange={(e) => setRemarkForm({ ...remarkForm, title: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20"
                  />
                  <textarea
                    rows={3}
                    required
                    placeholder="Details *"
                    value={remarkForm.description}
                    onChange={(e) => setRemarkForm({ ...remarkForm, description: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20"
                  />
                  <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F294A] text-white font-semibold cursor-pointer">
                    Save Remark
                  </button>
                </form>
              )}
            </div>

            <div className="lg:col-span-5 space-y-3">
              <h2 className="font-serif text-lg font-semibold text-[#0F294A] flex items-center gap-2">
                <History className="w-4 h-4 text-[#B68F43]" />
                Employment History Timeline
              </h2>
              {empHistory.length === 0 ? (
                <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 text-[#525B66]">
                  No historical changes recorded yet.
                </div>
              ) : (
                empHistory.map((h) => (
                  <div key={h.id} className="bg-white border border-[#0F294A]/12 rounded-2xl p-4 space-y-1">
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold text-[#0F294A]">{h.change_type}</span>
                      <span className="font-mono text-[#525B66]">{h.effective_date}</span>
                    </div>
                    <p className="text-[#1E242B]">
                      {h.previous_value ? `${h.previous_value} → ` : ''}{h.new_value}
                    </p>
                    <p className="text-[11px] text-[#525B66]">{h.notes} · By {h.recorded_by_name}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {activeTab === 'documents' && (
          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 space-y-4 text-xs">
            <h2 className="font-serif text-lg font-semibold text-[#0F294A]">
              Employment Documents ({empDocs.length})
            </h2>
            {empDocs.length === 0 ? (
              <p className="text-[#525B66]">No employment documents uploaded to the private vault yet.</p>
            ) : (
              <div className="space-y-3">
                {empDocs.map((doc) => (
                  <div key={doc.id} className="p-4 rounded-xl bg-[#F7F6F1] flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-[#0F294A]">{doc.title}</p>
                      <p className="font-mono text-[#525B66]">{doc.category} · {doc.file_name}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-[#0F294A]">
                        {doc.verification_status}
                      </span>
                      {canManageDocs && doc.verification_status === 'Pending Verification' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await verifyOrRejectDocument({
                              documentId: doc.id,
                              status: 'Verified',
                              notes: 'Verified via Employee 360°.',
                              actorName: user.fullName,
                              actorRole: user.role,
                            });
                            notify('ok', `Verified document: ${doc.title}`);
                          }}
                          className="px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold cursor-pointer"
                        >
                          Verify
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'payroll' && (
          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 space-y-4 text-xs">
            {!canViewPayroll ? (
              <div className="py-10 text-center space-y-2">
                <Lock className="w-8 h-8 text-[#B68F43] mx-auto" />
                <h3 className="font-serif text-lg font-bold text-[#0F294A]">Confidential Payroll Restricted</h3>
                <p className="text-[#525B66] max-w-md mx-auto">
                  Salary structures, payslips, and bank details are restricted strictly to Payroll/Accountant,
                  Super Admin, and the individual employee. General profile access does not grant payroll visibility.
                </p>
              </div>
            ) : (
              <>
                <h2 className="font-serif text-lg font-semibold text-[#0F294A]">Salary Structure &amp; Payslips</h2>
                {salaryStructure ? (
                  <div className="grid sm:grid-cols-4 gap-3 p-4 rounded-xl bg-[#F7F6F1]">
                    <div><p className="text-[#525B66]">Basic</p><p className="font-mono font-bold text-[#0F294A]">{formatINR(salaryStructure.basic_salary)}</p></div>
                    <div><p className="text-[#525B66]">Allowances</p><p className="font-mono font-bold text-emerald-700">{formatINR(salaryStructure.hra_allowance + salaryStructure.transport_allowance + salaryStructure.special_allowance)}</p></div>
                    <div><p className="text-[#525B66]">Deductions</p><p className="font-mono font-bold text-rose-700">{formatINR(salaryStructure.pf_deduction + salaryStructure.tax_deduction)}</p></div>
                    <div><p className="text-[#525B66]">Account</p><p className="font-mono">{salaryStructure.bank_account_masked}</p></div>
                  </div>
                ) : (
                  <p className="text-[#525B66]">No active salary structure configured.</p>
                )}
                {payrollRuns.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[#F7F6F1] border-b border-[#0F294A]/12 text-[#525B66]">
                          <th className="py-2 px-3">Month</th>
                          <th className="py-2 px-3">Payslip No.</th>
                          <th className="py-2 px-3 text-right">Net Salary</th>
                          <th className="py-2 px-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#0F294A]/10">
                        {payrollRuns.map((pr) => (
                          <tr key={pr.id}>
                            <td className="py-2 px-3">{pr.month_label}</td>
                            <td className="py-2 px-3 font-mono">{pr.payslip_number}</td>
                            <td className="py-2 px-3 font-mono text-right font-semibold">{formatINR(pr.net_salary)}</td>
                            <td className="py-2 px-3">{pr.approval_status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {activeTab === 'account' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
            <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 space-y-4">
              <h2 className="font-serif text-lg font-semibold text-[#0F294A]">Account Governance</h2>
              <dl className="space-y-2">
                <div className="flex justify-between py-1.5 border-b border-[#0F294A]/8">
                  <dt className="text-[#525B66]">Assigned Role</dt>
                  <dd className="font-mono font-semibold text-[#0F294A]">{targetRole}</dd>
                </div>
                <div className="flex justify-between py-1.5 border-b border-[#0F294A]/8">
                  <dt className="text-[#525B66]">Status</dt>
                  <dd className="font-semibold">{accountStatus}</dd>
                </div>
                <div className="flex justify-between py-1.5 border-b border-[#0F294A]/8">
                  <dt className="text-[#525B66]">Created At</dt>
                  <dd className="font-mono">{(record.created_at || '').slice(0, 10) || '—'}</dd>
                </div>
              </dl>
              <div className="flex flex-wrap gap-2 pt-2">
                {canResetPwd && (
                  <button
                    type="button"
                    onClick={async () => {
                      await initiatePasswordReset({
                        targetRole,
                        targetId,
                        targetEmail: record.email,
                        targetName: record.full_name,
                        actorId: user.id,
                        actorName: user.fullName,
                        actorEmail: user.email,
                        actorRole: user.role,
                      });
                      notify('ok', `Password reset initiated for ${record.full_name}.`);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#0F294A]/20 font-semibold text-[#0F294A] hover:bg-[#F7F6F1] cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" /> Initiate Password Reset
                  </button>
                )}
                {canEdit && (
                  <button
                    type="button"
                    onClick={async () => {
                      const next = accountStatus === 'Active' ? 'Suspended' : 'Active';
                      await updateAccountStatus({
                        entityKind: kind === 'teacher' ? 'teacher' : 'employee',
                        entityId: targetId,
                        status: next,
                        reason: `Updated from Employee 360° profile by ${user.fullName}.`,
                        actorId: user.id,
                        actorName: user.fullName,
                        actorEmail: user.email,
                        actorRole: user.role,
                      });
                      notify('ok', `Account status changed to ${next}.`);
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
              <h2 className="font-serif text-lg font-semibold text-[#0F294A]">Account Activity Log</h2>
              {activityLogs.length === 0 ? (
                <p className="text-[#525B66]">No activity entries recorded yet.</p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {activityLogs.map((l) => (
                    <div key={l.id} className="p-3 rounded-xl bg-[#F7F6F1]">
                      <p className="font-semibold text-[#0F294A]">{l.action}</p>
                      <p className="text-[#525B66]">{l.reason || l.new_value}</p>
                      <p className="font-mono text-[10px] text-[#525B66]">
                        {l.actor_name} · {new Date(l.created_at).toLocaleString('en-IN')}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {editing && (
        <div
          className="fixed inset-0 z-50 bg-[#091B33]/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditing(false)}
        >
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-white rounded-2xl p-6 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-lg font-bold text-[#0F294A]">Edit Employee Profile</h3>
              <button type="button" onClick={() => setEditing(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={draft.full_name}
                onChange={(e) => setDraft({ ...draft, full_name: e.target.value })}
                placeholder="Full Name"
                className="px-3 py-2 rounded-lg border border-[#0F294A]/20"
              />
              <input
                type="text"
                value={draft.designation}
                onChange={(e) => setDraft({ ...draft, designation: e.target.value })}
                placeholder="Designation"
                className="px-3 py-2 rounded-lg border border-[#0F294A]/20"
              />
              <input
                type="email"
                value={draft.email}
                onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                placeholder="Email"
                className="px-3 py-2 rounded-lg border border-[#0F294A]/20"
              />
              <input
                type="text"
                value={draft.phone}
                onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                placeholder="Phone"
                className="px-3 py-2 rounded-lg border border-[#0F294A]/20"
              />
              {teacher ? (
                <input
                  type="text"
                  value={draft.department}
                  onChange={(e) => setDraft({ ...draft, department: e.target.value })}
                  placeholder="Department"
                  className="px-3 py-2 rounded-lg border border-[#0F294A]/20"
                />
              ) : (
                <select
                  value={draft.department_id}
                  onChange={(e) => setDraft({ ...draft, department_id: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
                >
                  {data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              )}
              <input
                type="text"
                value={draft.qualification}
                onChange={(e) => setDraft({ ...draft, qualification: e.target.value })}
                placeholder="Qualification"
                className="px-3 py-2 rounded-lg border border-[#0F294A]/20"
              />
              <input
                type="number"
                min={0}
                step={0.5}
                value={draft.experience_years}
                onChange={(e) => setDraft({ ...draft, experience_years: Number(e.target.value) })}
                placeholder="Experience (years)"
                className="px-3 py-2 rounded-lg border border-[#0F294A]/20"
              />
              <input
                type="date"
                value={draft.join_date}
                onChange={(e) => setDraft({ ...draft, join_date: e.target.value })}
                className="px-3 py-2 rounded-lg border border-[#0F294A]/20 font-mono"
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
                Save &amp; Record History
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
