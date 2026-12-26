import type {
  ParentRecord,
  RfidCard,
  SchoolClass,
  SchoolSection,
  StudentFeeAssignment,
  StudentParentLink,
  StudentRecord,
  SubjectItem,
  TeacherAssignment,
  TeacherRecord,
  TimetableSlot,
} from '../types/school';
import { getAssignmentRemaining, roundCurrency } from './accountingEngine';

export interface UnifiedAdmissionDraft {
  admissionNumber: string;
  fullName: string;
  dateOfBirth: string;
  gender: string;
  classId: string;
  sectionId: string;
  rollNumber: string;
  phone: string;
  email: string;
  address: string;
  bloodGroup: string;
  photoUrl: string;
  guardianName: string;
  guardianPhone: string;
  guardianEmail: string;
  guardianRelation: string;
  existingParentId: string | null;
  createStudentLogin: boolean;
  createParentLogin: boolean;
  rfidCardUid: string;
  deferRfid: boolean;
  transportRouteId: string | null;
  transportStopId: string | null;
  assignClassFees: boolean;
}

export interface AdmissionValidationResult {
  valid: boolean;
  errors: string[];
}

export interface IncompleteOnboardingItem {
  studentId: string;
  admissionNumber: string;
  fullName: string;
  classId: string;
  sectionId: string;
  missingRfidCard: boolean;
  missingLinkedParent: boolean;
  missingStudentAccount: boolean;
  missingFeeAssignment: boolean;
  completedSteps: number;
  totalSteps: number;
}

