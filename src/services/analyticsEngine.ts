import type { SchoolDatabaseSnapshot } from '../types/school';
import { getAssignmentRemaining, roundCurrency } from './accountingEngine';

export type AnalyticsGranularity = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface AnalyticsFilter {
  granularity: AnalyticsGranularity;
  classId: string; // 'all' or class id
  sectionId: string; // 'all' or section id
  startDate: string;
  endDate: string;
  examId: string; // 'all' or exam id
}

export interface ComputedAnalytics {
  attendanceSummary: {
    totalRecords: number;
    present: number;
    absent: number;
    late: number;
    presentRate: number;
  };
  attendanceTrend: Array<{ label: string; presentRate: number; total: number }>;
  classSectionAttendance: Array<{
    key: string;
    label: string;
    presentRate: number;
    present: number;
    total: number;
  }>;
  subjectPerformance: Array<{
    subjectId: string;
    subjectName: string;
    averagePct: number;
    passRate: number;
    entries: number;
  }>;
  studentComparisons: Array<{
    studentId: string;
    studentName: string;
    className: string;
    averagePct: number;
    attendancePct: number;
    totalMarks: number;
    maxMarks: number;
  }>;
  feeMonthlyTrend: Array<{
    label: string;
    collected: number;
    expenses: number;
  }>;
  feeTotals: {
    billed: number;
    collected: number;
    outstanding: number;
    collectionRate: number;
    totalExpenses: number;
    netSurplus: number;
  };
  admissionsStats: {
    enquiriesCount: number;
    applicationsCount: number;
    approvedCount: number;
    enrolledStudents: number;
    byStatus: Array<{ label: string; count: number }>;
    byClass: Array<{ label: string; count: number }>;
  };
  teacherAnalytics: Array<{
    teacherId: string;
    teacherName: string;
    weeklyPeriods: number;
    substitutionsHandled: number;
    avgMarksPct: number;
    statusToday: string;
  }>;
  employeeAttendanceStats: Array<{ label: string; count: number }>;
  academicYearComparison: Array<{
    year: string;
    examsCount: number;
    avgScorePct: number;
    feeBilled: number;
    feeCollected: number;
  }>;
}

function inDateRange(dateStr: string, startDate: string, endDate: string): boolean {
  const clean = dateStr.slice(0, 10);
  if (startDate && clean < startDate) return false;
  if (endDate && clean > endDate) return false;
  return true;
}

