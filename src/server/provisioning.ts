import crypto from 'node:crypto';
import type {
  EmployeeRecord,
  ErpDatabase,
  ParentRecord,
  SessionUser,
  StudentRecord,
  TeacherRecord,
  UserAccount,
  UserRole,
} from '../shared/types.ts';
import {
  canCreateRole,
  canManageAccount,
  isTeacherAssignedToSection,
} from '../shared/rbac.ts';
import { hashPassword } from './auth.ts';
import { appendAuditLog } from './store.ts';

export interface ProvisionAccountInput {
  full_name: string;
  email: string;
  role: UserRole;
  password?: string;
  section_id?: string;
  identifier?: string;
  guardian_name?: string;
  guardian_phone?: string;
  child_student_ids?: string[];
  teacher_section_ids?: string[];
  subject?: string;
  department?: string;
  designation?: string;
  base_salary?: number;
  simulate_link_failure?: boolean;
}

export function generateAdmissionCode(db: ErpDatabase): string {
  const year = new Date().getFullYear();
  let seq = db.students.length + 101;
  while (
    db.students.some(
      (s) => s.admission_number.toLowerCase() === `ris-${year}-${seq}`.toLowerCase()
    )
  ) {
    seq += 1;
  }
  return `RIS-${year}-${seq}`;
}

export function generateEmployeeCode(db: ErpDatabase, prefix: 'TCH' | 'EMP'): string {
  const year = new Date().getFullYear();
  const list = prefix === 'TCH' ? db.teachers : db.employees;
  let seq = list.length + 10;
  while (
    list.some(
      (item) => item.employee_id.toLowerCase() === `${prefix}-${year}-${seq}`.toLowerCase()
    )
  ) {
    seq += 1;
  }
  return `${prefix}-${year}-${seq}`;
}

/**
 * Transactional account creation with automatic linked-entity creation,
 * teacher-section scoping, parent-child linking, and rollback on failure.
 * Directly resolves Critical Defect #1 from the repository audit.
 */
