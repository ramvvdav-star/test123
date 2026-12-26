import type {
  StudentRecord,
  TeacherAssignment,
  TeacherRecord,
  UserRole,
} from '../types/school';

/**
 * Hierarchical Role-Based Access Control (RBAC) policy engine.
 * Enforces strict hierarchy: super_admin / admin -> principal -> teacher -> student
 * while preserving accountant, parent, librarian, and employee scopes.
 */

export const ROLE_HIERARCHY_RANK: Record<UserRole, number> = {
  super_admin: 100,
  admin: 90,
  principal: 70,
  accountant: 60,
  teacher: 50,
  librarian: 40,
  employee: 30,
  parent: 20,
  student: 10,
};

export const ROLE_DISPLAY_LABEL: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Administrator',
  principal: 'Principal',
  accountant: 'Accountant',
  teacher: 'Teacher',
  librarian: 'Librarian',
  employee: 'Staff / Employee',
  parent: 'Parent / Guardian',
  student: 'Student',
};

export function isAdminRole(role: UserRole): boolean {
  return role === 'super_admin' || role === 'admin';
}

export function canCreateRole(actorRole: UserRole, targetRole: UserRole): boolean {
  if (actorRole === 'super_admin') {
    return true;
  }
  if (actorRole === 'admin') {
    // Admin can create principal, teacher, student, parent, accountant, librarian, employee
    return targetRole !== 'super_admin';
  }
  if (actorRole === 'principal') {
    // Principal cannot create admin or super_admin accounts
    return (
      targetRole === 'teacher' ||
      targetRole === 'student' ||
      targetRole === 'parent' ||
      targetRole === 'employee' ||
      targetRole === 'librarian'
    );
  }
  if (actorRole === 'teacher') {
    // Teachers may only create student accounts within their assigned classes/sections
    return targetRole === 'student';
  }
  return false;
}

export function canManageTargetAccount(actorRole: UserRole, targetRole: UserRole): boolean {
  if (actorRole === 'super_admin') return true;
  if (actorRole === 'admin') return targetRole !== 'super_admin';
  if (actorRole === 'principal') {
    return (
      targetRole !== 'super_admin' &&
      targetRole !== 'admin' &&
      targetRole !== 'principal'
    );
  }
  if (actorRole === 'teacher') {
    return targetRole === 'student';
  }
  return false;
}

export function canResetPasswordFor(actorRole: UserRole, targetRole: UserRole): boolean {
  if (actorRole === 'super_admin') return true;
  if (actorRole === 'admin') return targetRole !== 'super_admin';
  if (actorRole === 'principal') {
    return (
      targetRole === 'teacher' ||
      targetRole === 'student' ||
      targetRole === 'parent' ||
      targetRole === 'employee' ||
      targetRole === 'librarian'
    );
  }
  // Teachers cannot directly reset passwords; they submit a request to Principal/Admin
  return false;
}

export function canViewAllSchoolFinancials(role: UserRole): boolean {
  return role === 'super_admin' || role === 'admin' || role === 'accountant' || role === 'principal';
}

export function canModifyFinancialTransactions(role: UserRole): boolean {
  // Confirmed transactions are immutable for ALL roles including super_admin.
  // This flag covers creating new offline entries / requesting adjustments.
  return role === 'super_admin' || role === 'admin' || role === 'accountant';
}

export function canApproveFinancialAdjustments(role: UserRole): boolean {
  // Principal cannot modify confirmed financial transactions; maker-checker still blocks self-approval.
  return role === 'super_admin' || role === 'admin' || role === 'accountant';
}

export function canTransferStudents(role: UserRole): boolean {
  return role === 'super_admin' || role === 'admin' || role === 'principal';
}

export function canManageClassesAndSessions(role: UserRole): boolean {
  return role === 'super_admin' || role === 'admin' || role === 'principal';
}

export function canViewAuditLogs(role: UserRole): boolean {
  return role === 'super_admin' || role === 'admin';
}

export function canViewCounsellingNotes(role: UserRole): boolean {
  return role === 'super_admin' || role === 'admin' || role === 'principal';
}

