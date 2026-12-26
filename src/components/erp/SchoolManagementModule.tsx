import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowRightLeft,
  BookOpen,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Download,
  GraduationCap,
  Layers,
  Plus,
  Search,
  Users,
} from 'lucide-react';
import { useSchoolData } from '../../context/SchoolDataContext';
import {
  canManageClassesAndSessions,
  canTransferStudents,
  canViewAllSchoolFinancials,
  getTeacherAssignedSectionIds,
  sanitizeCsvCell,
} from '../../services/rbacEngine';
import { formatINR } from '../../services/accountingEngine';
import { StudentProfileLink, TeacherProfileLink } from './ProfileLink';
import type { StudentRecord, UserRole } from '../../types/school';

interface SchoolManagementModuleProps {
  actorId: string;
  actorName: string;
  actorEmail: string;
  actorRole: UserRole;
  actorTeacherId?: string | null;
  onInspectStudent?: (studentId: string) => void;
}

export const SchoolManagementModule: React.FC<SchoolManagementModuleProps> = ({
  actorId,
  actorName,
  actorEmail,
  actorRole,
  actorTeacherId,
  onInspectStudent,
}) => {
  const {
    data,
    upsertClass,
    upsertSection,
    upsertTeacherAssignment,
    transferOrPromoteStudents,
    archiveAcademicSession,
  } = useSchoolData();

  const isTeacher = actorRole === 'teacher';
  const canManage = canManageClassesAndSessions(actorRole);
  const canTransfer = canTransferStudents(actorRole);
  const showFinancials = canViewAllSchoolFinancials(actorRole);

  const teacherSectionIds = useMemo(
    () => (isTeacher ? new Set(getTeacherAssignedSectionIds(actorTeacherId, data.teacherAssignments)) : null),
    [isTeacher, actorTeacherId, data.teacherAssignments]
  );

  const activeSessionDefault =
    data.academicSessions.find((s) => s.is_current)?.id || data.academicSessions[0]?.id || '';

  const [sessionFilter, setSessionFilter] = useState(activeSessionDefault);
  const [classFilter, setClassFilter] = useState('ALL');
  const [selectedSectionId, setSelectedSectionId] = useState<string>('');
  const [dateFilter, setDateFilter] = useState(new Date().toISOString().slice(0, 10));
  const [studentSearch, setStudentSearch] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Forms
  const [showAddClass, setShowAddClass] = useState(false);
  const [newClassName, setNewClassName] = useState('');
  const [showAddSection, setShowAddSection] = useState(false);
  const [newSectionClassId, setNewSectionClassId] = useState(data.classes[0]?.id || '');
  const [newSectionName, setNewSectionName] = useState('');
  const [newSectionRoom, setNewSectionRoom] = useState('');
  const [newSectionTeacherId, setNewSectionTeacherId] = useState('');

  // Transfer wizard
  const [selectedTransferIds, setSelectedTransferIds] = useState<string[]>([]);
  const [transferTargetClassId, setTransferTargetClassId] = useState(data.classes[0]?.id || '');
  const [transferTargetSectionId, setTransferTargetSectionId] = useState(data.sections[0]?.id || '');
  const [transferType, setTransferType] = useState<'Transfer' | 'Promotion' | 'Section Change'>('Section Change');
  const [transferReason, setTransferReason] = useState('');

  // Assign subject teacher inline
  const [assignTeacherId, setAssignTeacherId] = useState(data.teachers[0]?.id || '');
  const [assignSubjectId, setAssignSubjectId] = useState('');
  const [assignAsClassTeacher, setAssignAsClassTeacher] = useState(false);

  const visibleSections = useMemo(
    () =>
      data.sections.filter((sec) => {
        if (teacherSectionIds && !teacherSectionIds.has(sec.id)) return false;
        if (classFilter !== 'ALL' && sec.class_id !== classFilter) return false;
        return true;
      }),
    [data.sections, teacherSectionIds, classFilter]
  );

  const visibleClasses = useMemo(() => {
    const classIdsWithSections = new Set(visibleSections.map((s) => s.class_id));
    return data.classes.filter((cls) => {
      if (classFilter !== 'ALL' && cls.id !== classFilter) return false;
      if (isTeacher) return classIdsWithSections.has(cls.id);
      return true;
    });
  }, [data.classes, visibleSections, classFilter, isTeacher]);

  const visibleStudents = useMemo(
    () =>
      data.students.filter((stu) => {
        if (teacherSectionIds && !teacherSectionIds.has(stu.section_id)) return false;
        if (classFilter !== 'ALL' && stu.class_id !== classFilter) return false;
        return true;
      }),
    [data.students, teacherSectionIds, classFilter]
  );

  const activeStudents = useMemo(
    () => visibleStudents.filter((s) => s.is_active && s.account_status !== 'Inactive' && s.account_status !== 'Suspended'),
    [visibleStudents]
  );

  const attendanceToday = useMemo(() => {
    const studentIdSet = new Set(visibleStudents.map((s) => s.id));
    const records = data.attendance.filter(
      (a) => a.date === dateFilter && studentIdSet.has(a.student_id)
    );
    const present = records.filter((r) => r.status === 'Present' || r.status === 'Late').length;
    const absent = records.filter((r) => r.status === 'Absent').length;
    const pct = records.length > 0 ? Math.round((present / records.length) * 100) : 0;
    return { total: records.length, present, absent, pct };
  }, [data.attendance, dateFilter, visibleStudents]);

  const feeSummary = useMemo(() => {
    if (!showFinancials) return { collected: 0, outstanding: 0 };
    const scoped = data.studentFeeAssignments.filter(
      (a) => !sessionFilter || a.academic_session_id === sessionFilter
    );
    const collected = scoped.reduce((sum, a) => sum + a.amount_paid, 0);
    const netDue = scoped.reduce(
      (sum, a) => sum + Math.max(0, a.base_amount + a.late_fee_amount - a.discount_amount),
      0
    );
    return { collected, outstanding: Math.max(0, netDue - collected) };
  }, [showFinancials, data.studentFeeAssignments, sessionFilter]);

  const activeSection = useMemo(
    () => visibleSections.find((s) => s.id === selectedSectionId) || null,
    [visibleSections, selectedSectionId]
  );

  const directoryStudents = useMemo(() => {
    if (!activeSection) return [];
    const q = studentSearch.trim().toLowerCase();
    return data.students
      .filter((s) => s.section_id === activeSection.id)
      .filter(
        (s) =>
          !q ||
          s.full_name.toLowerCase().includes(q) ||
          s.admission_number.toLowerCase().includes(q) ||
          s.roll_number.toLowerCase().includes(q)
      );
  }, [activeSection, data.students, studentSearch]);

  const distributionBars = useMemo(() => {
    const maxCount = Math.max(
      1,
      ...visibleClasses.map((c) => visibleStudents.filter((s) => s.class_id === c.id).length)
    );
    return visibleClasses.map((c) => {
      const count = visibleStudents.filter((s) => s.class_id === c.id).length;
      return { id: c.id, name: c.name, count, pct: Math.round((count / maxCount) * 100) };
    });
  }, [visibleClasses, visibleStudents]);

  const activeSessionObj = data.academicSessions.find((s) => s.id === sessionFilter);

  const notify = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 5000);
  };

  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClassName.trim()) return;
    try {
      await upsertClass({
        id: `cls-${Date.now()}`,
        name: newClassName.trim(),
        academic_year: activeSessionObj?.name || '2026-2027',
        display_order: data.classes.length + 1,
      });
      setNewClassName('');
      setShowAddClass(false);
      notify('ok', 'Class created successfully.');
    } catch (err) {
      notify('err', (err as Error).message);
    }
  };

  const handleCreateSection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSectionClassId || !newSectionName.trim()) return;
    try {
      const sectionId = `sec-${Date.now()}`;
      await upsertSection({
        id: sectionId,
        class_id: newSectionClassId,
        name: newSectionName.trim().toUpperCase(),
        class_teacher_id: newSectionTeacherId || null,
        room_number: newSectionRoom.trim() || 'TBD',
      });
      if (newSectionTeacherId) {
        await upsertTeacherAssignment({
          id: `ta-${Date.now()}`,
          teacher_id: newSectionTeacherId,
          class_id: newSectionClassId,
          section_id: sectionId,
          subject_id: '',
          is_class_teacher: true,
        });
      }
      setNewSectionName('');
      setNewSectionRoom('');
      setShowAddSection(false);
      notify('ok', 'Section created and teacher linked.');
    } catch (err) {
      notify('err', (err as Error).message);
    }
  };

  const handleAssignTeacherToSection = async () => {
    if (!activeSection || !assignTeacherId) return;
    try {
      if (assignAsClassTeacher) {
        await upsertSection({ ...activeSection, class_teacher_id: assignTeacherId });
      }
      await upsertTeacherAssignment({
        id: `ta-${Date.now()}`,
        teacher_id: assignTeacherId,
        class_id: activeSection.class_id,
        section_id: activeSection.id,
        subject_id: assignSubjectId,
        is_class_teacher: assignAsClassTeacher,
      });
      notify('ok', 'Teacher assignment updated for section.');
    } catch (err) {
      notify('err', (err as Error).message);
    }
  };

  const handleTransferSelected = async () => {
    if (selectedTransferIds.length === 0) return;
    try {
      const count = await transferOrPromoteStudents({
        studentIds: selectedTransferIds,
        targetSessionId: sessionFilter || activeSessionDefault,
        targetClassId: transferTargetClassId,
        targetSectionId: transferTargetSectionId,
        enrollmentType: transferType,
        reason: transferReason,
        actorId,
        actorName,
        actorEmail,
        actorRole,
      });
      setSelectedTransferIds([]);
      setTransferReason('');
      notify('ok', `${count} student(s) updated with historical enrollment preserved.`);
    } catch (err) {
      notify('err', (err as Error).message);
    }
  };

  const handleArchiveSession = async () => {
    if (!activeSessionObj || activeSessionObj.status === 'Closed') return;
    try {
      await archiveAcademicSession({
        sessionId: activeSessionObj.id,
        actorId,
        actorName,
        actorEmail,
        actorRole,
      });
      notify('ok', `Session ${activeSessionObj.name} archived; historical records remain intact.`);
    } catch (err) {
      notify('err', (err as Error).message);
    }
  };

  const exportDirectoryCsv = (rows: StudentRecord[], fileLabel: string) => {
    const header = [
      'Admission Number',
      'Full Name',
      'Roll Number',
      'Class',
      'Section',
      'Guardian',
      'Contact',
      'Email',
      'Status',
    ];
    const body = rows.map((s) => {
      const cls = data.classes.find((c) => c.id === s.class_id)?.name || s.class_id;
      const sec = data.sections.find((x) => x.id === s.section_id)?.name || s.section_id;
      return [
        s.admission_number,
        s.full_name,
        s.roll_number,
        cls,
        sec,
        s.guardian_name,
        s.phone,
        s.email,
        s.account_status || (s.is_active ? 'Active' : 'Inactive'),
      ]
        .map(sanitizeCsvCell)
        .join(',');
    });
    const csv = [header.map(sanitizeCsvCell).join(','), ...body].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileLabel}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleTransferId = (id: string) => {
    setSelectedTransferIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#B68F43]">
            {isTeacher ? 'Assigned Class Workspace' : 'School Management Centre'}
          </p>
          <h2 className="mt-1 font-serif text-2xl font-semibold text-[#0F294A]">
            {isTeacher ? 'My Classes, Sections & Student Directory' : 'Campus Hierarchy, Classes & Live Metrics'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => exportDirectoryCsv(visibleStudents, 'royal-school-directory')}
            className="inline-flex items-center gap-1.5 border border-[#0F294A]/20 bg-white px-3 py-2 text-xs font-semibold text-[#0F294A] hover:bg-[#F7F6F1]"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
          {canManage && (
            <>
              <button
                type="button"
                onClick={() => setShowAddClass((v) => !v)}
                className="inline-flex items-center gap-1.5 bg-[#0F294A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#091B33]"
              >
                <Plus className="h-3.5 w-3.5" /> New Class
              </button>
              <button
                type="button"
                onClick={() => setShowAddSection((v) => !v)}
                className="inline-flex items-center gap-1.5 border border-[#B68F43] bg-[#FDF9F0] px-3 py-2 text-xs font-semibold text-[#0F294A] hover:bg-[#F4E7CC]"
              >
                <Plus className="h-3.5 w-3.5" /> New Section
              </button>
              {activeSessionObj && activeSessionObj.status !== 'Closed' && (
                <button
                  type="button"
                  onClick={handleArchiveSession}
                  className="inline-flex items-center gap-1.5 border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                >
                  <Archive className="h-3.5 w-3.5" /> Archive Session
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 border px-4 py-2.5 text-sm ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Filter Bar */}
      <div className="grid gap-3 border border-stone-200 bg-white p-4 sm:grid-cols-3">
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500">
            Academic Session
          </label>
          <select
            value={sessionFilter}
            onChange={(e) => setSessionFilter(e.target.value)}
            className="mt-1 w-full border border-stone-300 bg-white px-3 py-2 text-sm text-[#0F294A]"
          >
            {data.academicSessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.status})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500">
            Class Filter
          </label>
          <select
            value={classFilter}
            onChange={(e) => {
              setClassFilter(e.target.value);
              setSelectedSectionId('');
            }}
            className="mt-1 w-full border border-stone-300 bg-white px-3 py-2 text-sm text-[#0F294A]"
          >
            <option value="ALL">All Permitted Classes</option>
            {data.classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500">
            Attendance Date
          </label>
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="mt-1 w-full border border-stone-300 bg-white px-3 py-2 text-sm text-[#0F294A]"
          />
        </div>
      </div>

      {/* Add Class / Section Inline Forms */}
      {showAddClass && canManage && (
        <form onSubmit={handleCreateClass} className="flex flex-wrap items-end gap-3 border border-[#D4AD60]/60 bg-[#FDF9F0] p-4">
          <div className="min-w-[200px] flex-1">
            <label className="block text-xs font-semibold text-[#0F294A]">Class Name</label>
            <input
              type="text"
              required
              placeholder="e.g., Class XI (Science)"
              value={newClassName}
              onChange={(e) => setNewClassName(e.target.value)}
              className="mt-1 w-full border border-stone-300 bg-white px-3 py-2 text-sm"
            />
          </div>
          <button type="submit" className="bg-[#0F294A] px-4 py-2 text-xs font-semibold text-white">
            Save Class
          </button>
        </form>
      )}

      {showAddSection && canManage && (
        <form onSubmit={handleCreateSection} className="grid gap-3 border border-[#D4AD60]/60 bg-[#FDF9F0] p-4 sm:grid-cols-5">
          <div>
            <label className="block text-xs font-semibold text-[#0F294A]">Class</label>
            <select
              value={newSectionClassId}
              onChange={(e) => setNewSectionClassId(e.target.value)}
              className="mt-1 w-full border border-stone-300 bg-white px-3 py-2 text-sm"
            >
              {data.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0F294A]">Section Name</label>
            <input
              type="text"
              required
              placeholder="e.g., C"
              value={newSectionName}
              onChange={(e) => setNewSectionName(e.target.value)}
              className="mt-1 w-full border border-stone-300 bg-white px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0F294A]">Room Number</label>
            <input
              type="text"
              placeholder="Room 204"
              value={newSectionRoom}
              onChange={(e) => setNewSectionRoom(e.target.value)}
              className="mt-1 w-full border border-stone-300 bg-white px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0F294A]">Class Teacher</label>
            <select
              value={newSectionTeacherId}
              onChange={(e) => setNewSectionTeacherId(e.target.value)}
              className="mt-1 w-full border border-stone-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">Assign later</option>
              {data.teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.full_name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <button type="submit" className="w-full bg-[#0F294A] px-4 py-2 text-xs font-semibold text-white">
              Create Section
            </button>
          </div>
        </form>
      )}

      {/* Real-Time KPI Row (DB-driven, zero invented figures) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="border border-stone-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            <span>Students (Active / Total)</span>
            <GraduationCap className="h-4 w-4 text-[#B68F43]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#0F294A]">
            {activeStudents.length} <span className="text-sm font-normal text-stone-400">/ {visibleStudents.length}</span>
          </p>
        </div>

        <div className="border border-stone-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            <span>Classes & Sections</span>
            <Layers className="h-4 w-4 text-[#B68F43]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#0F294A]">
            {visibleClasses.length} <span className="text-sm font-normal text-stone-400">classes · {visibleSections.length} sections</span>
          </p>
        </div>

        <div className="border border-stone-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            <span>Attendance ({dateFilter})</span>
            <Calendar className="h-4 w-4 text-[#B68F43]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#0F294A]">
            {attendanceToday.total > 0 ? `${attendanceToday.pct}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-stone-500 tabular-nums">
            Present: {attendanceToday.present} · Absent: {attendanceToday.absent}
          </p>
        </div>

        <div className="border border-stone-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            <span>{showFinancials ? 'Fee Collection Summary' : 'Active Faculty'}</span>
            {showFinancials ? <Building2 className="h-4 w-4 text-[#B68F43]" /> : <Users className="h-4 w-4 text-[#B68F43]" />}
          </div>
          {showFinancials ? (
            <>
              <p className="mt-2 font-mono text-xl font-semibold tabular-nums text-emerald-700">
                {formatINR(feeSummary.collected)}
              </p>
              <p className="mt-1 text-xs text-stone-500 tabular-nums">
                Outstanding: {formatINR(feeSummary.outstanding)}
              </p>
            </>
          ) : (
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#0F294A]">
              {data.teachers.filter((t) => t.is_active).length}
            </p>
          )}
        </div>
      </div>

      {/* Distribution Chart + Recent Activity */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="border border-stone-200 bg-white p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#0F294A]">Class-wise Student Distribution</h3>
            <span className="text-[11px] font-medium text-stone-500">Live records</span>
          </div>
          <div className="space-y-3">
            {distributionBars.map((bar) => (
              <div key={bar.id} className="grid grid-cols-[120px_1fr_40px] items-center gap-3 text-xs">
                <span className="truncate font-medium text-[#0F294A]">{bar.name}</span>
                <div className="h-2.5 w-full bg-stone-100">
                  <div
                    className="h-full bg-[#0F294A] transition-all"
                    style={{ width: `${bar.pct}%` }}
                  />
                </div>
                <span className="text-right font-mono tabular-nums text-stone-700">{bar.count}</span>
              </div>
            ))}
            {distributionBars.length === 0 && (
              <p className="py-4 text-xs text-stone-500">No classes available in the current scope.</p>
            )}
          </div>
        </div>

        <div className="border border-stone-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-[#0F294A]">Recent Governance Activity</h3>
          <div className="divide-y divide-stone-100">
            {data.accountAuditLogs.slice(0, 5).map((log) => (
              <div key={log.id} className="py-2 text-xs">
                <p className="font-medium text-[#0F294A]">{log.action.replace(/_/g, ' ')}</p>
                <p className="mt-0.5 truncate text-stone-500">
                  {log.actor_name} · {log.new_value || log.reason}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Dynamic Visual Hierarchy Explorer */}
      <div className="border border-stone-200 bg-white p-5">
        <div className="mb-4 flex flex-wrap items-center gap-1.5 text-xs text-stone-500">
          <span className="font-semibold text-[#0F294A]">{data.settings.short_name}</span>
          <ChevronRight className="h-3.5 w-3.5" />
          <span>{activeSessionObj?.name || 'Active Session'}</span>
          {activeSection && (
            <>
              <ChevronRight className="h-3.5 w-3.5" />
              <span className="font-semibold text-[#B68F43]">
                {data.classes.find((c) => c.id === activeSection.class_id)?.name} – Section {activeSection.name}
              </span>
            </>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleSections.map((sec) => {
            const cls = data.classes.find((c) => c.id === sec.class_id);
            const secStudents = data.students.filter((s) => s.section_id === sec.id);
            const classTeacher = data.teachers.find((t) => t.id === sec.class_teacher_id);
            const isSelected = sec.id === selectedSectionId;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setSelectedSectionId(sec.id)}
                className={`flex flex-col border p-4 text-left transition ${
                  isSelected
                    ? 'border-[#0F294A] bg-[#F7F6F1]'
                    : 'border-stone-200 bg-white hover:border-[#B68F43]'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="font-serif text-base font-semibold text-[#0F294A]">
                    {cls?.name || sec.class_id} · Section {sec.name}
                  </span>
                  <span className="font-mono text-xs font-semibold tabular-nums text-[#B68F43]">
                    {secStudents.length} Students
                  </span>
                </div>
                <p className="mt-2 text-xs text-stone-600" onClick={(e) => e.stopPropagation()}>
                  Class Teacher:{' '}
                  {classTeacher ? (
                    <TeacherProfileLink id={classTeacher.id} label={classTeacher.full_name} />
                  ) : (
                    <span className="font-medium text-[#0F294A]">Unassigned</span>
                  )}
                </p>
                <p className="mt-0.5 text-xs text-stone-500">Room: {sec.room_number || 'TBD'}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Section Complete Student Directory */}
      {activeSection && (
        <div className="border border-stone-200 bg-white p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 pb-4">
            <div>
              <h3 className="font-serif text-lg font-semibold text-[#0F294A]">
                {data.classes.find((c) => c.id === activeSection.class_id)?.name} – Section {activeSection.name} Directory
              </h3>
              <p className="text-xs text-stone-500">
                {directoryStudents.length} student record(s) · Room {activeSection.room_number || 'TBD'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-stone-400" />
                <input
                  type="text"
                  placeholder="Search student or admission no."
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  className="border border-stone-300 py-1.5 pl-8 pr-3 text-xs"
                />
              </div>
              <button
                type="button"
                onClick={() => exportDirectoryCsv(directoryStudents, `section-${activeSection.name}-students`)}
                className="inline-flex items-center gap-1 border border-stone-300 px-3 py-1.5 text-xs font-medium text-[#0F294A] hover:bg-stone-50"
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
            </div>
          </div>

          {canManage && (
            <div className="grid gap-3 border border-stone-200 bg-[#F7F6F1] p-3 sm:grid-cols-4">
              <select
                value={assignTeacherId}
                onChange={(e) => setAssignTeacherId(e.target.value)}
                className="border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
              >
                {data.teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.full_name}
                  </option>
                ))}
              </select>
              <select
                value={assignSubjectId}
                onChange={(e) => setAssignSubjectId(e.target.value)}
                className="border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">Class Teacher / General</option>
                {data.subjects
                  .filter((sub) => sub.class_id === activeSection.class_id)
                  .map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.name}
                    </option>
                  ))}
              </select>
              <label className="flex items-center gap-2 text-xs text-[#0F294A]">
                <input
                  type="checkbox"
                  checked={assignAsClassTeacher}
                  onChange={(e) => setAssignAsClassTeacher(e.target.checked)}
                />
                Appoint as Class Teacher
              </label>
              <button
                type="button"
                onClick={handleAssignTeacherToSection}
                className="inline-flex items-center justify-center gap-1 bg-[#0F294A] px-3 py-1.5 text-xs font-semibold text-white"
              >
                <BookOpen className="h-3.5 w-3.5" /> Assign Teacher
              </button>
            </div>
          )}

          {canTransfer && selectedTransferIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border border-[#B68F43] bg-[#FDF9F0] p-3 text-xs">
              <ArrowRightLeft className="h-4 w-4 text-[#B68F43]" />
              <span className="font-semibold text-[#0F294A]">
                {selectedTransferIds.length} selected:
              </span>
              <select
                value={transferType}
                onChange={(e) => setTransferType(e.target.value as 'Transfer' | 'Promotion' | 'Section Change')}
                className="border border-stone-300 bg-white px-2 py-1"
              >
                <option value="Section Change">Section Change</option>
                <option value="Transfer">Transfer</option>
                <option value="Promotion">Promotion</option>
              </select>
              <select
                value={transferTargetClassId}
                onChange={(e) => setTransferTargetClassId(e.target.value)}
                className="border border-stone-300 bg-white px-2 py-1"
              >
                {data.classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <select
                value={transferTargetSectionId}
                onChange={(e) => setTransferTargetSectionId(e.target.value)}
                className="border border-stone-300 bg-white px-2 py-1"
              >
                {data.sections
                  .filter((s) => s.class_id === transferTargetClassId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>Section {s.name}</option>
                  ))}
              </select>
              <input
                type="text"
                placeholder="Reason (optional)"
                value={transferReason}
                onChange={(e) => setTransferReason(e.target.value)}
                className="min-w-[140px] flex-1 border border-stone-300 bg-white px-2 py-1"
              />
              <button
                type="button"
                onClick={handleTransferSelected}
                className="bg-[#0F294A] px-3 py-1.5 font-semibold text-white"
              >
                Apply & Preserve History
              </button>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-stone-200 bg-[#F7F6F1] text-[11px] uppercase tracking-wider text-stone-600">
                <tr>
                  {canTransfer && <th className="w-8 px-3 py-2.5"></th>}
                  <th className="px-3 py-2.5">Admission No.</th>
                  <th className="px-3 py-2.5">Student Name</th>
                  <th className="px-3 py-2.5">Roll</th>
                  <th className="px-3 py-2.5">Guardian</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Profile</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {directoryStudents.map((stu) => (
                  <tr key={stu.id} className="hover:bg-[#F7F6F1]/60">
                    {canTransfer && (
                      <td className="px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={selectedTransferIds.includes(stu.id)}
                          onChange={() => toggleTransferId(stu.id)}
                        />
                      </td>
                    )}
                    <td className="px-3 py-2.5 font-mono tabular-nums text-[#0F294A]">{stu.admission_number}</td>
                    <td className="px-3 py-2.5">
                      <StudentProfileLink
                        studentId={stu.id}
                        label={stu.full_name}
                        showAvatar
                      />
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums text-stone-600">{stu.roll_number || '—'}</td>
                    <td className="px-3 py-2.5 text-stone-600">{stu.guardian_name}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-block border px-2 py-0.5 text-[11px] font-medium ${
                          stu.is_active
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-stone-300 bg-stone-100 text-stone-600'
                        }`}
                      >
                        {stu.account_status || (stu.is_active ? 'Active' : 'Inactive')}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {onInspectStudent && (
                        <button
                          type="button"
                          onClick={() => onInspectStudent(stu.id)}
                          className="text-xs font-semibold text-[#0F294A] underline hover:text-[#B68F43]"
                        >
                          Open 360°
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {directoryStudents.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-3 py-6 text-center text-stone-500">
                      No students found in this section.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
