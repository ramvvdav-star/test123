import type { ErpDatabase } from '../shared/types.ts';

export interface EarlyWarningAlert {
  student_id: string;
  student_name: string;
  class_section: string;
  severity: 'High' | 'Moderate';
  flags: string[];
  latest_math_or_avg: number | null;
  absences_recent: number;
  missing_homework: number;
  recommended_action: string;
}

export function computeAcademicEarlyWarnings(db: ErpDatabase): EarlyWarningAlert[] {
  const alerts: EarlyWarningAlert[] = [];

  for (const student of db.students.filter((s) => s.status === 'Active')) {
    const cls = db.classes.find((c) => c.id === student.class_id)?.name ?? '';
    const sec = db.sections.find((s) => s.id === student.section_id)?.name ?? '';
    const flags: string[] = [];

    const studentAtt = db.attendance.filter((a) => a.student_id === student.id);
    const absences = studentAtt.filter((a) => a.status === 'Absent').length;
    if (absences >= 2) {
      flags.push(`${absences} absences logged in current cycle`);
    }

    // Detect declining marks trend across chronological exams in the same subject
    const studentMarks = db.exam_marks
      .filter((m) => m.student_id === student.id)
      .map((m) => ({ ...m, exam: db.exams.find((e) => e.id === m.exam_id) }))
      .filter((m) => m.exam);

    const bySubject = new Map<string, Array<{ date: string; pct: number }>>();
    for (const m of studentMarks) {
      if (!m.exam) continue;
      const pct = Math.round((m.marks_obtained / m.exam.max_marks) * 100);
      const arr = bySubject.get(m.exam.subject) ?? [];
      arr.push({ date: m.exam.exam_date, pct });
      bySubject.set(m.exam.subject, arr);
    }

    for (const [subj, entries] of bySubject.entries()) {
      entries.sort((a, b) => a.date.localeCompare(b.date));
      if (entries.length >= 2) {
        const delta = entries[entries.length - 1].pct - entries[0].pct;
        if (delta <= -15) {
          flags.push(`${subj} declined ${Math.abs(delta)} pts (${entries[0].pct}% -> ${entries[entries.length - 1].pct}%)`);
        }
      }
      const latest = entries[entries.length - 1];
      if (latest && latest.pct < 40) {
        flags.push(`Below passing threshold in ${subj} (${latest.pct}%)`);
      }
    }

    // Missing homework
    const sectionHw = db.homework.filter((h) => h.section_id === student.section_id);
    const missingHw = sectionHw.filter(
      (h) => !h.submissions.some((sub) => sub.student_id === student.id)
    ).length;
    if (missingHw >= 2) {
      flags.push(`${missingHw} pending homework submissions`);
    }

    if (flags.length > 0) {
      const avg =
        studentMarks.length > 0
          ? Math.round(
              studentMarks.reduce(
                (s, m) => s + (m.exam ? (m.marks_obtained / m.exam.max_marks) * 100 : 0),
                0
              ) / studentMarks.length
            )
          : null;
      const highSeverity = absences >= 3 || flags.some((f) => f.includes('Below passing') || f.includes('declined'));
      alerts.push({
        student_id: student.id,
        student_name: student.full_name,
        class_section: `${cls} - ${sec}`,
        severity: highSeverity ? 'High' : 'Moderate',
        flags,
        latest_math_or_avg: avg,
        absences_recent: absences,
        missing_homework: missingHw,
        recommended_action: highSeverity
          ? 'Schedule immediate guardian PTM and assign remedial mentoring plan.'
          : 'Notify class teacher for weekly check-in and homework follow-up.',
      });
    }
  }

  return alerts.sort((a, b) => (a.severity === 'High' ? -1 : 1) - (b.severity === 'High' ? -1 : 1));
}