export function canDeleteStudentPermanently(role: UserRole): boolean {
  // Historical preservation policy: teachers/principals must suspend/deactivate instead.
  return role === 'super_admin';
}

export function getTeacherAssignedSectionIds(
  teacherId: string | null | undefined,
  assignments: TeacherAssignment[]
): string[] {
  if (!teacherId) return [];
  return Array.from(
    new Set(assignments.filter((a) => a.teacher_id === teacherId).map((a) => a.section_id))
  );
}

export function isTeacherAssignedToSection(
  teacherId: string | null | undefined,
  sectionId: string,
  assignments: TeacherAssignment[]
): boolean {
  if (!teacherId || !sectionId) return false;
  return assignments.some((a) => a.teacher_id === teacherId && a.section_id === sectionId);
}

export function isTeacherAssignedToStudent(
  teacherId: string | null | undefined,
  student: Pick<StudentRecord, 'section_id'> | undefined,
  assignments: TeacherAssignment[]
): boolean {
  if (!teacherId || !student) return false;
  return isTeacherAssignedToSection(teacherId, student.section_id, assignments);
}

export function getTeacherVisibleStudents(
  teacherId: string | null | undefined,
  students: StudentRecord[],
  assignments: TeacherAssignment[]
): StudentRecord[] {
  const allowedSectionIds = new Set(getTeacherAssignedSectionIds(teacherId, assignments));
  return students.filter((s) => allowedSectionIds.has(s.section_id));
}

export function canCreateStudentInSection(params: {
  actorRole: UserRole;
  actorTeacherId?: string | null;
  sectionId: string;
  assignments: TeacherAssignment[];
}): { allowed: boolean; reason: string } {
  const { actorRole, actorTeacherId, sectionId, assignments } = params;
  if (actorRole === 'super_admin' || actorRole === 'admin' || actorRole === 'principal') {
    return { allowed: true, reason: '' };
  }
  if (actorRole === 'teacher') {
    if (!isTeacherAssignedToSection(actorTeacherId, sectionId, assignments)) {
      return {
        allowed: false,
        reason: 'Teachers may only create student accounts inside their assigned classes and sections.',
      };
    }
    return { allowed: true, reason: '' };
  }
  return { allowed: false, reason: 'Your role is not authorized to create student accounts.' };
}

export function generateUniqueStudentCode(
  existingStudents: StudentRecord[],
  sessionYear = new Date().getFullYear()
): string {
  const existing = new Set(existingStudents.map((s) => s.admission_number.trim().toLowerCase()));
  let seq = existingStudents.length + 101;
  while (existing.has(`ris-${sessionYear}-${seq}`.toLowerCase())) {
    seq += 1;
  }
  return `RIS-${sessionYear}-${seq}`;
}

export function generateUniqueEmployeeCode(
  existingTeachers: TeacherRecord[],
  prefix = 'TCH'
): string {
  const existing = new Set(existingTeachers.map((t) => t.employee_id.trim().toLowerCase()));
  let seq = existingTeachers.length + 1;
  const year = new Date().getFullYear();
  while (existing.has(`${prefix}-${year}-${String(seq).padStart(2, '0')}`.toLowerCase())) {
    seq += 1;
  }
  return `${prefix}-${year}-${String(seq).padStart(2, '0')}`;
}

export function validateUniqueStudent(
  existingStudents: StudentRecord[],
  candidate: { admission_number: string; email?: string; full_name?: string; date_of_birth?: string },
  ignoreStudentId?: string
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const adm = candidate.admission_number.trim().toLowerCase();
  const email = (candidate.email || '').trim().toLowerCase();

  if (!adm) {
    errors.push('Admission number is required.');
  } else if (
    existingStudents.some(
      (s) => s.id !== ignoreStudentId && s.admission_number.trim().toLowerCase() === adm
    )
  ) {
    errors.push(`Duplicate admission number "${candidate.admission_number}" already exists.`);
  }

  if (
    email &&
    existingStudents.some(
      (s) => s.id !== ignoreStudentId && s.email.trim().toLowerCase() === email
    )
  ) {
    errors.push(`Duplicate student email "${candidate.email}" is already registered.`);
  }

  if (candidate.full_name && candidate.date_of_birth) {
    const nm = candidate.full_name.trim().toLowerCase();
    const dob = candidate.date_of_birth.trim();
    if (
      existingStudents.some(
        (s) =>
          s.id !== ignoreStudentId &&
          s.full_name.trim().toLowerCase() === nm &&
          s.date_of_birth === dob
      )
    ) {
      errors.push(`Possible duplicate student record: "${candidate.full_name}" with DOB ${dob}.`);
    }
  }

  return { valid: errors.length === 0, errors };
}