export function generateNextAdmissionNumber(
  existingStudents: Array<Pick<StudentRecord, 'admission_number'>>,
  year = new Date().getFullYear()
): string {
  const prefix = `RIS-${year}-`;
  let maxSeq = 0;
  for (const s of existingStudents) {
    const raw = (s.admission_number || '').trim().toUpperCase();
    const match = raw.match(/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  const nextSeq = String(maxSeq + 1).padStart(4, '0');
  return `${prefix}${nextSeq}`;
}

export function validateUnifiedAdmission(
  draft: UnifiedAdmissionDraft,
  existingStudents: StudentRecord[],
  existingRfidCards: RfidCard[]
): AdmissionValidationResult {
  const errors: string[] = [];
  const admClean = draft.admissionNumber.trim().toUpperCase();
  if (!admClean) errors.push('Admission number is required.');
  else if (
    existingStudents.some((s) => (s.admission_number || '').trim().toUpperCase() === admClean)
  ) {
    errors.push(`Admission number "${admClean}" already exists.`);
  }

  if (draft.fullName.trim().length < 2) errors.push('Student full name is required.');
  if (!draft.dateOfBirth) errors.push('Date of birth is required.');
  if (!draft.classId) errors.push('Class selection is required.');
  if (!draft.sectionId) errors.push('Section selection is required.');

  if (!draft.existingParentId) {
    if (draft.guardianName.trim().length < 2) {
      errors.push('Select an existing guardian or enter a new guardian name.');
    }
    const cleanPhone = draft.guardianPhone.replace(/\D/g, '');
    if (cleanPhone.length < 10) {
      errors.push('Enter a valid 10-digit guardian phone number.');
    }
  }

  if (!draft.deferRfid && draft.rfidCardUid.trim()) {
    const uid = draft.rfidCardUid.trim().toUpperCase();
    const dupCard = existingRfidCards.find(
      (c) => c.card_uid.trim().toUpperCase() === uid && c.status === 'Active'
    );
    if (dupCard) {
      errors.push(`RFID card UID "${uid}" is already actively assigned.`);
    }
  }

  return { valid: errors.length === 0, errors };
}

export function computeIncompleteOnboarding(params: {
  students: StudentRecord[];
  rfidCards: RfidCard[];
  studentParents: StudentParentLink[];
  feeAssignments: StudentFeeAssignment[];
}): IncompleteOnboardingItem[] {
  const activeRfidStudents = new Set(
    params.rfidCards.filter((c) => c.status === 'Active' && c.student_id).map((c) => c.student_id)
  );
  const linkedParentStudents = new Set(params.studentParents.map((sp) => sp.student_id));
  const billedStudents = new Set(params.feeAssignments.map((fa) => fa.student_id));

  return params.students
    .filter((s) => s.is_active)
    .map((s) => {
      const missingRfidCard = !activeRfidStudents.has(s.id);
      const missingLinkedParent = !linkedParentStudents.has(s.id);
      const missingStudentAccount = !s.user_id;
      const missingFeeAssignment = !billedStudents.has(s.id);
      const missingCount = [
        missingRfidCard,
        missingLinkedParent,
        missingStudentAccount,
        missingFeeAssignment,
      ].filter(Boolean).length;
      return {
        studentId: s.id,
        admissionNumber: s.admission_number,
        fullName: s.full_name,
        classId: s.class_id,
        sectionId: s.section_id,
        missingRfidCard,
        missingLinkedParent,
        missingStudentAccount,
        missingFeeAssignment,
        completedSteps: 4 - missingCount,
        totalSteps: 4,
      };
    })
    .filter((item) => item.completedSteps < item.totalSteps)
    .sort((a, b) => a.completedSteps - b.completedSteps);
}

export interface AllocationCell {
  classId: string;
  className: string;
  sectionId: string;
  sectionName: string;
  subjectId: string;
  subjectName: string;
  assignmentId: string | null;
  teacherId: string | null;
  teacherName: string | null;
  isClassTeacher: boolean;
  isVacant: boolean;
}

export interface SectionClassTeacherSummary {
  sectionId: string;
  classId: string;
  label: string;
  classTeacherIds: string[];
  classTeacherNames: string[];
  hasDuplicateClassTeacher: boolean;
  hasMissingClassTeacher: boolean;
}

export interface TeacherWorkloadSummary {
  teacherId: string;
  teacherName: string;
  assignedSectionsCount: number;
  assignedSubjectsCount: number;
  weeklyPeriodsScheduled: number;
  maxWeeklyPeriods: number;
  isOverloaded: boolean;
  classTeacherOfSectionIds: string[];
}

export interface TeacherAllocationMatrixResult {
  cells: AllocationCell[];
  vacancies: AllocationCell[];
  sectionSummaries: SectionClassTeacherSummary[];
  teacherWorkloads: TeacherWorkloadSummary[];
  duplicateClassTeacherSections: SectionClassTeacherSummary[];
  overloadedTeachers: TeacherWorkloadSummary[];
}

export function computeTeacherAllocationMatrix(params: {
  classes: SchoolClass[];
  sections: SchoolSection[];
  subjects: SubjectItem[];
  teachers: TeacherRecord[];
  teacherAssignments: TeacherAssignment[];
  timetable: TimetableSlot[];
  defaultMaxWeeklyPeriods?: number;
}): TeacherAllocationMatrixResult {
  const maxPeriods = params.defaultMaxWeeklyPeriods ?? 30;
  const teacherMap = new Map(params.teachers.map((t) => [t.id, t]));
  const classMap = new Map(params.classes.map((c) => [c.id, c]));

  const cells: AllocationCell[] = [];
  for (const sec of params.sections) {
    const cls = classMap.get(sec.class_id);
    if (!cls) continue;
    const classSubjects = params.subjects.filter((sb) => sb.class_id === sec.class_id);
    for (const sub of classSubjects) {
      const assignment = params.teacherAssignments.find(
        (ta) => ta.section_id === sec.id && ta.subject_id === sub.id
      );
      const tch = assignment ? teacherMap.get(assignment.teacher_id) : undefined;
      cells.push({
        classId: cls.id,
        className: cls.name,
        sectionId: sec.id,
        sectionName: sec.name,
        subjectId: sub.id,
        subjectName: sub.name,
        assignmentId: assignment?.id ?? null,
        teacherId: assignment?.teacher_id ?? null,
        teacherName: tch?.full_name ?? null,
        isClassTeacher: Boolean(assignment?.is_class_teacher),
        isVacant: !assignment || !assignment.teacher_id,
      });
    }
  }

  const sectionSummaries: SectionClassTeacherSummary[] = params.sections.map((sec) => {
    const cls = classMap.get(sec.class_id);
    const ctIds = Array.from(
      new Set(
        params.teacherAssignments
          .filter((ta) => ta.section_id === sec.id && ta.is_class_teacher && ta.teacher_id)
          .map((ta) => ta.teacher_id)
      )
    );
    return {
      sectionId: sec.id,
      classId: sec.class_id,
      label: `${cls?.name || sec.class_id} – ${sec.name}`,
      classTeacherIds: ctIds,
      classTeacherNames: ctIds.map((id) => teacherMap.get(id)?.full_name || id),
      hasDuplicateClassTeacher: ctIds.length > 1,
      hasMissingClassTeacher: ctIds.length === 0,
    };
  });

  const teacherWorkloads: TeacherWorkloadSummary[] = params.teachers.map((t) => {
    const tas = params.teacherAssignments.filter((ta) => ta.teacher_id === t.id);
    const periods = params.timetable.filter((tt) => tt.teacher_id === t.id).length;
    return {
      teacherId: t.id,
      teacherName: t.full_name,
      assignedSectionsCount: new Set(tas.map((a) => a.section_id)).size,
      assignedSubjectsCount: tas.length,
      weeklyPeriodsScheduled: periods,
      maxWeeklyPeriods: maxPeriods,
      isOverloaded: periods > maxPeriods,
      classTeacherOfSectionIds: Array.from(
        new Set(tas.filter((a) => a.is_class_teacher).map((a) => a.section_id))
      ),
    };
  });

  return {
    cells,
    vacancies: cells.filter((c) => c.isVacant),
    sectionSummaries,
    teacherWorkloads,
    duplicateClassTeacherSections: sectionSummaries.filter((s) => s.hasDuplicateClassTeacher),
    overloadedTeachers: teacherWorkloads.filter((w) => w.isOverloaded),
  };
}

export interface CollectFeeAllocationPreview {
  valid: boolean;
  error: string;
  selectedCount: number;
  totalSelectedDue: number;
  amountEntered: number;
  allocations: Array<{
    assignment_id: string;
    fee_category_id: string;
    component_name: string;
    installment_label: string;
    remaining_before: number;
    allocated_amount: number;
    remaining_after: number;
  }>;
}

export function computeCollectFeesAllocation(params: {
  assignments: StudentFeeAssignment[];
  selectedAssignmentIds: string[];
  enteredAmount: number;
}): CollectFeeAllocationPreview {
  const selected = params.assignments
    .filter((a) => params.selectedAssignmentIds.includes(a.id) && getAssignmentRemaining(a) > 0)
    .sort((a, b) => a.due_date.localeCompare(b.due_date));

  if (selected.length === 0) {
    return {
      valid: false,
      error: 'Select at least one unpaid fee component before recording payment.',
      selectedCount: 0,
      totalSelectedDue: 0,
      amountEntered: roundCurrency(params.enteredAmount),
      allocations: [],
    };
  }

  const totalSelectedDue = roundCurrency(
    selected.reduce((sum, a) => sum + getAssignmentRemaining(a), 0)
  );
  const amountEntered = roundCurrency(params.enteredAmount);

  if (!Number.isFinite(amountEntered) || amountEntered <= 0) {
    return {
      valid: false,
      error: 'Enter an explicit payment amount greater than ₹0.',
      selectedCount: selected.length,
      totalSelectedDue,
      amountEntered: 0,
      allocations: [],
    };
  }

  if (amountEntered > totalSelectedDue) {
    return {
      valid: false,
      error: `Payment amount (₹${amountEntered.toLocaleString('en-IN')}) exceeds selected dues (₹${totalSelectedDue.toLocaleString('en-IN')}).`,
      selectedCount: selected.length,
      totalSelectedDue,
      amountEntered,
      allocations: [],
    };
  }

  let pool = amountEntered;
  const allocations = selected.map((a) => {
    const remainingBefore = getAssignmentRemaining(a);
    const allocated = roundCurrency(Math.min(remainingBefore, pool));
    pool = roundCurrency(pool - allocated);
    return {
      assignment_id: a.id,
      fee_category_id: a.fee_category_id,
      component_name: a.component_name,
      installment_label: a.installment_label,
      remaining_before: remainingBefore,
      allocated_amount: allocated,
      remaining_after: roundCurrency(remainingBefore - allocated),
    };
  }).filter((row) => row.allocated_amount > 0);

  return {
    valid: true,
    error: '',
    selectedCount: selected.length,
    totalSelectedDue,
    amountEntered,
    allocations,
  };
}

export function filterStudentVisibleItems<T extends { class_id: string; section_id?: string | null }>(
  items: T[],
  student: Pick<StudentRecord, 'class_id' | 'section_id'> | undefined | null,
  allowClassWideNullSection = true
): T[] {
  if (!student) return [];
  return items.filter((item) => {
    if (item.class_id !== student.class_id) return false;
    if (!item.section_id) return allowClassWideNullSection;
    return item.section_id === student.section_id;
  });
}

export function resolveParentTargetUserIds(params: {
  studentId: string;
  studentParents: StudentParentLink[];
  parents: ParentRecord[];
  isProductionMode: boolean;
}): string[] {
  const linkedParentIds = params.studentParents
    .filter((sp) => sp.student_id === params.studentId)
    .map((sp) => sp.parent_id);
  return Array.from(
    new Set(
      params.parents
        .filter((p) => linkedParentIds.includes(p.id))
        .map((p) => p.user_id || (!params.isProductionMode ? p.id : ''))
        .filter(Boolean)
    )
  );
}