function getBucketKey(dateStr: string, granularity: AnalyticsGranularity): string {
  const clean = dateStr.slice(0, 10);
  if (granularity === 'daily') return clean;
  if (granularity === 'yearly') return clean.slice(0, 4);
  if (granularity === 'monthly') return clean.slice(0, 7);
  // weekly: ISO-like week bucket YYYY-Www
  const d = new Date(`${clean}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return clean.slice(0, 7);
  const startOfYear = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const diffDays = Math.floor((d.getTime() - startOfYear.getTime()) / 86400000);
  const week = Math.floor(diffDays / 7) + 1;
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export function computeSchoolAnalytics(
  data: SchoolDatabaseSnapshot,
  filter: AnalyticsFilter
): ComputedAnalytics {
  const classMap = new Map(data.classes.map((c) => [c.id, c.name]));
  const sectionMap = new Map(data.sections.map((s) => [s.id, s]));
  const subjectMap = new Map(data.subjects.map((s) => [s.id, s]));

  // 1. Attendance Analytics (dynamic)
  const filteredAttendance = data.attendance.filter((a) => {
    if (filter.classId !== 'all' && a.class_id !== filter.classId) return false;
    if (filter.sectionId !== 'all' && a.section_id !== filter.sectionId) return false;
    return inDateRange(a.date, filter.startDate, filter.endDate);
  });

  const presentCount = filteredAttendance.filter((a) => a.status === 'Present').length;
  const lateCount = filteredAttendance.filter((a) => a.status === 'Late').length;
  const absentCount = filteredAttendance.filter((a) => a.status === 'Absent').length;
  const attTotal = filteredAttendance.length;
  const presentRate = attTotal > 0 ? Math.round(((presentCount + lateCount) / attTotal) * 100) : 0;

  const trendBuckets = new Map<string, { attended: number; total: number }>();
  for (const a of filteredAttendance) {
    const key = getBucketKey(a.date, filter.granularity);
    const cur = trendBuckets.get(key) || { attended: 0, total: 0 };
    cur.total += 1;
    if (a.status === 'Present' || a.status === 'Late') cur.attended += 1;
    trendBuckets.set(key, cur);
  }
  const attendanceTrend = Array.from(trendBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, v]) => ({
      label,
      presentRate: v.total > 0 ? Math.round((v.attended / v.total) * 100) : 0,
      total: v.total,
    }));

  // Class & section attendance breakdown
  const classSecBuckets = new Map<string, { label: string; present: number; total: number }>();
  for (const a of filteredAttendance) {
    const sec = sectionMap.get(a.section_id);
    const clsName = classMap.get(a.class_id) || a.class_id;
    const key = `${a.class_id}::${a.section_id}`;
    const label = `${clsName} (${sec?.name || a.section_id})`;
    const cur = classSecBuckets.get(key) || { label, present: 0, total: 0 };
    cur.total += 1;
    if (a.status === 'Present' || a.status === 'Late') cur.present += 1;
    classSecBuckets.set(key, cur);
  }
  const classSectionAttendance = Array.from(classSecBuckets.entries()).map(([key, v]) => ({
    key,
    label: v.label,
    presentRate: v.total > 0 ? Math.round((v.present / v.total) * 100) : 0,
    present: v.present,
    total: v.total,
  }));

  // 2. Subject & Student Performance (dynamic)
  const targetStudentIds = new Set(
    data.students
      .filter((s) => {
        if (filter.classId !== 'all' && s.class_id !== filter.classId) return false;
        if (filter.sectionId !== 'all' && s.section_id !== filter.sectionId) return false;
        return true;
      })
      .map((s) => s.id)
  );

  const filteredMarks = data.marks.filter((m) => {
    if (!targetStudentIds.has(m.student_id)) return false;
    if (filter.examId !== 'all' && m.examination_id !== filter.examId) return false;
    return true;
  });

  const subjBuckets = new Map<string, { sumPct: number; passed: number; count: number }>();
  const stuMarkBuckets = new Map<string, { obtained: number; max: number }>();
  for (const m of filteredMarks) {
    const pct = m.max_marks > 0 ? (m.marks_obtained / m.max_marks) * 100 : 0;
    const sb = subjBuckets.get(m.subject_id) || { sumPct: 0, passed: 0, count: 0 };
    sb.sumPct += pct;
    sb.count += 1;
    if (pct >= 33) sb.passed += 1;
    subjBuckets.set(m.subject_id, sb);

    const smb = stuMarkBuckets.get(m.student_id) || { obtained: 0, max: 0 };
    smb.obtained += m.marks_obtained;
    smb.max += m.max_marks;
    stuMarkBuckets.set(m.student_id, smb);
  }

  const subjectPerformance = Array.from(subjBuckets.entries()).map(([subjectId, v]) => {
    const sub = subjectMap.get(subjectId);
    const clsName = sub ? classMap.get(sub.class_id) : '';
    return {
      subjectId,
      subjectName: sub ? `${sub.name}${clsName ? ` (${clsName})` : ''}` : subjectId,
      averagePct: v.count > 0 ? Math.round(v.sumPct / v.count) : 0,
      passRate: v.count > 0 ? Math.round((v.passed / v.count) * 100) : 0,
      entries: v.count,
    };
  });

  const studentComparisons = data.students
    .filter((s) => targetStudentIds.has(s.id))
    .map((s) => {
      const mSum = stuMarkBuckets.get(s.id) || { obtained: 0, max: 0 };
      const sAtt = data.attendance.filter((a) => a.student_id === s.id);
      const sPresent = sAtt.filter((a) => a.status === 'Present' || a.status === 'Late').length;
      return {
        studentId: s.id,
        studentName: s.full_name,
        className: `${classMap.get(s.class_id) || s.class_id} – ${sectionMap.get(s.section_id)?.name || ''}`,
        averagePct: mSum.max > 0 ? Math.round((mSum.obtained / mSum.max) * 100) : 0,
        attendancePct: sAtt.length > 0 ? Math.round((sPresent / sAtt.length) * 100) : 0,
        totalMarks: mSum.obtained,
        maxMarks: mSum.max,
      };
    })
    .sort((a, b) => b.averagePct - a.averagePct);

  // 3. Fee Collection, Dues & Expenses (dynamic)
  const assignmentsFiltered = data.studentFeeAssignments.filter((a) =>
    targetStudentIds.has(a.student_id)
  );
  const billed = roundCurrency(
    assignmentsFiltered.reduce(
      (sum, a) => sum + Math.max(0, a.base_amount + a.late_fee_amount - a.discount_amount),
      0
    )
  );
  const collected = roundCurrency(assignmentsFiltered.reduce((sum, a) => sum + a.amount_paid, 0));
  const outstanding = roundCurrency(
    assignmentsFiltered.reduce((sum, a) => sum + getAssignmentRemaining(a), 0)
  );

  const validExpenses = (data.expenses || []).filter(
    (e) =>
      e.approval_status !== 'Rejected' &&
      inDateRange(e.expense_date, filter.startDate, filter.endDate)
  );
  const totalExpenses = roundCurrency(validExpenses.reduce((sum, e) => sum + e.amount, 0));

  const financeBuckets = new Map<string, { collected: number; expenses: number }>();
  for (const rcp of data.feeReceipts) {
    if (rcp.status !== 'Issued' || !targetStudentIds.has(rcp.student_id)) continue;
    if (!inDateRange(rcp.payment_date, filter.startDate, filter.endDate)) continue;
    const key = getBucketKey(rcp.payment_date, filter.granularity === 'daily' ? 'monthly' : filter.granularity);
    const cur = financeBuckets.get(key) || { collected: 0, expenses: 0 };
    cur.collected = roundCurrency(cur.collected + rcp.total_paid);
    financeBuckets.set(key, cur);
  }
  for (const exp of validExpenses) {
    const key = getBucketKey(exp.expense_date, filter.granularity === 'daily' ? 'monthly' : filter.granularity);
    const cur = financeBuckets.get(key) || { collected: 0, expenses: 0 };
    cur.expenses = roundCurrency(cur.expenses + exp.amount);
    financeBuckets.set(key, cur);
  }

  const feeMonthlyTrend = Array.from(financeBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, v]) => ({ label, collected: v.collected, expenses: v.expenses }));

  // 4. Admissions & Enrollment (dynamic)
  const appStatusMap = new Map<string, number>();
  for (const app of data.admissionApplications) {
    appStatusMap.set(app.status, (appStatusMap.get(app.status) || 0) + 1);
  }
  const classEnrollMap = new Map<string, number>();
  for (const stu of data.students.filter((s) => s.is_active)) {
    const label = classMap.get(stu.class_id) || stu.class_id;
    classEnrollMap.set(label, (classEnrollMap.get(label) || 0) + 1);
  }

  // 5. Teacher Performance Analytics
  const teacherAnalytics = data.teachers.map((t) => {
    const weeklyPeriods = data.timetable.filter((s) => s.teacher_id === t.id).length;
    const substitutionsHandled = (data.substituteAssignments || []).filter(
      (sub) => sub.substitute_teacher_id === t.id && sub.status !== 'Cancelled'
    ).length;
    const teacherSubjectIds = new Set(
      data.teacherAssignments.filter((ta) => ta.teacher_id === t.id).map((ta) => ta.subject_id)
    );
    const tMarks = data.marks.filter(
      (m) => m.entered_by_teacher_id === t.id || teacherSubjectIds.has(m.subject_id)
    );
    const avgMarksPct =
      tMarks.length > 0
        ? Math.round(
            tMarks.reduce(
              (sum, m) => sum + (m.max_marks > 0 ? (m.marks_obtained / m.max_marks) * 100 : 0),
              0
            ) / tMarks.length
          )
        : 0;
    return {
      teacherId: t.id,
      teacherName: t.full_name,
      weeklyPeriods,
      substitutionsHandled,
      avgMarksPct,
      statusToday: t.attendance_status_today,
    };
  });

  // 6. Employee Attendance Statistics
  const empAttMap = new Map<string, number>();
  for (const ea of data.employeeAttendance) {
    if (!inDateRange(ea.date, filter.startDate, filter.endDate)) continue;
    empAttMap.set(ea.status, (empAttMap.get(ea.status) || 0) + 1);
  }
  const employeeAttendanceStats = ['Present', 'Late', 'Half-Day', 'Absent', 'On Leave'].map(
    (label) => ({ label, count: empAttMap.get(label) || 0 })
  );

  // 7. Academic Year Comparison
  const academicYearComparison = data.academicSessions.map((sess) => {
    const yearExams = data.examinations.filter((e) => e.academic_year === sess.name);
    const examIds = new Set(yearExams.map((e) => e.id));
    const yearMarks = data.marks.filter((m) => examIds.has(m.examination_id));
    const avgScorePct =
      yearMarks.length > 0
        ? Math.round(
            yearMarks.reduce(
              (sum, m) => sum + (m.max_marks > 0 ? (m.marks_obtained / m.max_marks) * 100 : 0),
              0
            ) / yearMarks.length
          )
        : 0;
    const sessAssign = data.studentFeeAssignments.filter(
      (a) => a.academic_session_id === sess.id
    );
    const feeBilled = roundCurrency(
      sessAssign.reduce(
        (sum, a) => sum + Math.max(0, a.base_amount + a.late_fee_amount - a.discount_amount),
        0
      )
    );
    const feeCollected = roundCurrency(sessAssign.reduce((sum, a) => sum + a.amount_paid, 0));
    return {
      year: sess.name,
      examsCount: yearExams.length,
      avgScorePct,
      feeBilled,
      feeCollected,
    };
  });

  return {
    attendanceSummary: {
      totalRecords: attTotal,
      present: presentCount,
      absent: absentCount,
      late: lateCount,
      presentRate,
    },
    attendanceTrend,
    classSectionAttendance,
    subjectPerformance,
    studentComparisons,
    feeMonthlyTrend,
    feeTotals: {
      billed,
      collected,
      outstanding,
      collectionRate: billed > 0 ? Math.round((collected / billed) * 100) : 0,
      totalExpenses,
      netSurplus: roundCurrency(collected - totalExpenses),
    },
    admissionsStats: {
      enquiriesCount: data.admissionEnquiries.length,
      applicationsCount: data.admissionApplications.length,
      approvedCount: data.admissionApplications.filter((a) => a.status === 'Approved').length,
      enrolledStudents: data.students.filter((s) => s.is_active).length,
      byStatus: Array.from(appStatusMap.entries()).map(([label, count]) => ({ label, count })),
      byClass: Array.from(classEnrollMap.entries()).map(([label, count]) => ({ label, count })),
    },
    teacherAnalytics,
    employeeAttendanceStats,
    academicYearComparison,
  };
}

export function buildAnalyticsCsv(analytics: ComputedAnalytics, includeFinancePnl: boolean): string {
  const lines: string[] = [];
  lines.push('ROYAL INTERNATIONAL SCHOOL - DYNAMIC ANALYTICS REPORT');
  lines.push('');
  lines.push('SECTION,LABEL,METRIC_1,METRIC_2,METRIC_3');
  lines.push(
    `Attendance Summary,All Filtered Records,Present=${analytics.attendanceSummary.present},Absent=${analytics.attendanceSummary.absent},Rate=${analytics.attendanceSummary.presentRate}%`
  );
  for (const row of analytics.classSectionAttendance) {
    lines.push(`Class Attendance,"${row.label}",Present=${row.present},Total=${row.total},Rate=${row.presentRate}%`);
  }
  for (const row of analytics.subjectPerformance) {
    lines.push(`Subject Performance,"${row.subjectName}",Avg=${row.averagePct}%,PassRate=${row.passRate}%,Entries=${row.entries}`);
  }
  for (const row of analytics.studentComparisons) {
    lines.push(`Student Comparison,"${row.studentName}",Class="${row.className}",Marks=${row.averagePct}%,Attendance=${row.attendancePct}%`);
  }
  if (includeFinancePnl) {
    lines.push(
      `Finance Summary,Overall,Billed=${analytics.feeTotals.billed},Collected=${analytics.feeTotals.collected},Expenses=${analytics.feeTotals.totalExpenses}`
    );
  }
  return lines.join('\n');
}

export interface EarlyWarningAlert {
  studentId: string;
  studentName: string;
  admissionNumber: string;
  classLabel: string;
  riskLevel: 'High' | 'Watch';
  attendancePct: number;
  absentCount: number;
  latestExamAvgPct: number | null;
  scoreDropPct: number;
  missingHomeworkCount: number;
  reasons: string[];
  recommendedAction: string;
}

export function computeEarlyWarningAlerts(
  data: SchoolDatabaseSnapshot,
  referenceDateIso: string = new Date().toISOString().slice(0, 10)
): EarlyWarningAlert[] {
  const classMap = new Map(data.classes.map((c) => [c.id, c.name]));
  const sectionMap = new Map(data.sections.map((s) => [s.id, s.name]));
  const examsOrdered = [...data.examinations].sort((a, b) =>
    a.start_date.localeCompare(b.start_date)
  );
  const latestExam = examsOrdered[examsOrdered.length - 1];
  const prevExam = examsOrdered.length >= 2 ? examsOrdered[examsOrdered.length - 2] : null;

  const alerts: EarlyWarningAlert[] = [];

  for (const stu of data.students) {
    if (!stu.is_active) continue;

    const sAtt = data.attendance.filter((a) => a.student_id === stu.id);
    const absentCount = sAtt.filter((a) => a.status === 'Absent').length;
    const attendedCount = sAtt.filter((a) => a.status === 'Present' || a.status === 'Late').length;
    const attendancePct =
      sAtt.length > 0 ? Math.round((attendedCount / sAtt.length) * 100) : 100;

    const avgForExam = (examId: string): number | null => {
      const rows = data.marks.filter(
        (m) => m.student_id === stu.id && m.examination_id === examId && m.max_marks > 0
      );
      if (rows.length === 0) return null;
      const sum = rows.reduce((acc, m) => acc + (m.marks_obtained / m.max_marks) * 100, 0);
      return Math.round(sum / rows.length);
    };

    const latestAvg = latestExam ? avgForExam(latestExam.id) : null;
    const prevAvg = prevExam ? avgForExam(prevExam.id) : null;
    const scoreDropPct =
      latestAvg !== null && prevAvg !== null && prevAvg > latestAvg ? prevAvg - latestAvg : 0;

    const overdueHomework = data.homework.filter(
      (hw) =>
        hw.class_id === stu.class_id &&
        hw.section_id === stu.section_id &&
        hw.due_date <= referenceDateIso
    );
    const submittedIds = new Set(
      data.homeworkSubmissions
        .filter((sub) => sub.student_id === stu.id)
        .map((sub) => sub.homework_id)
    );
    const missingHomeworkCount = overdueHomework.filter((hw) => !submittedIds.has(hw.id)).length;

    const reasons: string[] = [];
    let score = 0;

    if (sAtt.length >= 3 && attendancePct < 80) {
      reasons.push(`Attendance at ${attendancePct}% (${absentCount} absences recorded)`);
      score += attendancePct < 70 ? 2 : 1;
    } else if (absentCount >= 3) {
      reasons.push(`${absentCount} absences recorded`);
      score += absentCount >= 5 ? 2 : 1;
    }

    if (latestAvg !== null && latestAvg < 50) {
      reasons.push(`Latest exam average is ${latestAvg}%`);
      score += latestAvg < 35 ? 2 : 1;
    }

    if (scoreDropPct >= 10) {
      reasons.push(`Exam score declined by ${scoreDropPct} pts from prior exam`);
      score += scoreDropPct >= 20 ? 2 : 1;
    }

    if (missingHomeworkCount >= 2) {
      reasons.push(`${missingHomeworkCount} overdue homework assignments unsubmitted`);
      score += missingHomeworkCount >= 4 ? 2 : 1;
    }

    if (reasons.length === 0) continue;

    const riskLevel: 'High' | 'Watch' = score >= 2 ? 'High' : 'Watch';
    const recommendedAction =
      riskLevel === 'High'
        ? 'Schedule guardian-teacher conference and assign remedial academic plan.'
        : 'Assign class teacher check-in and review attendance/homework progress this week.';

    const classLabel = `${classMap.get(stu.class_id) || stu.class_id} – ${
      sectionMap.get(stu.section_id) || ''
    }`;

    alerts.push({
      studentId: stu.id,
      studentName: stu.full_name,
      admissionNumber: stu.admission_number,
      classLabel,
      riskLevel,
      attendancePct,
      absentCount,
      latestExamAvgPct: latestAvg,
      scoreDropPct,
      missingHomeworkCount,
      reasons,
      recommendedAction,
    });
  }

  return alerts.sort((a, b) => {
    if (a.riskLevel !== b.riskLevel) return a.riskLevel === 'High' ? -1 : 1;
    return a.attendancePct - b.attendancePct;
  });
}