export function provisionAccountTransactional(
  db: ErpDatabase,
  actor: SessionUser,
  input: ProvisionAccountInput
):
  | {
      ok: true;
      account: Omit<UserAccount, 'password_hash' | 'password_salt'>;
      linked_entity: { type: UserAccount['linked_entity_type']; id: string; code: string };
    }
  | { ok: false; status: number; error: string; rolled_back?: boolean } {
  const fullName = String(input.full_name ?? '').trim();
  const email = String(input.email ?? '').trim().toLowerCase();
  const role = input.role;

  // 1. Server-side authoritative RBAC enforcement (including super_admin -> super_admin)
  if (!canCreateRole(actor.role, role)) {
    appendAuditLog(db, {
      actor_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      action: 'CREATE_ACCOUNT_DENIED',
      entity_type: role,
      entity_id: email || 'unknown',
      status: 'Denied',
      reason: `Role "${actor.role}" is not permitted to create "${role}" accounts.`,
      mode: actor.mode,
    });
    return {
      ok: false,
      status: 403,
      error: `Role "${actor.role}" cannot create "${role}" accounts.`,
    };
  }

  if (!fullName || !email || !email.includes('@')) {
    return { ok: false, status: 400, error: 'Valid full name and email address are required.' };
  }

  if (db.accounts.some((a) => a.email.toLowerCase() === email)) {
    return { ok: false, status: 409, error: `An account with email "${email}" already exists.` };
  }

  // 2. Teacher section scoping check
  if (actor.role === 'teacher') {
    if (!input.section_id) {
      return {
        ok: false,
        status: 400,
        error: 'section_id is required when a teacher creates a student account.',
      };
    }
    if (!isTeacherAssignedToSection(actor.linked_entity_id, input.section_id, db.teacher_assignments)) {
      appendAuditLog(db, {
        actor_id: actor.id,
        actor_name: actor.full_name,
        actor_role: actor.role,
        action: 'CREATE_STUDENT_SCOPE_DENIED',
        entity_type: 'student',
        entity_id: email,
        status: 'Denied',
        reason: `Teacher attempted to create student in unassigned section ${input.section_id}`,
        mode: actor.mode,
      });
      return {
        ok: false,
        status: 403,
        error: 'Teachers can only create student accounts within their assigned sections.',
      };
    }
  }

  // 3. Snapshot for transactional rollback on any failure
  const snapshot = {
    accountsLen: db.accounts.length,
    studentsLen: db.students.length,
    teachersLen: db.teachers.length,
    teacherAssignmentsLen: db.teacher_assignments.length,
    parentsLen: db.parents.length,
    employeesLen: db.employees.length,
  };

  const rollback = (reason: string) => {
    db.accounts.length = snapshot.accountsLen;
    db.students.length = snapshot.studentsLen;
    db.teachers.length = snapshot.teachersLen;
    db.teacher_assignments.length = snapshot.teacherAssignmentsLen;
    db.parents.length = snapshot.parentsLen;
    db.employees.length = snapshot.employeesLen;
    appendAuditLog(db, {
      actor_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      action: 'CREATE_ACCOUNT_ROLLED_BACK',
      entity_type: role,
      entity_id: email,
      status: 'Rolled Back',
      reason,
      mode: actor.mode,
    });
  };

  const nowIso = new Date().toISOString();
  const accountId = `acc-${crypto.randomUUID().slice(0, 8)}`;
  let linkedType: UserAccount['linked_entity_type'] = 'admin';
  let linkedId = `adm-${crypto.randomUUID().slice(0, 8)}`;
  let linkedCode = linkedId;

  try {
    // Stage 1: Create account shell
    const passwordFields: { password_hash?: string; password_salt?: string } =
      input.password && input.password.length >= 6
        ? (() => {
            const { hash, salt } = hashPassword(input.password);
            return { password_hash: hash, password_salt: salt };
          })()
        : {};

    const account: UserAccount = {
      id: accountId,
      email,
      full_name: fullName,
      role,
      status: passwordFields.password_hash ? 'Active' : 'Invited',
      linked_entity_type: linkedType,
      linked_entity_id: linkedId,
      must_change_password: true,
      mfa_enabled: role === 'super_admin' || role === 'principal' || role === 'accountant',
      ...passwordFields,
      token_version: 1,
      failed_login_attempts: 0,
      locked_until: null,
      created_by_id: actor.id,
      created_by_name: actor.full_name,
      created_by_role: actor.role,
      created_at: nowIso,
      updated_at: nowIso,
      last_login_at: null,
      is_sample: actor.mode === 'simulated',
    };
    db.accounts.push(account);

    // Optional rollback demonstration trigger
    if (input.simulate_link_failure) {
      throw new Error('Simulated linked-entity constraint failure — rolling back auth account.');
    }

    // Stage 2: Atomically create & verify linked ERP record
    if (role === 'student') {
      const targetSection =
        db.sections.find((s) => s.id === input.section_id) ?? db.sections[0];
      if (!targetSection) throw new Error('No valid class section exists for student.');
      linkedType = 'student';
      linkedId = `stu-${crypto.randomUUID().slice(0, 8)}`;
      linkedCode = input.identifier?.trim() || generateAdmissionCode(db);
      const student: StudentRecord = {
        id: linkedId,
        user_id: accountId,
        admission_number: linkedCode,
        roll_number: String(
          db.students.filter((s) => s.section_id === targetSection.id).length + 1
        ).padStart(2, '0'),
        full_name: fullName,
        class_id: targetSection.class_id,
        section_id: targetSection.id,
        date_of_birth: '2012-01-01',
        gender: 'Other',
        guardian_name: input.guardian_name?.trim() || 'Guardian Pending',
        guardian_phone: input.guardian_phone?.trim() || '',
        emergency_contact: input.guardian_phone?.trim() || '',
        blood_group: 'Unknown',
        medical_notes: '',
        address: 'Pending verification',
        status: 'Active',
        admission_date: nowIso.slice(0, 10),
        counselling_notes: '',
        is_sample: actor.mode === 'simulated',
      };
      db.students.push(student);
    } else if (role === 'teacher') {
      linkedType = 'teacher';
      linkedId = `tch-${crypto.randomUUID().slice(0, 8)}`;
      linkedCode = input.identifier?.trim() || generateEmployeeCode(db, 'TCH');
      const teacher: TeacherRecord = {
        id: linkedId,
        user_id: accountId,
        employee_id: linkedCode,
        full_name: fullName,
        designation: input.designation?.trim() || 'Faculty Member',
        department: input.department?.trim() || 'Academics',
        qualification: 'Pending verification',
        subjects: input.subject ? [input.subject.trim()] : ['General'],
        phone: input.guardian_phone?.trim() || '',
        email,
        is_active: true,
        joining_date: nowIso.slice(0, 10),
        is_sample: actor.mode === 'simulated',
      };
      db.teachers.push(teacher);

      const assignSections = input.teacher_section_ids?.filter(Boolean) ?? [];
      for (const secId of assignSections) {
        const sec = db.sections.find((s) => s.id === secId);
        if (!sec) throw new Error(`Assigned section "${secId}" does not exist.`);
        db.teacher_assignments.push({
          id: `ta-${crypto.randomUUID().slice(0, 8)}`,
          teacher_id: linkedId,
          class_id: sec.class_id,
          section_id: sec.id,
          subject: input.subject?.trim() || 'General',
          is_class_teacher: false,
        });
      }
    } else if (role === 'parent') {
      const childIds = (input.child_student_ids ?? []).filter(Boolean);
      for (const sid of childIds) {
        if (!db.students.some((s) => s.id === sid)) {
          throw new Error(`Cannot link parent to non-existent student ID "${sid}".`);
        }
      }
      linkedType = 'parent';
      linkedId = `par-${crypto.randomUUID().slice(0, 8)}`;
      linkedCode = linkedId;
      const parent: ParentRecord = {
        id: linkedId,
        user_id: accountId,
        full_name: fullName,
        relation: 'Guardian',
        phone: input.guardian_phone?.trim() || '',
        email,
        occupation: '',
        child_student_ids: childIds,
        is_sample: actor.mode === 'simulated',
      };
      db.parents.push(parent);
    } else if (
      role === 'employee' ||
      role === 'librarian' ||
      role === 'accountant' ||
      role === 'principal'
    ) {
      linkedType = 'employee';
      linkedId = `emp-${crypto.randomUUID().slice(0, 8)}`;
      linkedCode = input.identifier?.trim() || generateEmployeeCode(db, 'EMP');
      const emp: EmployeeRecord = {
        id: linkedId,
        user_id: accountId,
        employee_id: linkedCode,
        full_name: fullName,
        department:
          input.department?.trim() ||
          (role === 'librarian'
            ? 'Library'
            : role === 'accountant'
              ? 'Finance & Accounts'
              : role === 'principal'
                ? 'Leadership'
                : 'Administration'),
        designation: input.designation?.trim() || role.toUpperCase(),
        phone: input.guardian_phone?.trim() || '',
        email,
        joining_date: nowIso.slice(0, 10),
        base_salary: Number(input.base_salary) || 45000,
        allowances: 5000,
        deductions: 3500,
        confidential_hr_note: '',
        status: 'Active',
        is_sample: actor.mode === 'simulated',
      };
      db.employees.push(emp);
    }

    account.linked_entity_type = linkedType;
    account.linked_entity_id = linkedId;

    // Stage 3: Verify linked record exists before marking success
    const verified =
      linkedType === 'admin' ||
      (linkedType === 'student' && db.students.some((s) => s.id === linkedId && s.user_id === accountId)) ||
      (linkedType === 'teacher' && db.teachers.some((t) => t.id === linkedId && t.user_id === accountId)) ||
      (linkedType === 'parent' && db.parents.some((p) => p.id === linkedId && p.user_id === accountId)) ||
      (linkedType === 'employee' && db.employees.some((e) => e.id === linkedId && e.user_id === accountId));

    if (!verified) {
      throw new Error('Post-create entity linkage verification failed.');
    }

    appendAuditLog(db, {
      actor_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      action: 'CREATE_ACCOUNT_VERIFIED',
      entity_type: role,
      entity_id: accountId,
      status: 'Success',
      reason: `Provisioned ${role} (${email}) linked to ${linkedType}:${linkedId} (${linkedCode}).`,
      mode: actor.mode,
    });

    const { password_hash: _h, password_salt: _s, ...safeAccount } = account;
    return {
      ok: true,
      account: safeAccount,
      linked_entity: { type: linkedType, id: linkedId, code: linkedCode },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Provisioning failure';
    rollback(msg);
    return { ok: false, status: 500, error: `${msg} (No orphan account left behind.)`, rolled_back: true };
  }
}

export function updateAccountLifecycle(
  db: ErpDatabase,
  actor: SessionUser,
  targetAccountId: string,
  action: 'activate' | 'suspend' | 'deactivate' | 'revoke_sessions'
): { ok: true; account: Omit<UserAccount, 'password_hash' | 'password_salt'> } | { ok: false; status: number; error: string } {
  const target = db.accounts.find((a) => a.id === targetAccountId);
  if (!target) return { ok: false, status: 404, error: 'Account not found.' };
  if (!canManageAccount(actor.role, target.role)) {
    appendAuditLog(db, {
      actor_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      action: 'ACCOUNT_LIFECYCLE_DENIED',
      entity_type: target.role,
      entity_id: target.id,
      status: 'Denied',
      reason: `Role ${actor.role} cannot perform "${action}" on ${target.role}.`,
      mode: actor.mode,
    });
    return { ok: false, status: 403, error: `Role "${actor.role}" cannot manage "${target.role}" accounts.` };
  }

  if (action === 'activate') target.status = 'Active';
  if (action === 'suspend') {
    target.status = 'Suspended';
    target.token_version += 1;
  }
  if (action === 'deactivate') {
    target.status = 'Deactivated';
    target.token_version += 1;
  }
  if (action === 'revoke_sessions') {
    target.token_version += 1;
  }
  target.updated_at = new Date().toISOString();

  appendAuditLog(db, {
    actor_id: actor.id,
    actor_name: actor.full_name,
    actor_role: actor.role,
    action: `ACCOUNT_${action.toUpperCase()}`,
    entity_type: target.role,
    entity_id: target.id,
    status: 'Success',
    reason: `Token version now ${target.token_version}; status ${target.status}.`,
    mode: actor.mode,
  });

  const { password_hash: _h, password_salt: _s, ...safe } = target;
  return { ok: true, account: safe };
}
