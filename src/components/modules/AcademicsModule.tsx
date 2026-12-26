import React, { useState } from 'react';
import { CalendarDays, CheckSquare } from 'lucide-react';
import { apiRequest, type PortalBootstrapPayload } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { EmptyState, SectionHeading, StatusText } from '../DataPrimitives';

interface Props {
  section: 'early-warning' | 'attendance' | 'timetable' | 'homework' | 'exams';
  data: PortalBootstrapPayload;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function AcademicsModule({ section, data, onRefresh, onNotify }: Props) {
  const { session } = data;
  const teacherSections =
    session.role === 'teacher'
      ? data.sections.filter((s) => session.assigned_section_ids.includes(s.id))
      : data.sections;

  const [selectedSectionId, setSelectedSectionId] = useState(teacherSections[0]?.id ?? data.sections[0]?.id ?? '');
  const [attDate, setAttDate] = useState(new Date().toISOString().slice(0, 10));
  const [draftStatus, setDraftStatus] = useState<Record<string, 'Present' | 'Absent' | 'Late'>>({});
  const [busy, setBusy] = useState(false);

  // Homework state
  const [hwTitle, setHwTitle] = useState('');
  const [hwDesc, setHwDesc] = useState('');
  const [hwSubject, setHwSubject] = useState('Mathematics');
  const [hwDue, setHwDue] = useState(new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10));

  // Timetable generator state
  const [ttResult, setTtResult] = useState<{ ok: boolean; summary: string; conflicts: string[]; slots: any[] } | null>(null);

  // Exam marks state
  const [examId, setExamId] = useState(data.exams.find((e) => !e.marks_locked)?.id ?? data.exams[0]?.id ?? '');
  const [marksStudentId, setMarksStudentId] = useState(data.students[0]?.id ?? '');
  const [marksVal, setMarksVal] = useState('78');

  const sectionStudents = data.students.filter((s) => s.section_id === selectedSectionId);

