import type { TeacherAssignment, UserRole } from './types.ts';

/**
 * Single authoritative Role-Based Access Control (RBAC) policy matrix.
 * Imported directly by both the Express server AND the React frontend so
 * frontend UI gates can never diverge from server-side authorization.
 *
 * Fixes the repository audit defect where manage-accounts/index.ts omitted
 * `super_admin` from ROLE_CAN_CREATE.super_admin while rbacEngine.ts allowed it.
 */
export const ALL_ROLES: readonly UserRole[] = [
  'super_admin',
  'admin',
  'principal',
  'accountant',
  'teacher',
  'parent',
  'student',
  'librarian',
  'employee',
] as const;

export const ROLE_RANK: Record<UserRole, number> = {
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

export const ROLE_LABEL: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  principal: 'Principal',
  accountant: 'Accountant',
  teacher: 'Teacher',
  parent: 'Parent',
  student: 'Student',
  librarian: 'Librarian',
  employee: 'Employee',
};

export const ROLE_CAN_CREATE: Record<UserRole, UserRole[]> = {
  super_admin: [
    'super_admin',
    'admin',
    'principal',
    'accountant',
    'teacher',
    'student',
    'parent',
    'librarian',
    'employee',
  ],
  admin: [
    'principal',
    'accountant',
    'teacher',
    'student',
    'parent',
    'librarian',
    'employee',
  ],
  principal: ['teacher', 'student', 'parent', 'librarian', 'employee'],
  teacher: ['student'],
  accountant: [],
  parent: [],
  student: [],
  librarian: [],
  employee: [],
};

export const ROLE_CAN_MANAGE: Record<UserRole, UserRole[]> = { ...ROLE_CAN_CREATE };

export const ROLE_CAN_RESET_PASSWORD: Record<UserRole, UserRole[]> = {
  super_admin: [
    'super_admin',
    'admin',
    'principal',
    'accountant',
    'teacher',
    'student',
    'parent',
    'librarian',
    'employee',
  ],
  admin: [
    'principal',
    'accountant',
    'teacher',
    'student',
    'parent',
    'librarian',
    'employee',
  ],
  principal: ['teacher', 'student', 'parent', 'librarian', 'employee'],
  accountant: [],
  teacher: [],
  parent: [],
  student: [],
  librarian: [],
  employee: [],
};

export const ROLE_PERMISSIONS = {
  viewAllFinancials: ['super_admin', 'admin', 'principal', 'accountant'] as UserRole[],
  recordPayments: ['super_admin', 'admin', 'accountant'] as UserRole[],
  approveFinancialAdjustments: ['super_admin', 'admin', 'accountant'] as UserRole[],
  manageFeeStructures: ['super_admin', 'admin', 'accountant'] as UserRole[],
  viewAuditLogs: ['super_admin', 'admin'] as UserRole[],
  viewCounsellingNotes: ['super_admin', 'admin', 'principal'] as UserRole[],
  viewConfidentialHr: ['super_admin', 'admin', 'principal'] as UserRole[],
  manageRfidInfrastructure: ['super_admin', 'admin'] as UserRole[],
  managePayroll: ['super_admin', 'admin', 'accountant'] as UserRole[],
  approveLeaves: ['super_admin', 'admin', 'principal'] as UserRole[],
  manageLibrary: ['super_admin', 'admin', 'librarian'] as UserRole[],
  manageTransport: ['super_admin', 'admin'] as UserRole[],
  manageInventory: ['super_admin', 'admin', 'accountant'] as UserRole[],
  manageAdmissions: ['super_admin', 'admin', 'principal'] as UserRole[],
  manageBackups: ['super_admin'] as UserRole[],
  deleteStudentPermanently: ['super_admin'] as UserRole[],
  sendBroadcastNotifications: ['super_admin', 'admin', 'principal'] as UserRole[],
};

export function canCreateRole(actorRole: UserRole, targetRole: UserRole): boolean {
  return (ROLE_CAN_CREATE[actorRole] ?? []).includes(targetRole);
}

export function canManageAccount(actorRole: UserRole, targetRole: UserRole): boolean {
  return (ROLE_CAN_MANAGE[actorRole] ?? []).includes(targetRole);
}

export function canResetPassword(actorRole: UserRole, targetRole: UserRole): boolean {
  return (ROLE_CAN_RESET_PASSWORD[actorRole] ?? []).includes(targetRole);
}

export function hasRolePermission(
  role: UserRole,
  permission: keyof typeof ROLE_PERMISSIONS
): boolean {
  return ROLE_PERMISSIONS[permission].includes(role);
}

export function getTeacherSectionIds(
  teacherId: string,
  assignments: TeacherAssignment[]
): string[] {
  return Array.from(
    new Set(assignments.filter((a) => a.teacher_id === teacherId).map((a) => a.section_id))
  );
}

export function isTeacherAssignedToSection(
  teacherId: string,
  sectionId: string,
  assignments: TeacherAssignment[]
): boolean {
  return assignments.some((a) => a.teacher_id === teacherId && a.section_id === sectionId);
}

/**
 * Neutralizes CSV/Excel formula injection (OWASP recommendation).
 */
export function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const trimmed = raw.replace(/\r?\n/g, ' ');
  const neutralized = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export interface ParsedCsvRow {
  lineNumber: number;
  full_name: string;
  email: string;
  role: UserRole;
  section_id?: string;
  identifier?: string;
  guardian_name?: string;
  guardian_phone?: string;
  valid: boolean;
  error?: string;
}

export function parseBulkAccountsCsv(csvText: string): ParsedCsvRow[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return [];
  const startIdx = lines[0].toLowerCase().includes('email') ? 1 : 0;
  return lines.slice(startIdx).map((line, i) => {
    const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const [full_name = '', email = '', roleRaw = 'student', section_id = '', identifier = '', guardian_name = '', guardian_phone = ''] = cols;
    const role = roleRaw.toLowerCase() as UserRole;
    if (!full_name) {
      return { lineNumber: i + startIdx + 1, full_name, email, role, valid: false, error: 'Missing full_name' };
    }
    if (!email || !email.includes('@')) {
      return { lineNumber: i + startIdx + 1, full_name, email, role, valid: false, error: 'Invalid email address' };
    }
    if (!ALL_ROLES.includes(role)) {
      return { lineNumber: i + startIdx + 1, full_name, email, role, valid: false, error: `Unknown role "${roleRaw}"` };
    }
    return {
      lineNumber: i + startIdx + 1,
      full_name,
      email: email.toLowerCase(),
      role,
      section_id: section_id || undefined,
      identifier: identifier || undefined,
      guardian_name: guardian_name || undefined,
      guardian_phone: guardian_phone || undefined,
      valid: true,
    };
  });
}

export function getRbacMatrixExport() {
  return {
    roles: ALL_ROLES,
    ranks: ROLE_RANK,
    labels: ROLE_LABEL,
    canCreate: ROLE_CAN_CREATE,
    canManage: ROLE_CAN_MANAGE,
    canResetPassword: ROLE_CAN_RESET_PASSWORD,
    permissions: ROLE_PERMISSIONS,
  };
}
