import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  BarChart3,
  BellRing,
  BookOpen,
  Boxes,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  FolderLock,
  History,
  LayoutDashboard,
  MessageSquareText,
  Radio,
  TrendingUp,
  UserCog,
  Users,
  XCircle,
} from 'lucide-react';
import { AccountingWorkspace } from '../../components/accounting/AccountingWorkspace';
import { AnalyticsDashboardModule } from '../../components/erp/AnalyticsDashboardModule';
import { DocumentManagementModule } from '../../components/erp/DocumentManagementModule';
import { ExaminationManagementModule } from '../../components/erp/ExaminationManagementModule';
import { InventoryManagementModule } from '../../components/erp/InventoryManagementModule';
import { NotificationManagerModule } from '../../components/erp/NotificationManagerModule';
import { PtmAndComplaintsModule } from '../../components/erp/PtmAndComplaintsModule';
import { RfidManagementModule } from '../../components/erp/RfidManagementModule';
import { SchoolCalendarModule } from '../../components/erp/SchoolCalendarModule';
import { SchoolManagementModule } from '../../components/erp/SchoolManagementModule';
import { StudentProfileModal } from '../../components/erp/StudentProfileModal';
import { TeacherAllocationMatrix } from '../../components/erp/TeacherAllocationMatrix';
import { TimetableGeneratorModule } from '../../components/erp/TimetableGeneratorModule';
import { UserManagementModule } from '../../components/erp/UserManagementModule';
import { SeoHead } from '../../components/SeoHead';
import { useAuth } from '../../context/AuthContext';
import { useSchoolData } from '../../context/SchoolDataContext';
import { PortalLayout, type PortalNavItem } from '../../layouts/PortalLayout';
import { StudentProfileLink, StaffProfileLink } from '../../components/erp/ProfileLink';
import { computeAccountingDashboardMetrics, formatINR } from '../../services/accountingEngine';
import { computeEarlyWarningAlerts } from '../../services/analyticsEngine';
import { getProfileRoute } from '../../services/rbacEngine';

type PrincipalTab =
  | 'overview'
  | 'analytics'
  | 'school_management'
  | 'user_management'
  | 'teacher_requests'
  | 'approvals'
  | 'finance'
  | 'reports'
  | 'academics'
  | 'teacher_allocation'
  | 'exams'
  | 'timetable'
  | 'inventory'
  | 'documents'
  | 'calendar'
  | 'ptm_complaints'
  | 'notifications'
  | 'rfid'
  | 'audit';

