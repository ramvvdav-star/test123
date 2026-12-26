import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Plus,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSchoolData } from '../../context/SchoolDataContext';
import { computeTeacherAllocationMatrix } from '../../services/erpWorkflowsEngine';
import type { TeacherAssignment } from '../../types/school';

export const TeacherAllocationMatrix: React.FC<{
  notify: (msg: string) => void;
  readOnly?: boolean;
}> = ({ notify, readOnly = false }) => {
  const { user } = useAuth();
  const { data, upsertTeacherAssignment, removeTeacherAssignment } = useSchoolData();

  const [classFilter, setClassFilter] = useState<string>('all');
  const [maxPeriods, setMaxPeriods] = useState<number>(30);
  const [showVacanciesOnly, setShowVacanciesOnly] = useState(false);

  const [quickForm, setQuickForm] = useState({
    teacherId: '',
    sectionId: '',
    subjectId: '',
    isClassTeacher: false,
  });

  const matrix = useMemo(
    () =>
      computeTeacherAllocationMatrix({
        classes: data.classes,
        sections: data.sections,
        subjects: data.subjects,
        teachers: data.teachers,
        teacherAssignments: data.teacherAssignments,
        timetable: data.timetable,
        defaultMaxWeeklyPeriods: maxPeriods,
      }),
    [data.classes, data.sections, data.subjects, data.teachers, data.teacherAssignments, data.timetable, maxPeriods]
  );

  const visibleCells = matrix.cells.filter((c) => {
    if (classFilter !== 'all' && c.classId !== classFilter) return false;
    if (showVacanciesOnly && !c.isVacant) return false;
    return true;
  });

  const selectedQuickSection = data.sections.find((s) => s.id === quickForm.sectionId);
  const quickSubjects = selectedQuickSection
    ? data.subjects.filter((sb) => sb.class_id === selectedQuickSection.class_id)
    : data.subjects;

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    if (!quickForm.teacherId || !quickForm.sectionId || !quickForm.subjectId) {
      notify('Select teacher, class-section, and subject before saving allocation.');
      return;
    }
    const sec = data.sections.find((s) => s.id === quickForm.sectionId);
    if (!sec) return;
    const existing = data.teacherAssignments.find(
      (ta) => ta.section_id === sec.id && ta.subject_id === quickForm.subjectId
    );
    const record: TeacherAssignment = {
      id: existing?.id || `ta-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      teacher_id: quickForm.teacherId,
      class_id: sec.class_id,
      section_id: sec.id,
      subject_id: quickForm.subjectId,
      is_class_teacher: quickForm.isClassTeacher,
    };
    await upsertTeacherAssignment(record);
    notify(
      `Saved allocation: ${data.teachers.find((t) => t.id === record.teacher_id)?.full_name || 'Teacher'} assigned to ${
        data.classes.find((c) => c.id === sec.class_id)?.name || ''
      }-${sec.name}${record.is_class_teacher ? ' (Class Teacher)' : ''}.`
    );
    setQuickForm((prev) => ({ ...prev, subjectId: '', isClassTeacher: false }));
  };

  const handleInlineAssign = async (
    classId: string,
    sectionId: string,
    subjectId: string,
    assignmentId: string | null,
    teacherId: string,
    isClassTeacher: boolean
  ) => {
    if (readOnly) return;
    if (!teacherId) {
      if (assignmentId) {
        await removeTeacherAssignment({
          assignmentId,
          actorId: user?.id || 'admin-1',
          actorName: user?.fullName || 'Administrator',
          actorEmail: user?.email || 'admin@royalinternationalschooldelhi.in',
          actorRole: user?.role || 'admin',
        });
        notify('Subject teacher allocation cleared (slot marked vacant).');
      }
      return;
    }
    await upsertTeacherAssignment({
      id: assignmentId || `ta-${sectionId}-${subjectId}-${Date.now()}`,
      teacher_id: teacherId,
      class_id: classId,
      section_id: sectionId,
      subject_id: subjectId,
      is_class_teacher: isClassTeacher,
    });
    notify('Allocation matrix updated.');
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Header & KPIs */}
      <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-[#B68F43]">
            Academic Allocation Matrix
          </p>
          <h2 className="font-serif text-2xl font-semibold text-[#0F294A]">
            Class–Subject Teacher Allocation &amp; Workload
          </h2>
          <p className="text-[#525B66] mt-0.5">
            Assign one teacher across multiple classes and subjects, appoint class teachers, and
            catch vacancies or weekly period conflicts immediately.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-[#525B66] font-semibold">
            Max Periods / Week:
            <input
              type="number"
              min={10}
              max={50}
              value={maxPeriods}
              onChange={(e) => setMaxPeriods(Math.max(10, Number(e.target.value) || 30))}
              className="w-16 px-2 py-1 rounded-lg border border-[#0F294A]/20 font-mono text-[#0F294A] bg-[#F7F6F1]"
            />
          </label>
        </div>
      </div>

      {/* Conflict Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#525B66]">Mapped Slots</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0F294A]">
            {matrix.cells.length - matrix.vacancies.length}/{matrix.cells.length}
          </p>
        </div>
        <div
          className={`rounded-2xl p-4 border ${
            matrix.vacancies.length > 0
              ? 'bg-amber-50 border-amber-300'
              : 'bg-emerald-50 border-emerald-200'
          }`}
        >
          <p className="text-[11px] uppercase tracking-wider text-[#525B66]">Unassigned Vacancies</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0F294A]">
            {matrix.vacancies.length}
          </p>
        </div>
        <div
          className={`rounded-2xl p-4 border ${
            matrix.duplicateClassTeacherSections.length > 0
              ? 'bg-rose-50 border-rose-300'
              : 'bg-white border-[#0F294A]/12'
          }`}
        >
          <p className="text-[11px] uppercase tracking-wider text-[#525B66]">
            Duplicate Class Teachers
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0F294A]">
            {matrix.duplicateClassTeacherSections.length}
          </p>
        </div>
        <div
          className={`rounded-2xl p-4 border ${
            matrix.overloadedTeachers.length > 0
              ? 'bg-rose-50 border-rose-300'
              : 'bg-white border-[#0F294A]/12'
          }`}
        >
          <p className="text-[11px] uppercase tracking-wider text-[#525B66]">
            Overloaded Teachers
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0F294A]">
            {matrix.overloadedTeachers.length}
          </p>
        </div>
      </div>

      {/* Conflict Alert Banner */}
      {(matrix.duplicateClassTeacherSections.length > 0 || matrix.overloadedTeachers.length > 0) && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 space-y-1 text-rose-900">
          <p className="font-semibold inline-flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4" />
            <span>Allocation Conflicts Detected</span>
          </p>
          {matrix.duplicateClassTeacherSections.map((sec) => (
            <p key={sec.sectionId}>
              Duplicate Class Teacher in <strong>{sec.label}</strong>:{' '}
              {sec.classTeacherNames.join(', ')}
            </p>
          ))}
          {matrix.overloadedTeachers.map((t) => (
            <p key={t.teacherId}>
              Workload exceeded: <strong>{t.teacherName}</strong> ({t.weeklyPeriodsScheduled} /{' '}
              {t.maxWeeklyPeriods} periods/week)
            </p>
          ))}
        </div>
      )}

      {/* Quick Multi-Class Subject Allocation Form */}
      {!readOnly && (
        <form
          onSubmit={handleAssign}
          className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3"
        >
          <p className="font-semibold uppercase tracking-wider text-[#B68F43] inline-flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5" />
            <span>Assign / Update Teacher Subject Allocation</span>
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-[#525B66] font-semibold mb-1">Teacher</label>
              <select
                value={quickForm.teacherId}
                onChange={(e) => setQuickForm((p) => ({ ...p, teacherId: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
              >
                <option value="">Select Teacher...</option>
                {data.teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.full_name} ({t.employee_id})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[#525B66] font-semibold mb-1">Class &amp; Section</label>
              <select
                value={quickForm.sectionId}
                onChange={(e) =>
                  setQuickForm((p) => ({ ...p, sectionId: e.target.value, subjectId: '' }))
                }
                className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
              >
                <option value="">Select Section...</option>
                {data.sections.map((sec) => {
                  const cls = data.classes.find((c) => c.id === sec.class_id)?.name;
                  return (
                    <option key={sec.id} value={sec.id}>
                      {cls} – Section {sec.name}
                    </option>
                  );
                })}
              </select>
            </div>
            <div>
              <label className="block text-[#525B66] font-semibold mb-1">Subject</label>
              <select
                value={quickForm.subjectId}
                onChange={(e) => setQuickForm((p) => ({ ...p, subjectId: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
              >
                <option value="">Select Subject...</option>
                {quickSubjects.map((sb) => (
                  <option key={sb.id} value={sb.id}>
                    {sb.name}
                  </option>
                ))}
              </select>
            </div>
            <label className="inline-flex items-center gap-2 py-2 cursor-pointer font-semibold text-[#0F294A]">
              <input
                type="checkbox"
                checked={quickForm.isClassTeacher}
                onChange={(e) => setQuickForm((p) => ({ ...p, isClassTeacher: e.target.checked }))}
              />
              <span>Set as Class Teacher</span>
            </label>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#0F294A] text-white font-semibold hover:bg-[#1B4170] cursor-pointer"
            >
              Save Allocation
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar & Matrix Table */}
      <div className="bg-white border border-[#0F294A]/12 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-[#0F294A]/10 flex flex-wrap items-center justify-between gap-3 bg-[#F7F6F1]/60">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-[#0F294A]/20 bg-white font-semibold"
            >
              <option value="all">All Classes</option>
              {data.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-[#0F294A]">
              <input
                type="checkbox"
                checked={showVacanciesOnly}
                onChange={(e) => setShowVacanciesOnly(e.target.checked)}
              />
              <span>Vacancies Only ({matrix.vacancies.length})</span>
            </label>
          </div>
          <span className="font-mono text-[#525B66]">
            Showing {visibleCells.length} class-section-subject slots
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F7F6F1] border-b border-[#0F294A]/12 text-[#525B66]">
                <th className="py-2.5 px-4">Class &amp; Section</th>
                <th className="py-2.5 px-4">Subject</th>
                <th className="py-2.5 px-4">Assigned Teacher</th>
                <th className="py-2.5 px-4">Class Teacher</th>
                <th className="py-2.5 px-4">Status</th>
                {!readOnly && <th className="py-2.5 px-4 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0F294A]/10">
              {visibleCells.length === 0 ? (
                <tr>
                  <td colSpan={readOnly ? 5 : 6} className="py-6 text-center text-[#525B66]">
                    {showVacanciesOnly
                      ? 'All visible subjects have assigned teachers.'
                      : 'No class-subject slots matched your filter.'}
                  </td>
                </tr>
              ) : (
                visibleCells.map((cell) => (
                  <tr
                    key={`${cell.sectionId}-${cell.subjectId}`}
                    className={cell.isVacant ? 'bg-amber-50/60' : undefined}
                  >
                    <td className="py-2.5 px-4 font-semibold text-[#0F294A]">
                      {cell.className} – {cell.sectionName}
                    </td>
                    <td className="py-2.5 px-4">{cell.subjectName}</td>
                    <td className="py-2.5 px-4">
                      {readOnly ? (
                        cell.teacherName || <span className="text-amber-700 font-semibold">Vacant</span>
                      ) : (
                        <select
                          value={cell.teacherId || ''}
                          onChange={(e) =>
                            void handleInlineAssign(
                              cell.classId,
                              cell.sectionId,
                              cell.subjectId,
                              cell.assignmentId,
                              e.target.value,
                              cell.isClassTeacher
                            )
                          }
                          className="px-2.5 py-1 rounded border border-[#0F294A]/20 bg-white min-w-[180px]"
                        >
                          <option value="">— Vacant (Unassigned) —</option>
                          {data.teachers.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.full_name}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="py-2.5 px-4">
                      {cell.teacherId ? (
                        readOnly ? (
                          cell.isClassTeacher ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-[#B68F43]">
                              <Award className="w-3.5 h-3.5" /> Yes
                            </span>
                          ) : (
                            '—'
                          )
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              void handleInlineAssign(
                                cell.classId,
                                cell.sectionId,
                                cell.subjectId,
                                cell.assignmentId,
                                cell.teacherId!,
                                !cell.isClassTeacher
                              )
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border font-semibold cursor-pointer ${
                              cell.isClassTeacher
                                ? 'border-[#D4AD60] bg-[#D4AD60]/20 text-[#091B33]'
                                : 'border-[#0F294A]/15 text-[#525B66] hover:bg-[#F7F6F1]'
                            }`}
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>{cell.isClassTeacher ? 'Class Teacher' : 'Appoint'}</span>
                          </button>
                        )
                      ) : (
                        <span className="text-[#525B66]">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4">
                      {cell.isVacant ? (
                        <span className="inline-flex items-center gap-1 text-amber-800 font-semibold">
                          <AlertTriangle className="w-3.5 h-3.5" /> Vacant
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Assigned
                        </span>
                      )}
                    </td>
                    {!readOnly && (
                      <td className="py-2.5 px-4 text-right">
                        {cell.assignmentId && (
                          <button
                            type="button"
                            aria-label="Remove allocation"
                            onClick={() =>
                              void handleInlineAssign(
                                cell.classId,
                                cell.sectionId,
                                cell.subjectId,
                                cell.assignmentId,
                                '',
                                false
                              )
                            }
                            className="p-1.5 rounded text-rose-700 hover:bg-rose-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Teacher Workload Summary */}
      <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3">
        <h3 className="font-serif text-lg font-semibold text-[#0F294A] inline-flex items-center gap-2">
          <Users className="w-4 h-4 text-[#B68F43]" />
          <span>Teacher Multi-Class Workload Summary</span>
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {matrix.teacherWorkloads.map((w) => (
            <div
              key={w.teacherId}
              className={`rounded-xl p-3.5 border ${
                w.isOverloaded
                  ? 'border-rose-300 bg-rose-50/70'
                  : 'border-[#0F294A]/10 bg-[#F7F6F1]'
              }`}
            >
              <div className="flex items-center justify-between">
                <p className="font-semibold text-[#0F294A]">{w.teacherName}</p>
                <span
                  className={`font-mono font-bold ${
                    w.isOverloaded ? 'text-rose-700' : 'text-[#1B4170]'
                  }`}
                >
                  {w.weeklyPeriodsScheduled}/{w.maxWeeklyPeriods}p
                </span>
              </div>
              <p className="text-[#525B66] mt-1">
                {w.assignedSectionsCount} section(s) · {w.assignedSubjectsCount} subject slot(s)
              </p>
              {w.classTeacherOfSectionIds.length > 0 && (
                <p className="text-[#B68F43] font-semibold mt-0.5">
                  Class Teacher:{' '}
                  {w.classTeacherOfSectionIds
                    .map((sid) => {
                      const sec = data.sections.find((s) => s.id === sid);
                      const cls = data.classes.find((c) => c.id === sec?.class_id);
                      return `${cls?.name || ''}-${sec?.name || sid}`;
                    })
                    .join(', ')}
                </p>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