  async function handleBulkAttendanceSave() {
    setBusy(true);
    try {
      const entries = sectionStudents.map((s) => {
        const current = data.attendance.find((a) => a.student_id === s.id && a.date === attDate);
        return {
          student_id: s.id,
          status: draftStatus[s.id] ?? current?.status ?? 'Present',
          remarks: '',
        };
      });
      await apiRequest('/api/attendance/bulk', {
        method: 'POST',
        body: JSON.stringify({ section_id: selectedSectionId, date: attDate, entries }),
      });
      onNotify('success', `Saved attendance for ${entries.length} students on ${attDate}.`);
      setDraftStatus({});
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateHomework(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/homework', {
        method: 'POST',
        body: JSON.stringify({
          title: hwTitle,
          description: hwDesc,
          subject: hwSubject,
          section_id: selectedSectionId,
          due_date: hwDue,
        }),
      });
      onNotify('success', 'Homework assigned to selected class section.');
      setHwTitle('');
      setHwDesc('');
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateTimetable(commit: boolean) {
    setBusy(true);
    try {
      const res = await apiRequest('/api/timetable/generate', {
        method: 'POST',
        body: JSON.stringify({
          section_id: selectedSectionId,
          commit,
          max_periods_per_teacher_per_day: 4,
          subject_requirements: [
            { subject: 'Mathematics', teacher_id: 'tch-1', periods_per_week: 5 },
            { subject: 'Science', teacher_id: 'tch-2', periods_per_week: 4, requires_lab: true, lab_room: 'Physics Lab' },
            { subject: 'English', teacher_id: 'tch-3', periods_per_week: 4 },
            { subject: 'Computer Science', teacher_id: 'tch-4', periods_per_week: 3, requires_lab: true, lab_room: 'CS Lab 1' },
          ],
        }),
      });
      setTtResult(res);
      onNotify(res.ok ? 'success' : 'info', res.summary);
      if (commit && res.ok) await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveMark(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/exams/marks', {
        method: 'POST',
        body: JSON.stringify({
          exam_id: examId,
          student_id: marksStudentId,
          marks_obtained: Number(marksVal),
        }),
      });
      onNotify('success', 'Exam mark validated and saved.');
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  if (section === 'early-warning') {
    return (
      <div className="space-y-6">
        <SectionHeading
          title="Academic Early Warning System"
          description="Automatically surfaces students with declining exam scores, repeated absences, or missing homework so leadership can intervene before term-end."
        />
        {data.early_warnings.length === 0 ? (
          <EmptyState
            title="No Active Academic Warnings"
            description="All students currently meet attendance, marks trend, and homework thresholds."
          />
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#0D1E35]">
            {data.early_warnings.map((w) => (
              <div key={w.student_id} className="p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">
                      {w.student_name}
                    </h3>
                    <span className="text-xs text-slate-500">{w.class_section}</span>
                    <StatusText label={`${w.severity} Priority`} />
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {w.flags.join(' · ')}
                  </p>
                  <p className="text-xs text-[#8A6A2C] dark:text-[#E5C989]">
                    Recommended action: {w.recommended_action}
                  </p>
                </div>
                <div className="flex items-center gap-6 text-xs font-mono shrink-0 tabular-nums">
                  <div>
                    <p className="text-slate-400">Exam Avg</p>
                    <p className="text-sm font-semibold text-[#0B1F3A] dark:text-white">
                      {w.latest_math_or_avg !== null ? `${w.latest_math_or_avg}%` : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Absences</p>
                    <p className="text-sm font-semibold text-red-700 dark:text-red-400">
                      {w.absences_recent}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (section === 'attendance') {
    return (
      <div className="space-y-6">
        <SectionHeading
          title="Bulk Class Attendance"
          description={
            session.role === 'teacher'
              ? 'Scoped strictly to your assigned sections. Mark all students in one screen and submit.'
              : 'Review and record daily attendance across school sections.'
          }
          action={
            <button
              type="button"
              disabled={busy}
              onClick={handleBulkAttendanceSave}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-[#0B1F3A] text-white hover:bg-[#152D4F] dark:bg-[#B48A3E] dark:text-[#0B1F3A] whitespace-nowrap shrink-0"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              Save Attendance
            </button>
          }
        />

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedSectionId}
            onChange={(e) => setSelectedSectionId(e.target.value)}
            className="px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0D1E35]"
          >
            {teacherSections.map((sec) => {
              const cls = data.classes.find((c) => c.id === sec.class_id);
              return (
                <option key={sec.id} value={sec.id}>
                  {cls?.name} — Section {sec.name}
                </option>
              );
            })}
          </select>
          <input
            type="date"
            value={attDate}
            onChange={(e) => setAttDate(e.target.value)}
            className="px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0D1E35]"
          />
          <button
            type="button"
            onClick={() => {
              const next: Record<string, 'Present'> = {};
              sectionStudents.forEach((s) => {
                next[s.id] = 'Present';
              });
              setDraftStatus(next);
            }}
            className="px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            Mark All Present
          </button>
        </div>

        <div className="overflow-x-auto bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500">
                <th className="px-4 py-3">Roll</th>
                <th className="px-4 py-3">Student</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {sectionStudents.map((stu) => {
                const saved = data.attendance.find((a) => a.student_id === stu.id && a.date === attDate);
                const status = draftStatus[stu.id] ?? saved?.status ?? 'Present';
                return (
                  <tr key={stu.id}>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500">{stu.roll_number}</td>
                    <td className="px-4 py-3 font-medium text-[#0B1F3A] dark:text-white">
                      {stu.full_name}
                      <span className="ml-2 text-xs font-mono text-slate-400">{stu.admission_number}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {saved?.source ?? 'Pending save'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-900 rounded-md">
                        {(['Present', 'Late', 'Absent'] as const).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setDraftStatus((prev) => ({ ...prev, [stu.id]: opt }))}
                            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                              status === opt
                                ? opt === 'Absent'
                                  ? 'bg-red-700 text-white'
                                  : opt === 'Late'
                                    ? 'bg-amber-600 text-white'
                                    : 'bg-emerald-700 text-white'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (section === 'timetable') {
    const slots = data.timetable_slots.filter((s) => s.section_id === selectedSectionId);
    const canGenerate = ['super_admin', 'admin', 'principal'].includes(session.role);
    return (
      <div className="space-y-6">
        <SectionHeading
          title="Constraint-Based Timetable Scheduler"
          description="Prevents teacher double-booking, enforces lab room availability, respects max periods/day limits, and explains exact conflicts when infeasible."
          action={
            canGenerate ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleGenerateTimetable(false)}
                  className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 whitespace-nowrap"
                >
                  <CalendarDays className="w-3.5 h-3.5" />
                  Preview Plan
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleGenerateTimetable(true)}
                  className="px-3 py-2 text-xs font-semibold rounded-md bg-[#0B1F3A] text-white hover:bg-[#152D4F] dark:bg-[#B48A3E] dark:text-[#0B1F3A] whitespace-nowrap"
                >
                  Generate & Publish
                </button>
              </div>
            ) : undefined
          }
        />

        <select
          value={selectedSectionId}
          onChange={(e) => setSelectedSectionId(e.target.value)}
          className="px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0D1E35]"
        >
          {data.sections.map((sec) => {
            const cls = data.classes.find((c) => c.id === sec.class_id);
            return (
              <option key={sec.id} value={sec.id}>
                {cls?.name} — Section {sec.name} ({sec.room_number})
              </option>
            );
          })}
        </select>

        {ttResult && (
          <div className="p-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1E35] rounded-lg space-y-1 text-xs">
            <p className="font-semibold text-[#0B1F3A] dark:text-white">{ttResult.summary}</p>
            {ttResult.conflicts.map((c, i) => (
              <p key={i} className="text-red-700 dark:text-red-400">
                Conflict: {c}
              </p>
            ))}
          </div>
        )}

        <div className="overflow-x-auto bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="px-4 py-3 font-semibold">Day</th>
                <th className="px-4 py-3 font-semibold">Period</th>
                <th className="px-4 py-3 font-semibold">Subject</th>
                <th className="px-4 py-3 font-semibold">Teacher</th>
                <th className="px-4 py-3 font-semibold">Room</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {(ttResult?.slots?.length ? ttResult.slots : slots).map((slot) => (
                <tr key={slot.id}>
                  <td className="px-4 py-2.5 font-medium text-[#0B1F3A] dark:text-white">{slot.day}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-500">
                    P{slot.period} · {slot.time_range}
                  </td>
                  <td className="px-4 py-2.5 font-medium text-[#0B1F3A] dark:text-white">
                    {slot.subject} {slot.is_lab ? '(Lab)' : ''}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{slot.teacher_name}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-500">{slot.room}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (section === 'homework') {
    const canAssign = ['super_admin', 'admin', 'principal', 'teacher'].includes(session.role);
    return (
      <div className="space-y-6">
        <SectionHeading
          title="Homework & Submissions"
          description="Assign coursework to authorized sections and track student submissions."
        />
        {canAssign && (
          <form
            onSubmit={handleCreateHomework}
            className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
          >
            <div className="grid sm:grid-cols-3 gap-3">
              <input
                required
                value={hwTitle}
                onChange={(e) => setHwTitle(e.target.value)}
                placeholder="Assignment title"
                className="px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
              />
              <input
                required
                value={hwSubject}
                onChange={(e) => setHwSubject(e.target.value)}
                placeholder="Subject"
                className="px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
              />
              <input
                type="date"
                value={hwDue}
                onChange={(e) => setHwDue(e.target.value)}
                className="px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
              />
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                value={hwDesc}
                onChange={(e) => setHwDesc(e.target.value)}
                placeholder="Instructions for students"
                className="flex-1 px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
              />
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold rounded-md bg-[#0B1F3A] text-white hover:bg-[#152D4F] dark:bg-[#B48A3E] dark:text-[#0B1F3A] whitespace-nowrap"
              >
                Assign Homework
              </button>
            </div>
          </form>
        )}

        <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#0D1E35]">
          {data.homework.map((hw) => (
            <div key={hw.id} className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">{hw.title}</h3>
                <p className="text-xs text-slate-500">
                  {hw.subject} · {hw.teacher_name} · Due {formatDate(hw.due_date)}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">{hw.description}</p>
              </div>
              <span className="text-xs font-mono text-slate-500 whitespace-nowrap tabular-nums">
                {hw.submissions.length} submitted
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Examinations & Marks Entry
  const canEditMarks = ['super_admin', 'admin', 'principal', 'teacher'].includes(session.role);
  return (
    <div className="space-y-6">
      <SectionHeading
        title="Examinations & Marks Ledger"
        description="Validated marks entry enforces maximum-marks bounds and locks published exam cycles from accidental modification."
      />
      {canEditMarks && (
        <form
          onSubmit={handleSaveMark}
          className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col sm:flex-row sm:items-end gap-3"
        >
          <label className="flex-1 space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Exam</span>
            <select
              value={examId}
              onChange={(e) => setExamId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
            >
              {data.exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name} — {ex.subject} (Max {ex.max_marks}){ex.marks_locked ? ' [Locked]' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="flex-1 space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Student</span>
            <select
              value={marksStudentId}
              onChange={(e) => setMarksStudentId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
            >
              {data.students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name}
                </option>
              ))}
            </select>
          </label>
          <label className="w-28 space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Marks</span>
            <input
              type="number"
              min={0}
              max={100}
              required
              value={marksVal}
              onChange={(e) => setMarksVal(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221]"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 text-xs font-semibold rounded-md bg-[#0B1F3A] text-white hover:bg-[#152D4F] dark:bg-[#B48A3E] dark:text-[#0B1F3A] whitespace-nowrap"
          >
            Save Mark
          </button>
        </form>
      )}

      <div className="overflow-x-auto bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <th className="px-4 py-3 font-semibold">Exam & Subject</th>
              <th className="px-4 py-3 font-semibold">Student</th>
              <th className="px-4 py-3 text-right font-semibold">Score</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold">Remarks</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {data.exam_marks.map((m) => {
              const ex = data.exams.find((e) => e.id === m.exam_id);
              const stu = data.students.find((s) => s.id === m.student_id);
              const passed = ex ? m.marks_obtained >= ex.pass_marks : true;
              return (
                <tr key={m.id}>
                  <td className="px-4 py-2.5 text-[#0B1F3A] dark:text-white font-medium">
                    {ex?.name} · {ex?.subject}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                    {stu?.full_name ?? m.student_id}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                    {m.marks_obtained}/{ex?.max_marks ?? 100}
                  </td>
                  <td className="px-4 py-2.5">
                    <StatusText label={passed ? 'Pass' : 'Needs Support'} />
                  </td>
                  <td className="px-4 py-2.5 text-slate-500">{m.remarks || '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