export const PrincipalPortalPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const {
    data,
    reviewLeaveApplication,
    updateCertificateStatus,
    reviewTeacherStudentRequest,
  } = useSchoolData();
  const [activeTab, setActiveTabState] = useState<PrincipalTab>(() => {
    try {
      return (sessionStorage.getItem('ris_tab_principal') as PrincipalTab) || 'overview';
    } catch {
      return 'overview';
    }
  });
  const setActiveTab = (tab: PrincipalTab) => {
    setActiveTabState(tab);
    try {
      sessionStorage.setItem('ris_tab_principal', tab);
    } catch {
      // ignore storage errors
    }
  };
  const [toast, setToast] = useState<string | null>(null);
  const [profileStudentId, setProfileStudentId] = useState<string | null>(null);
  const [reqNotes, setReqNotes] = useState<Record<string, string>>({});

  const perms = data.principalPermissions;

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const currentSession = data.academicSessions.find((s) => s.is_current);
  const metrics = computeAccountingDashboardMetrics({
    assignments: data.studentFeeAssignments,
    submissions: data.paymentSubmissions,
    offlinePayments: data.offlinePayments,
    receipts: data.feeReceipts,
    refunds: data.refundRequests,
    sessionId: currentSession?.id,
  });

  const pendingLeaves = data.leaveApplications.filter((l) => l.status === 'Pending');
  const pendingCerts = data.issuedCertificates.filter((c) => c.status === 'Pending Approval');
  const pendingTeacherReqs = data.teacherStudentRequests.filter((r) => r.status === 'Pending');
  const earlyWarnings = computeEarlyWarningAlerts(data);
  const pendingApprovalsBadge =
    (perms.canApproveLeaveRequests ? pendingLeaves.length : 0) +
    (perms.canApproveCertificates ? pendingCerts.length : 0);

  const navItems: PortalNavItem[] = [
    { id: 'overview', label: 'Executive Summary', icon: LayoutDashboard },
    { id: 'analytics', label: 'School Analytics', icon: TrendingUp },
    { id: 'school_management', label: 'School Management', icon: Building2 },
    { id: 'user_management', label: 'Teachers & Students', icon: UserCog },
    {
      id: 'teacher_requests',
      label: 'Teacher Requests',
      icon: MessageSquareText,
      badge: pendingTeacherReqs.length > 0 ? pendingTeacherReqs.length : undefined,
    },
    {
      id: 'approvals',
      label: 'Approvals & HR',
      icon: ClipboardCheck,
      badge: pendingApprovalsBadge > 0 ? pendingApprovalsBadge : undefined,
    },
    ...(perms.canViewDetailedLedgers
      ? [
          { id: 'finance', label: 'Fee & Finance Oversight', icon: BarChart3 },
          { id: 'reports', label: 'Financial Reports', icon: CalendarCheck },
        ]
      : []),
    { id: 'exams', label: 'Exams & Results', icon: Award },
    { id: 'timetable', label: 'Timetable & Substitutes', icon: CalendarClock },
    { id: 'teacher_allocation', label: 'Teacher Allocation Matrix', icon: BookOpen },
    { id: 'academics', label: 'Academic & Staff Overview', icon: BookOpen },
    { id: 'inventory', label: 'Inventory & Assets', icon: Boxes },
    { id: 'documents', label: 'Document Vault', icon: FolderLock },
    { id: 'calendar', label: 'School Calendar', icon: CalendarDays },
    { id: 'ptm_complaints', label: 'PTM & Complaints', icon: MessageSquareText },
    { id: 'notifications', label: 'Alerts & Broadcasts', icon: BellRing },
    { id: 'rfid', label: 'RFID Gate Monitor', icon: Radio },
    { id: 'audit', label: 'Accounting Audit Logs', icon: History },
  ];

  const actorId = user?.id || 'principal-1';
  const actorName = user?.fullName || 'Principal';
  const actorEmail = user?.email || 'principal@royalinternationalschooldelhi.in';

  return (
    <PortalLayout
      portalTitle="Principal Oversight Portal"
      portalSubtitle={`${actorName} · Institutional Oversight, Approvals & Governance`}
      navItems={navItems}
      activeTab={activeTab}
      onSelectTab={(id) => setActiveTab(id as PrincipalTab)}
    >
      <SeoHead
        title={`Principal Portal | ${data.settings.school_name}`}
        description="Executive oversight of academic strength, HR leave approvals, certificates, RFID logs, fee collections, and audit logs."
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
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5">
              <p className="text-xs uppercase tracking-wider text-[#525B66] flex items-center justify-between">
                <span>Active Students</span>
                <Users className="w-4 h-4 text-[#0F294A]" aria-hidden="true" />
              </p>
              <p className="mt-2 font-mono tabular-nums text-2xl font-bold text-[#0F294A]">
                {data.students.filter((s) => s.is_active).length}
              </p>
              <p className="text-xs text-[#525B66] mt-1">Across {data.classes.length} classes</p>
            </div>

            <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5">
              <p className="text-xs uppercase tracking-wider text-[#525B66] flex items-center justify-between">
                <span>Faculty &amp; Non-Teaching Staff</span>
                <Award className="w-4 h-4 text-[#B68F43]" aria-hidden="true" />
              </p>
              <p className="mt-2 font-mono tabular-nums text-2xl font-bold text-[#0F294A]">
                {data.teachers.filter((t) => t.is_active).length} /{' '}
                {data.employees.filter((e) => e.is_active).length}
              </p>
              <p className="text-xs text-[#525B66] mt-1">Teachers / Administrative &amp; Support</p>
            </div>

            <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5">
              <p className="text-xs uppercase tracking-wider text-[#525B66]">
                Session Fee Collection
              </p>
              <p className="mt-2 font-mono tabular-nums text-2xl font-bold text-emerald-800">
                {formatINR(metrics.totalCollected)}
              </p>
              <p className="text-xs text-[#525B66] mt-1">
                Expected: <span className="font-mono">{formatINR(metrics.totalExpected)}</span>
              </p>
            </div>

            <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5">
              <p className="text-xs uppercase tracking-wider text-[#525B66]">
                Pending Approvals &amp; Overdue
              </p>
              <p className="mt-2 font-mono tabular-nums text-2xl font-bold text-[#0F294A]">
                {pendingApprovalsBadge} items
              </p>
              <p className="text-xs text-red-700 mt-1">
                Overdue Dues: <span className="font-mono">{formatINR(metrics.totalOverdue)}</span>
              </p>
            </div>
          </div>

          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3 text-xs">
            <h3 className="font-serif text-lg font-semibold text-[#0F294A]">
              Published Examinations &amp; Academic Activity
            </h3>
            {data.examinations.map((ex) => (
              <div
                key={ex.id}
                className="p-3 rounded-xl bg-[#F7F6F1] flex items-center justify-between"
              >
                <div>
                  <p className="font-semibold text-[#0F294A]">{ex.name}</p>
                  <p className="font-mono text-[#525B66]">
                    {ex.academic_year} · {ex.start_date} to {ex.end_date}
                  </p>
                </div>
                <span
                  className={ex.is_published ? 'text-emerald-700 font-semibold' : 'text-[#525B66]'}
                >
                  {ex.is_published ? 'Published' : 'In Progress'}
                </span>
              </div>
            ))}
          </div>

          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-serif text-lg font-semibold text-[#0F294A] flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#B68F43]" aria-hidden="true" />
                  <span>Academic Early Warning &amp; Intervention Queue</span>
                </h3>
                <p className="text-[#525B66] mt-0.5">
                  Flags students with repeated absences, declining or low exam averages, or overdue homework.
                </p>
              </div>
              <span className="font-mono text-[11px] font-semibold text-[#0F294A] bg-[#F7F6F1] px-2.5 py-1 rounded-md border border-[#0F294A]/12">
                {earlyWarnings.filter((w) => w.riskLevel === 'High').length} High ·{' '}
                {earlyWarnings.filter((w) => w.riskLevel === 'Watch').length} Watch
              </span>
            </div>
            {earlyWarnings.length === 0 ? (
              <p className="text-[#525B66] p-3 rounded-xl bg-[#F7F6F1]">
                No students currently meet attendance, exam-trend, or missing-homework alert thresholds.
              </p>
            ) : (
              <div className="space-y-2.5">
                {earlyWarnings.slice(0, 8).map((alert) => (
                  <div
                    key={alert.studentId}
                    className="p-3.5 rounded-xl bg-[#F7F6F1] flex flex-wrap items-start justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-[220px] flex-1">
                      <p className="font-semibold text-[#0F294A]">
                        <StudentProfileLink
                          studentId={alert.studentId}
                          label={alert.studentName}
                        />{' '}
                        <span className="font-mono text-[11px] font-normal text-[#525B66]">
                          ({alert.admissionNumber} · {alert.classLabel})
                        </span>
                      </p>
                      <p className="text-[#1E242B]">{alert.reasons.join(' · ')}</p>
                      <p className="text-[#525B66]">Action: {alert.recommendedAction}</p>
                    </div>
                    <div className="text-right shrink-0 space-y-1">
                      <span
                        className={`inline-block font-mono text-[11px] font-bold px-2.5 py-1 rounded-md ${
                          alert.riskLevel === 'High'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {alert.riskLevel.toUpperCase()} RISK
                      </span>
                      <p className="font-mono text-[11px] text-[#525B66]">
                        Att: {alert.attendancePct}%
                        {alert.latestExamAvgPct !== null ? ` · Exam: ${alert.latestExamAvgPct}%` : ''}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'approvals' && (
        <div className="space-y-6 text-xs">
          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3">
            <h3 className="font-serif text-lg font-semibold text-[#0F294A]">
              Staff &amp; Teacher Leave Approvals ({pendingLeaves.length} Pending)
            </h3>
            {!perms.canApproveLeaveRequests ? (
              <p className="text-[#525B66]">
                Leave approval permission is currently delegated to Administration.
              </p>
            ) : pendingLeaves.length === 0 ? (
              <p className="text-[#525B66]">No pending leave requests in queue.</p>
            ) : (
              pendingLeaves.map((lv) => (
                <div
                  key={lv.id}
                  className="p-4 rounded-xl bg-[#F7F6F1] flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <p className="font-semibold text-[#0F294A]">
                      {lv.applicant_role === 'teacher' || lv.applicant_role === 'employee' ? (
                        <StaffProfileLink
                          kind={lv.applicant_role === 'teacher' ? 'teacher' : 'staff'}
                          id={lv.applicant_id}
                          label={lv.applicant_name}
                        />
                      ) : (
                        lv.applicant_name
                      )}{' '}
                      ({lv.applicant_role}) — {lv.leave_type} Leave ({lv.days_count}d)
                    </p>
                    <p className="font-mono text-[#525B66]">
                      {lv.start_date} to {lv.end_date}
                    </p>
                    <p className="text-[#1E242B] mt-1">{lv.reason}</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await reviewLeaveApplication({
                          leaveId: lv.id,
                          status: 'Approved',
                          reviewerNotes: 'Approved by Principal.',
                          reviewerName: actorName,
                          actorEmail,
                          actorRole: 'principal',
                        });
                        notify(`Approved leave for ${lv.applicant_name}.`);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-emerald-700 text-white font-semibold cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await reviewLeaveApplication({
                          leaveId: lv.id,
                          status: 'Rejected',
                          reviewerNotes: 'Declined by Principal.',
                          reviewerName: actorName,
                          actorEmail,
                          actorRole: 'principal',
                        });
                        notify(`Rejected leave for ${lv.applicant_name}.`);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-rose-700 text-white font-semibold cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Reject
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3">
            <h3 className="font-serif text-lg font-semibold text-[#0F294A]">
              Certificate Authorization Queue ({pendingCerts.length} Pending)
            </h3>
            {!perms.canApproveCertificates ? (
              <p className="text-[#525B66]">
                Certificate sign-off is currently managed by Administration.
              </p>
            ) : pendingCerts.length === 0 ? (
              <p className="text-[#525B66]">No certificates awaiting Principal authorization.</p>
            ) : (
              pendingCerts.map((c) => (
                <div
                  key={c.id}
                  className="p-4 rounded-xl bg-[#F7F6F1] flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <p className="font-mono font-bold text-[#0F294A]">{c.certificate_number}</p>
                    <p className="font-semibold">
                      {c.certificate_type} — {c.target_name} ({c.class_or_dept})
                    </p>
                    <p className="text-[#525B66]">Purpose: {c.purpose}</p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await updateCertificateStatus({
                        certificateId: c.id,
                        status: 'Issued',
                        approvedBy: actorName,
                        actorEmail,
                        actorRole: 'principal',
                      });
                      notify(`Authorized & issued ${c.certificate_number}.`);
                    }}
                    className="px-3.5 py-1.5 rounded-md bg-[#0F294A] text-white font-semibold cursor-pointer"
                  >
                    Authorize &amp; Issue
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {activeTab === 'finance' && perms.canViewDetailedLedgers && (
        <AccountingWorkspace initialSubTab="dashboard" notify={notify} />
      )}

      {activeTab === 'reports' && perms.canViewDetailedLedgers && (
        <AccountingWorkspace activeSubTab="reports" notify={notify} />
      )}

      {activeTab === 'academics' && (
        <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-4 text-xs">
          <h3 className="font-serif text-lg font-semibold text-[#0F294A]">
            Class-Wise Enrolment &amp; Attendance Roster
          </h3>
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F7F6F1] border-b border-[#0F294A]/12 text-[#525B66]">
                <th className="py-2.5 px-3">Class</th>
                <th className="py-2.5 px-3">Enrolled Students</th>
                <th className="py-2.5 px-3">Sections</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0F294A]/10">
              {data.classes.map((cls) => (
                <tr key={cls.id}>
                  <td className="py-2.5 px-3 font-semibold text-[#0F294A]">{cls.name}</td>
                  <td className="py-2.5 px-3 font-mono">
                    {data.students.filter((s) => s.class_id === cls.id).length}
                  </td>
                  <td className="py-2.5 px-3">
                    {data.sections
                      .filter((sec) => sec.class_id === cls.id)
                      .map((sec) => `Section ${sec.name}`)
                      .join(', ') || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'analytics' && (
        <AnalyticsDashboardModule
          includeFinancePnl={false}
          title="Principal Academic, Attendance & Operations Analytics"
        />
      )}

      {activeTab === 'school_management' && (
        <SchoolManagementModule
          actorId={actorId}
          actorName={actorName}
          actorEmail={actorEmail}
          actorRole="principal"
          onInspectStudent={(sid) =>
            navigate(getProfileRoute('student', sid), {
              state: { returnTo: '/portal/principal', returnLabel: 'Back to Principal Portal' },
            })
          }
        />
      )}

      {activeTab === 'user_management' && (
        <UserManagementModule
          actorId={actorId}
          actorName={actorName}
          actorEmail={actorEmail}
          actorRole="principal"
          onInspectStudent={(sid) =>
            navigate(getProfileRoute('student', sid), {
              state: { returnTo: '/portal/principal', returnLabel: 'Back to Principal Portal' },
            })
          }
        />
      )}

      {activeTab === 'teacher_requests' && (
        <div className="space-y-4 text-xs">
          <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-1">
            <h3 className="font-serif text-xl font-semibold text-[#0F294A]">
              Teacher-Submitted Student Requests
            </h3>
            <p className="text-[#525B66]">
              Review transfer requests, academic concerns, password reset escalations, and student support requests submitted by faculty.
            </p>
          </div>
          {data.teacherStudentRequests.length === 0 ? (
            <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-6 text-[#525B66]">
              No teacher requests submitted yet.
            </div>
          ) : (
            <div className="space-y-3">
              {data.teacherStudentRequests.map((req) => {
                const stu = data.students.find((s) => s.id === req.student_id);
                const note = reqNotes[req.id] || '';
                return (
                  <div
                    key={req.id}
                    className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#B68F43]">
                          {req.request_type} · Submitted by{' '}
                          <StaffProfileLink
                            kind="teacher"
                            id={req.requested_by_teacher_id}
                            label={req.requested_by_name}
                            className="!text-[#B68F43]"
                          />
                        </p>
                        <h4 className="font-serif text-base font-semibold text-[#0F294A] mt-0.5">
                          {req.subject}
                        </h4>
                        <p className="text-[#525B66] mt-0.5">
                          Student:{' '}
                          <StudentProfileLink
                            studentId={req.student_id}
                            label={stu?.full_name || req.student_id}
                          />{' '}
                          · {new Date(req.created_at).toLocaleString('en-IN')}
                        </p>
                      </div>
                      <span
                        className={`font-mono text-[11px] font-bold px-2.5 py-1 rounded-full ${
                          req.status === 'Approved'
                            ? 'bg-emerald-50 text-emerald-700'
                            : req.status === 'Rejected'
                            ? 'bg-rose-50 text-rose-700'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {req.status.toUpperCase()}
                      </span>
                    </div>
                    <p className="text-[#1E242B] bg-[#F7F6F1] p-3 rounded-lg">{req.details}</p>
                    {req.status === 'Pending' ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          placeholder="Review notes (optional)"
                          value={note}
                          onChange={(e) =>
                            setReqNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                          }
                          className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-[#0F294A]/20"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            await reviewTeacherStudentRequest({
                              requestId: req.id,
                              status: 'Approved',
                              notes: note || 'Approved by Principal.',
                              actorId,
                              actorName,
                              actorEmail,
                              actorRole: 'principal',
                            });
                            notify(`Approved teacher request: ${req.subject}`);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-emerald-700 text-white font-semibold cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await reviewTeacherStudentRequest({
                              requestId: req.id,
                              status: 'Rejected',
                              notes: note || 'Declined by Principal.',
                              actorId,
                              actorName,
                              actorEmail,
                              actorRole: 'principal',
                            });
                            notify(`Rejected teacher request: ${req.subject}`);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-rose-700 text-white font-semibold cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      </div>
                    ) : (
                      req.reviewer_notes && (
                        <p className="text-[11px] text-[#525B66]">
                          Reviewed by {req.reviewed_by_name}: {req.reviewer_notes}
                        </p>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'exams' && <ExaminationManagementModule mode="controller" />}
      {activeTab === 'teacher_allocation' && <TeacherAllocationMatrix notify={notify} />}
      {activeTab === 'timetable' && <TimetableGeneratorModule />}
      {activeTab === 'inventory' && <InventoryManagementModule />}
      {activeTab === 'documents' && <DocumentManagementModule role="principal" canVerify />}
      {activeTab === 'calendar' && <SchoolCalendarModule role="principal" canEdit />}
      {activeTab === 'ptm_complaints' && (
        <PtmAndComplaintsModule mode="admin" defaultSubTab="complaints" notify={notify} />
      )}
      {activeTab === 'notifications' && <NotificationManagerModule />}

      {activeTab === 'rfid' && <RfidManagementModule readOnly />}

      {activeTab === 'audit' && <AccountingWorkspace activeSubTab="audit" notify={notify} />}

      <StudentProfileModal
        studentId={profileStudentId}
        onClose={() => setProfileStudentId(null)}
      />
    </PortalLayout>
  );
};