export function validateUniqueTeacher(
  existingTeachers: TeacherRecord[],
  candidate: { employee_id: string; email: string },
  ignoreTeacherId?: string
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const emp = candidate.employee_id.trim().toLowerCase();
  const email = candidate.email.trim().toLowerCase();

  if (!emp) {
    errors.push('Employee ID is required.');
  } else if (
    existingTeachers.some(
      (t) => t.id !== ignoreTeacherId && t.employee_id.trim().toLowerCase() === emp
    )
  ) {
    errors.push(`Duplicate employee ID "${candidate.employee_id}" already exists.`);
  }

  if (!email) {
    errors.push('Teacher email address is required.');
  } else if (
    existingTeachers.some(
      (t) => t.id !== ignoreTeacherId && t.email.trim().toLowerCase() === email
    )
  ) {
    errors.push(`Duplicate teacher email "${candidate.email}" is already registered.`);
  }

  return { valid: errors.length === 0, errors };
}

export interface ParsedCsvStudentRow {
  rowNumber: number;
  full_name: string;
  admission_number: string;
  roll_number: string;
  class_name: string;
  section_name: string;
  date_of_birth: string;
  gender: string;
  guardian_name: string;
  phone: string;
  email: string;
  address: string;
  blood_group: string;
  errors: string[];
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseBulkStudentsCsv(
  csvText: string,
  existingStudents: StudentRecord[]
): ParsedCsvStudentRow[] {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) return [];

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, '_'));
  const idx = (names: string[]) => headers.findIndex((h) => names.includes(h));

  const col = {
    full_name: idx(['full_name', 'name', 'student_name']),
    admission_number: idx(['admission_number', 'admission_no', 'adm_no']),
    roll_number: idx(['roll_number', 'roll_no', 'roll']),
    class_name: idx(['class', 'class_name']),
    section_name: idx(['section', 'section_name']),
    date_of_birth: idx(['date_of_birth', 'dob']),
    gender: idx(['gender']),
    guardian_name: idx(['guardian_name', 'parent_name', 'guardian']),
    phone: idx(['phone', 'contact', 'guardian_phone', 'mobile']),
    email: idx(['email', 'student_email']),
    address: idx(['address']),
    blood_group: idx(['blood_group']),
  };

  const seenAdm = new Set(existingStudents.map((s) => s.admission_number.trim().toLowerCase()));
  const seenEmail = new Set(
    existingStudents.map((s) => s.email.trim().toLowerCase()).filter(Boolean)
  );

  return lines.slice(1).map((line, i) => {
    const cells = splitCsvLine(line);
    const get = (c: number) => (c >= 0 && c < cells.length ? cells[c] : '');
    const row: ParsedCsvStudentRow = {
      rowNumber: i + 2,
      full_name: get(col.full_name),
      admission_number: get(col.admission_number),
      roll_number: get(col.roll_number),
      class_name: get(col.class_name),
      section_name: get(col.section_name),
      date_of_birth: get(col.date_of_birth),
      gender: get(col.gender) || 'Unspecified',
      guardian_name: get(col.guardian_name),
      phone: get(col.phone),
      email: get(col.email),
      address: get(col.address),
      blood_group: get(col.blood_group),
      errors: [],
    };

    if (!row.full_name) row.errors.push('Missing full name');
    if (!row.admission_number) row.errors.push('Missing admission number');
    else {
      const admKey = row.admission_number.toLowerCase();
      if (seenAdm.has(admKey)) row.errors.push(`Duplicate admission number (${row.admission_number})`);
      seenAdm.add(admKey);
    }

    if (row.email) {
      const emailKey = row.email.toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) {
        row.errors.push('Invalid email format');
      } else if (seenEmail.has(emailKey)) {
        row.errors.push(`Duplicate email (${row.email})`);
      }
      seenEmail.add(emailKey);
    }

    if (row.phone && !/^[0-9+\-\s]{7,15}$/.test(row.phone)) {
      row.errors.push('Invalid contact number');
    }

    return row;
  });
}

export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  // Mitigate CSV formula injection (=, +, -, @)
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

// ============================================================================
// CENTRALIZED STUDENT & EMPLOYEE 360° PROFILE AUTHORIZATION HELPERS
// ============================================================================

export type ProfileEntityKind = 'student' | 'teacher' | 'staff';

export function getProfileRoute(kind: ProfileEntityKind, id: string): string {
  const safeId = encodeURIComponent(id.trim());
  if (kind === 'student') return `/students/${safeId}`;
  if (kind === 'teacher') return `/teachers/${safeId}`;
  return `/staff/${safeId}`;
}

export function canViewStudentProfile(params: {
  actorRole: UserRole;
  actorLinkedEntityId?: string | null;
  actorTeacherId?: string | null;
  student: Pick<StudentRecord, 'id' | 'section_id'>;
  assignments: TeacherAssignment[];
  studentParentLinks?: Array<{ student_id: string; parent_id: string }>;
}): boolean {
  const { actorRole, actorLinkedEntityId, actorTeacherId, student, assignments, studentParentLinks } =
    params;
  if (
    actorRole === 'super_admin' ||
    actorRole === 'admin' ||
    actorRole === 'principal' ||
    actorRole === 'accountant' ||
    actorRole === 'librarian'
  ) {
    return true;
  }
  if (actorRole === 'teacher') {
    return isTeacherAssignedToSection(actorTeacherId || actorLinkedEntityId, student.section_id, assignments);
  }
  if (actorRole === 'student') {
    return actorLinkedEntityId === student.id;
  }
  if (actorRole === 'parent') {
    return Boolean(
      actorLinkedEntityId &&
        studentParentLinks?.some(
          (l) => l.parent_id === actorLinkedEntityId && l.student_id === student.id
        )
    );
  }
  return false;
}

export function getStudentProfileEditPermissions(params: {
  actorRole: UserRole;
  actorTeacherId?: string | null;
  student: Pick<StudentRecord, 'id' | 'section_id'>;
  assignments: TeacherAssignment[];
}): {
  canEditPersonal: boolean;
  canEditAcademic: boolean;
  canEditSensitive: boolean;
  canResetPassword: boolean;
  canToggleStatus: boolean;
  canViewFees: boolean;
  canViewCounselling: boolean;
} {
  const { actorRole, actorTeacherId, student, assignments } = params;
  if (actorRole === 'super_admin' || actorRole === 'admin') {
    return {
      canEditPersonal: true,
      canEditAcademic: true,
      canEditSensitive: true,
      canResetPassword: true,
      canToggleStatus: true,
      canViewFees: true,
      canViewCounselling: true,
    };
  }
  if (actorRole === 'principal') {
    return {
      canEditPersonal: true,
      canEditAcademic: true,
      canEditSensitive: true,
      canResetPassword: true,
      canToggleStatus: true,
      canViewFees: true,
      canViewCounselling: true,
    };
  }
  if (actorRole === 'teacher') {
    const assigned = isTeacherAssignedToSection(actorTeacherId, student.section_id, assignments);
    return {
      canEditPersonal: assigned,
      canEditAcademic: assigned,
      canEditSensitive: false,
      canResetPassword: false,
      canToggleStatus: false,
      canViewFees: false,
      canViewCounselling: false,
    };
  }
  if (actorRole === 'accountant') {
    return {
      canEditPersonal: false,
      canEditAcademic: false,
      canEditSensitive: false,
      canResetPassword: false,
      canToggleStatus: false,
      canViewFees: true,
      canViewCounselling: false,
    };
  }
  return {
    canEditPersonal: false,
    canEditAcademic: false,
    canEditSensitive: false,
    canResetPassword: false,
    canToggleStatus: false,
    canViewFees: false,
    canViewCounselling: false,
  };
}

export function canViewEmployeeProfile(params: {
  actorRole: UserRole;
  actorLinkedEntityId?: string | null;
  targetKind: 'teacher' | 'staff';
  targetId: string;
  targetRole?: UserRole;
}): boolean {
  const { actorRole, actorLinkedEntityId, targetKind, targetId, targetRole } = params;
  if (actorRole === 'super_admin') {
    return true;
  }
  if (actorRole === 'admin') {
    return targetRole !== 'super_admin';
  }
  if (actorRole === 'principal') {
    // Principal can view teachers, non-teaching staff, librarians, and self (never super_admin/admin confidential cards)
    if (targetRole === 'super_admin' || targetRole === 'admin') return false;
    return true;
  }
  if (actorRole === 'accountant') {
    return targetKind === 'teacher' || targetKind === 'staff';
  }
  if (actorRole === 'teacher' && targetKind === 'teacher' && actorLinkedEntityId === targetId) {
    return true;
  }
  if (
    (actorRole === 'employee' || actorRole === 'librarian') &&
    targetKind === 'staff' &&
    actorLinkedEntityId === targetId
  ) {
    return true;
  }
  return false;
}

export function canEditEmployeeProfile(params: {
  actorRole: UserRole;
  actorLinkedEntityId?: string | null;
  targetKind: 'teacher' | 'staff';
  targetId: string;
  targetRole?: UserRole;
}): boolean {
  const { actorRole, targetKind, targetRole } = params;
  const effectiveTargetRole: UserRole =
    targetRole || (targetKind === 'teacher' ? 'teacher' : 'employee');

  if (actorRole === 'super_admin') return true;
  if (actorRole === 'admin') {
    return effectiveTargetRole !== 'super_admin';
  }
  if (actorRole === 'principal') {
    // Principal cannot modify admin, super_admin, or other principal accounts
    return (
      effectiveTargetRole !== 'super_admin' &&
      effectiveTargetRole !== 'admin' &&
      effectiveTargetRole !== 'principal'
    );
  }
  // Subordinates cannot modify superior or peer accounts
  return false;
}

/**
 * Strict field-level payroll isolation:
 * Viewing an employee's general profile NEVER automatically exposes payroll or salary data.
 */
export function canViewEmployeePayroll(params: {
  actorRole: UserRole;
  actorLinkedEntityId?: string | null;
  targetId: string;
}): boolean {
  const { actorRole, actorLinkedEntityId, targetId } = params;
  if (actorRole === 'super_admin' || actorRole === 'accountant') return true;
  return Boolean(actorLinkedEntityId && actorLinkedEntityId === targetId);
}

export function canViewEmployeeConfidentialRemarks(actorRole: UserRole): boolean {
  return actorRole === 'super_admin' || actorRole === 'admin' || actorRole === 'principal';
}

export function canManageEmployeeDocuments(params: {
  actorRole: UserRole;
  actorLinkedEntityId?: string | null;
  targetId: string;
  targetRole?: UserRole;
}): boolean {
  const { actorRole, targetRole } = params;
  if (actorRole === 'super_admin') return true;
  if (actorRole === 'admin') return targetRole !== 'super_admin';
  if (actorRole === 'principal') {
    return targetRole !== 'super_admin' && targetRole !== 'admin' && targetRole !== 'principal';
  }
  return false;
}

export function canApproveLeaveForStaff(params: {
  actorRole: UserRole;
  targetRole?: UserRole;
}): boolean {
  const { actorRole, targetRole } = params;
  if (actorRole === 'super_admin' || actorRole === 'admin') return true;
  if (actorRole === 'principal') {
    return targetRole !== 'super_admin' && targetRole !== 'admin' && targetRole !== 'principal';
  }
  return false;
}

export function canUseUniversalDirectorySearch(actorRole: UserRole): boolean {
  return (
    actorRole === 'super_admin' ||
    actorRole === 'admin' ||
    actorRole === 'principal' ||
    actorRole === 'teacher' ||
    actorRole === 'accountant'
  );
}

