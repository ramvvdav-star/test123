import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import {
  ALL_ROLES,
  getRbacMatrixExport,
  hasRolePermission,
  isTeacherAssignedToSection,
  parseBulkAccountsCsv,
  sanitizeCsvCell,
} from './src/shared/rbac.ts';
import type { SessionUser, UserRole } from './src/shared/types.ts';
import {
  appendAuditLog,
  computeBackupChecksum,
  createSeedDatabase,
  loadDb,
  saveDb,
} from './src/server/store.ts';
import {
  buildSessionUser,
  hashPassword,
  issueSessionToken,
  verifyPassword,
  verifySessionToken,
} from './src/server/auth.ts';
import {
  provisionAccountTransactional,
  updateAccountLifecycle,
} from './src/server/provisioning.ts';
import {
  assertImmutablePaymentAttemptBlocked,
  computeStudentBalance,
  decideAdjustment,
  rejectPayment,
  requestAdjustment,
  submitPayment,
  verifyPayment,
} from './src/server/ledger.ts';
import {
  normalizeUid,
  processRfidTapAtomic,
  verifySignedGatewayEnvelope,
} from './src/server/rfid.ts';
import { generateConstraintTimetable } from './src/server/timetable.ts';
import { computeAcademicEarlyWarnings } from './src/server/analytics.ts';

dotenv.config();

declare global {
  namespace Express {
    interface Request {
      sessionUser?: SessionUser;
    }
  }
}

const app = express();
app.use(express.json({ limit: '4mb' }));

function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
  const header = req.headers.authorization ?? '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication token required.' });
    return;
  }
  const token = header.slice(7).trim();
  const db = loadDb();
  const result = verifySessionToken(token, db);
  if (!result.session) {
    res.status(401).json({ error: result.error || 'Invalid session.' });
    return;
  }
  req.sessionUser = result.session;
  next();
}

function getProviderStatuses() {
  return {
    database: {
      label: 'Server-Side Atomic JSON Store (.data/erp-store.json)',
      status: 'active_local' as const,
      detail: 'Cloud SQL quota reached and Firebase setup declined; persisted atomically on server disk.',
    },
    whatsapp: {
      label: 'WhatsApp Cloud API',
      status: process.env.WHATSAPP_CLOUD_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID ? 'configured' : 'awaiting_config',
      detail: process.env.WHATSAPP_CLOUD_ACCESS_TOKEN ? 'Credentials present on server.' : 'Set WHATSAPP_CLOUD_ACCESS_TOKEN & WHATSAPP_PHONE_NUMBER_ID.',
    },
    email: {
      label: 'Transactional Email (Resend)',
      status: process.env.RESEND_API_KEY ? 'configured' : 'awaiting_config',
      detail: process.env.RESEND_API_KEY ? 'Credentials present on server.' : 'Set RESEND_API_KEY & EMAIL_FROM_ADDRESS.',
    },
    push: {
      label: 'Web Push (VAPID)',
      status: process.env.VAPID_PRIVATE_KEY ? 'configured' : 'awaiting_config',
      detail: process.env.VAPID_PRIVATE_KEY ? 'Key configured.' : 'Set VAPID_PRIVATE_KEY on server.',
    },
    sms: {
      label: 'SMS / OTP Gateway',
      status: process.env.SMS_GATEWAY_API_KEY ? 'configured' : 'awaiting_config',
      detail: process.env.SMS_GATEWAY_API_KEY ? 'Key configured.' : 'Set SMS_GATEWAY_API_KEY on server.',
    },
    rfid_main: {
      label: 'RFID Reader Secret (Main Gate)',
      status: process.env.RFID_SECRET_GATE_MAIN ? 'configured' : 'awaiting_config',
      detail: process.env.RFID_SECRET_GATE_MAIN ? 'HMAC secret configured.' : 'Set RFID_SECRET_GATE_MAIN on server.',
    },
    payments_webhook: {
      label: 'Payment Gateway Webhook HMAC',
      status: process.env.PAYMENT_WEBHOOK_SECRET ? 'configured' : 'awaiting_config',
      detail: process.env.PAYMENT_WEBHOOK_SECRET ? 'Secret configured.' : 'Set PAYMENT_WEBHOOK_SECRET on server.',
    },
  };
}

// ============================================================
// PUBLIC & AUTH ROUTES
// ============================================================

app.get('/api/public/overview', (_req, res) => {
  const db = loadDb();
  const today = new Date().toISOString().slice(0, 10);
  const todayAtt = db.attendance.filter((a) => a.date === today);
  res.json({
    school: db.meta.school,
    setup_required: !process.env.ADMIN_PASSCODE?.trim() && !db.meta.admin_passcode_hash,
    stats: {
      active_students: db.students.filter((s) => s.status === 'Active').length,
      faculty_count: db.teachers.filter((t) => t.is_active).length,
      classes_count: db.classes.length,
      attendance_today_pct:
        todayAtt.length > 0
          ? Math.round((todayAtt.filter((a) => a.status !== 'Absent').length / todayAtt.length) * 100)
          : 0,
    },
    announcements: db.announcements.slice(0, 3),
    providers: getProviderStatuses(),
  });
});

app.get('/api/rbac/matrix', (_req, res) => {
  res.json(getRbacMatrixExport());
});

app.post('/api/auth/setup', (req, res) => {
  const db = loadDb();
  if (process.env.ADMIN_PASSCODE?.trim()) {
    res.status(409).json({ error: 'ADMIN_PASSCODE is already configured via server environment.' });
    return;
  }
  if (db.meta.admin_passcode_hash) {
    res.status(409).json({ error: 'First-run Super Admin password has already been claimed.' });
    return;
  }
  const password = String(req.body?.password ?? '');
  if (password.length < 8) {
    res.status(400).json({ error: 'Super Admin password must be at least 8 characters.' });
    return;
  }
  const { hash, salt } = hashPassword(password);
  db.meta.admin_passcode_hash = hash;
  db.meta.admin_passcode_salt = salt;
  db.meta.setup_completed = true;
  const superAcc = db.accounts.find((a) => a.role === 'super_admin');
  if (superAcc) {
    superAcc.password_hash = hash;
    superAcc.password_salt = salt;
    superAcc.status = 'Active';
    superAcc.updated_at = new Date().toISOString();
    appendAuditLog(db, {
      actor_id: superAcc.id,
      actor_name: superAcc.full_name,
      actor_role: 'super_admin',
      action: 'FIRST_RUN_ADMIN_CLAIMED',
      entity_type: 'account',
      entity_id: superAcc.id,
      status: 'Success',
      reason: 'One-time Super Admin credential initialized with scrypt hash.',
      mode: 'authenticated',
    });
    saveDb(db);
    const token = issueSessionToken(superAcc, 'authenticated');
    res.status(201).json({ token, user: buildSessionUser(superAcc, 'authenticated', db) });
    return;
  }
  res.status(500).json({ error: 'Super Admin account record missing.' });
});

app.post('/api/auth/login', (req, res) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  const db = loadDb();
  const account = db.accounts.find((a) => a.email.toLowerCase() === email);
  if (!account) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  if (account.locked_until && Date.now() < Date.parse(account.locked_until)) {
    res.status(429).json({ error: 'Account temporarily locked after repeated failed attempts.' });
    return;
  }
  if (account.status !== 'Active') {
    res.status(403).json({ error: `Account is currently ${account.status}.` });
    return;
  }

  let valid = false;
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  if (account.role === 'super_admin' && envPasscode) {
    const a = Buffer.from(password);
    const b = Buffer.from(envPasscode);
    valid = a.length === b.length && crypto.timingSafeEqual(a, b);
  } else if (account.password_hash && account.password_salt) {
    valid = verifyPassword(password, account.password_hash, account.password_salt);
  }

  if (!valid) {
    account.failed_login_attempts += 1;
    if (account.failed_login_attempts >= 5) {
      account.locked_until = new Date(Date.now() + 10 * 60_000).toISOString();
    }
    appendAuditLog(db, {
      actor_id: account.id,
      actor_name: account.full_name,
      actor_role: account.role,
      action: 'LOGIN_FAILED',
      entity_type: 'account',
      entity_id: account.id,
      status: 'Denied',
      reason: `Failed attempt #${account.failed_login_attempts}`,
      mode: 'authenticated',
    });
    saveDb(db);
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  account.failed_login_attempts = 0;
  account.locked_until = null;
  account.last_login_at = new Date().toISOString();
  appendAuditLog(db, {
    actor_id: account.id,
    actor_name: account.full_name,
    actor_role: account.role,
    action: 'LOGIN_SUCCESS',
    entity_type: 'account',
    entity_id: account.id,
    status: 'Success',
    reason: 'Authenticated via server-side scrypt check.',
    mode: 'authenticated',
  });
  saveDb(db);
  const token = issueSessionToken(account, 'authenticated');
  res.json({ token, user: buildSessionUser(account, 'authenticated', db) });
});

app.post('/api/auth/sandbox', (req, res) => {
  const role = String(req.body?.role ?? '') as UserRole;
  if (!ALL_ROLES.includes(role)) {
    res.status(400).json({ error: 'Invalid portal role.' });
    return;
  }
  const db = loadDb();
  const account = db.accounts.find((a) => a.role === role && a.status === 'Active');
  if (!account) {
    res.status(404).json({ error: `No active sandbox account for role "${role}".` });
    return;
  }
  const token = issueSessionToken(account, 'simulated');
  res.json({ token, user: buildSessionUser(account, 'simulated', db) });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.sessionUser });
});

// ============================================================
// SCOPED BOOTSTRAP DATA (strict server-side role isolation!)
// ============================================================

app.get('/api/portal/bootstrap', requireAuth, (req, res) => {
  const user = req.sessionUser!;
  const db = loadDb();

  const canSeeAllFinance = hasRolePermission(user.role, 'viewAllFinancials');
  const canSeeAudit = hasRolePermission(user.role, 'viewAuditLogs');
  const canSeeCounselling = hasRolePermission(user.role, 'viewCounsellingNotes');
  const canSeeConfHr = hasRolePermission(user.role, 'viewConfidentialHr');

  // Strict server-side data isolation for students, parents, teachers
  let visibleStudents = db.students;
  if (user.role === 'teacher') {
    const allowed = new Set(user.assigned_section_ids);
    visibleStudents = db.students.filter((s) => allowed.has(s.section_id));
  } else if (user.role === 'parent') {
    const allowed = new Set(user.linked_child_ids);
    visibleStudents = db.students.filter((s) => allowed.has(s.id));
  } else if (user.role === 'student') {
    visibleStudents = db.students.filter((s) => s.id === user.linked_entity_id);
  } else if (user.role === 'employee') {
    visibleStudents = [];
  }

  const visibleStudentIds = new Set(visibleStudents.map((s) => s.id));
  const sanitizedStudents = visibleStudents.map((s) => ({
    ...s,
    counselling_notes: canSeeCounselling ? s.counselling_notes : '',
  }));

  const safeAccounts =
    user.role === 'super_admin' || user.role === 'admin' || user.role === 'principal' || user.role === 'teacher'
      ? db.accounts
          .filter((a) => (user.role === 'teacher' ? a.role === 'student' && visibleStudentIds.has(a.linked_entity_id) : true))
          .map(({ password_hash: _h, password_salt: _s, ...rest }) => rest)
      : [];

  const visibleEmployees = canSeeConfHr
    ? db.employees
    : user.role === 'accountant'
      ? db.employees.map((e) => ({ ...e, confidential_hr_note: '' }))
      : db.employees
          .filter((e) => e.id === user.linked_entity_id)
          .map((e) => ({ ...e, confidential_hr_note: '' }));

  const balances = visibleStudents.map((s) => computeStudentBalance(db, s.id));

  res.json({
    session: user,
    school: db.meta.school,
    last_backup_meta: db.meta.last_backup_meta,
    providers: getProviderStatuses(),
    classes: db.classes,
    sections: db.sections,
    accounts: safeAccounts,
    students: sanitizedStudents,
    teachers: db.teachers,
    teacher_assignments: db.teacher_assignments,
    parents:
      user.role === 'parent'
        ? db.parents.filter((p) => p.id === user.linked_entity_id)
        : ['super_admin', 'admin', 'principal', 'teacher'].includes(user.role)
          ? db.parents
          : [],
    employees: visibleEmployees,
    attendance: db.attendance.filter((a) => visibleStudentIds.has(a.student_id) || canSeeAllFinance || ['super_admin', 'admin', 'principal'].includes(user.role)),
    rfid_devices: db.rfid_devices,
    rfid_cards: ['super_admin', 'admin', 'principal', 'teacher'].includes(user.role)
      ? db.rfid_cards.filter((c) => visibleStudentIds.has(c.student_id) || ['super_admin', 'admin', 'principal'].includes(user.role))
      : db.rfid_cards.filter((c) => visibleStudentIds.has(c.student_id)),
    rfid_events: ['super_admin', 'admin', 'principal', 'teacher'].includes(user.role)
      ? db.rfid_events.slice(0, 60)
      : db.rfid_events.filter((e) => e.student_id && visibleStudentIds.has(e.student_id)).slice(0, 20),
    fee_components: db.fee_components,
    fee_structures: db.fee_structures,
    student_fee_assignments: db.student_fee_assignments.filter((a) => canSeeAllFinance || visibleStudentIds.has(a.student_id)),
    student_balances: balances,
    payment_transactions: db.payment_transactions.filter((p) => canSeeAllFinance || visibleStudentIds.has(p.student_id)),
    fee_receipts: db.fee_receipts.filter((r) => canSeeAllFinance || visibleStudentIds.has(r.student_id)),
    financial_adjustments: canSeeAllFinance ? db.financial_adjustments : [],
    exams: db.exams,
    exam_marks: db.exam_marks.filter((m) => ['super_admin', 'admin', 'principal', 'teacher'].includes(user.role) || visibleStudentIds.has(m.student_id)),
    homework: db.homework.filter((h) => ['super_admin', 'admin', 'principal', 'teacher'].includes(user.role) || visibleStudents.some((s) => s.section_id === h.section_id)),
    timetable_slots: db.timetable_slots,
    library_books: db.library_books,
    library_loans: ['super_admin', 'admin', 'librarian'].includes(user.role)
      ? db.library_loans
      : db.library_loans.filter((l) => visibleStudentIds.has(l.borrower_id) || l.borrower_id === user.linked_entity_id),
    transport_routes: db.transport_routes,
    leave_requests: ['super_admin', 'admin', 'principal'].includes(user.role)
      ? db.leave_requests
      : db.leave_requests.filter((l) => l.applicant_id === user.id),
    payroll_runs: ['super_admin', 'admin', 'accountant'].includes(user.role)
      ? db.payroll_runs
      : db.payroll_runs.filter((p) => p.employee_id === user.linked_entity_id),
    inventory_assets: ['super_admin', 'admin', 'accountant', 'employee'].includes(user.role) ? db.inventory_assets : [],
    expenses: ['super_admin', 'admin', 'accountant', 'principal'].includes(user.role) ? db.expenses : [],
    employee_tasks: ['super_admin', 'admin', 'principal'].includes(user.role)
      ? db.employee_tasks
      : db.employee_tasks.filter((t) => t.employee_id === user.linked_entity_id),
    notifications: db.notifications.filter(
      (n) =>
        n.recipient_role === 'all' ||
        n.recipient_role === user.role ||
        n.recipient_user_id === user.id ||
        user.role === 'super_admin'
    ).slice(0, 50),
    announcements: db.announcements,
    complaints: ['super_admin', 'admin', 'principal'].includes(user.role)
      ? db.complaints
      : db.complaints.filter((c) => c.parent_id === user.linked_entity_id),
    visitors: ['super_admin', 'admin', 'principal'].includes(user.role) ? db.visitors : [],
    admissions: ['super_admin', 'admin', 'principal'].includes(user.role) ? db.admissions : [],
    audit_logs: canSeeAudit ? db.audit_logs.slice(0, 100) : [],
    security_incidents: canSeeAudit ? db.security_incidents : [],
    early_warnings: ['super_admin', 'admin', 'principal', 'teacher'].includes(user.role)
      ? computeAcademicEarlyWarnings(db).filter((w) =>
          user.role === 'teacher' ? visibleStudentIds.has(w.student_id) : true
        )
      : [],
  });
});

// ============================================================
// ACCOUNT PROVISIONING & LIFECYCLE
// ============================================================

app.post('/api/accounts/provision', requireAuth, (req, res) => {
  const db = loadDb();
  const result = provisionAccountTransactional(db, req.sessionUser!, req.body ?? {});
  saveDb(db);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error, rolled_back: result.rolled_back });
    return;
  }
  res.status(201).json(result);
});

app.post('/api/accounts/bulk-import', requireAuth, (req, res) => {
  const db = loadDb();
  const csvText = String(req.body?.csv ?? '');
  const rows = parseBulkAccountsCsv(csvText);
  const results: Array<{ line: number; email: string; status: string; message: string }> = [];
  for (const row of rows.slice(0, 100)) {
    if (!row.valid) {
      results.push({ line: row.lineNumber, email: row.email, status: 'failed', message: row.error || 'Invalid row' });
      continue;
    }
    const created = provisionAccountTransactional(db, req.sessionUser!, {
      full_name: row.full_name,
      email: row.email,
      role: row.role,
      section_id: row.section_id,
      identifier: row.identifier,
      guardian_name: row.guardian_name,
      guardian_phone: row.guardian_phone,
    });
    if (created.ok) {
      results.push({
        line: row.lineNumber,
        email: row.email,
        status: 'successful',
        message: `Linked ${created.linked_entity.type} (${created.linked_entity.code})`,
      });
    } else {
      results.push({ line: row.lineNumber, email: row.email, status: 'failed', message: created.error });
    }
  }
  saveDb(db);
  res.json({ processed: results.length, results });
});

app.post('/api/accounts/:id/lifecycle', requireAuth, (req, res) => {
  const db = loadDb();
  const action = req.body?.action as 'activate' | 'suspend' | 'deactivate' | 'revoke_sessions';
  if (!['activate', 'suspend', 'deactivate', 'revoke_sessions'].includes(action)) {
    res.status(400).json({ error: 'Invalid lifecycle action.' });
    return;
  }
  const result = updateAccountLifecycle(db, req.sessionUser!, req.params.id, action);
  saveDb(db);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json(result);
});

app.get('/api/exports/students.csv', requireAuth, (req, res) => {
  const user = req.sessionUser!;
  if (!['super_admin', 'admin', 'principal', 'teacher'].includes(user.role)) {
    res.status(403).json({ error: 'Not authorized to export student directory.' });
    return;
  }
  const db = loadDb();
  const allowed = user.role === 'teacher' ? new Set(user.assigned_section_ids) : null;
  const rows = db.students.filter((s) => !allowed || allowed.has(s.section_id));
  const header = ['Admission No', 'Full Name', 'Class', 'Section', 'Guardian', 'Phone', 'Status'].map(sanitizeCsvCell).join(',');
  const lines = rows.map((s) => {
    const cls = db.classes.find((c) => c.id === s.class_id)?.name ?? '';
    const sec = db.sections.find((x) => x.id === s.section_id)?.name ?? '';
    return [s.admission_number, s.full_name, cls, sec, s.guardian_name, s.guardian_phone, s.status]
      .map(sanitizeCsvCell)
      .join(',');
  });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="royal-students-safe.csv"');
  res.send([header, ...lines].join('\n'));
});

// ============================================================
// ATTENDANCE (MANUAL BULK + ATOMIC RFID GATEWAY)
// ============================================================

app.post('/api/attendance/bulk', requireAuth, (req, res) => {
  const user = req.sessionUser!;
  if (!['super_admin', 'admin', 'principal', 'teacher'].includes(user.role)) {
    res.status(403).json({ error: 'Not authorized to mark attendance.' });
    return;
  }
  const sectionId = String(req.body?.section_id ?? '');
  const date = String(req.body?.date ?? new Date().toISOString().slice(0, 10));
  const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
  const db = loadDb();

  if (user.role === 'teacher' && !isTeacherAssignedToSection(user.linked_entity_id, sectionId, db.teacher_assignments)) {
    res.status(403).json({ error: 'Teachers may only mark attendance for assigned sections.' });
    return;
  }

  let updated = 0;
  for (const entry of entries) {
    const student = db.students.find((s) => s.id === entry.student_id && s.section_id === sectionId);
    if (!student) continue;
    const status = ['Present', 'Absent', 'Late'].includes(entry.status) ? entry.status : 'Present';
    const existing = db.attendance.find((a) => a.student_id === student.id && a.date === date);
    if (existing) {
      existing.status = status;
      existing.remarks = String(entry.remarks ?? existing.remarks);
      existing.marked_by_id = user.id;
      existing.updated_at = new Date().toISOString();
    } else {
      db.attendance.unshift({
        id: `att-${crypto.randomUUID().slice(0, 8)}`,
        student_id: student.id,
        class_id: student.class_id,
        section_id: student.section_id,
        date,
        status,
        first_in_time: status === 'Absent' ? null : status === 'Late' ? '08:25' : '08:00',
        last_out_time: null,
        source: 'manual',
        marked_by_id: user.id,
        remarks: String(entry.remarks ?? ''),
        updated_at: new Date().toISOString(),
      });
    }
    updated += 1;
  }
  appendAuditLog(db, {
    actor_id: user.id,
    actor_name: user.full_name,
    actor_role: user.role,
    action: 'ATTENDANCE_BULK_SAVED',
    entity_type: 'section',
    entity_id: sectionId,
    status: 'Success',
    reason: `Saved ${updated} records for ${date}`,
    mode: user.mode,
  });
  saveDb(db);
  res.json({ ok: true, updated, date });
});

// Real signed hardware webhook endpoint (ESP32 / PN532)
app.post('/api/rfid/gateway', (req, res) => {
  const db = loadDb();
  const verification = verifySignedGatewayEnvelope(db, req.body ?? {});
  if (!verification.ok) {
    saveDb(db);
    res.status(verification.status).json({ error: verification.error });
    return;
  }
  const action = req.body.action as 'tap' | 'batch' | 'heartbeat';
  if (action === 'heartbeat') {
    saveDb(db);
    res.json({ ok: true, mode: 'hardware_gateway', server_time: new Date().toISOString() });
    return;
  }
  const taps = Array.isArray(req.body.payload) ? req.body.payload : [req.body.payload];
  const results = taps.slice(0, 200).map((tap: any) =>
    processRfidTapAtomic(db, verification.deviceId, tap, tap?.offline_queued ? 'offline_sync' : 'hardware_live')
  );
  saveDb(db);
  res.json({ ok: true, mode: 'hardware_gateway', processed: results.length, results });
});

// Clearly-labeled Sandbox RFID scan tester (never bypasses real hardware gateway)
app.post('/api/rfid/simulate-tap', requireAuth, (req, res) => {
  const user = req.sessionUser!;
  if (!hasRolePermission(user.role, 'manageRfidInfrastructure')) {
    res.status(403).json({ error: 'Only Admin or Super Admin can run RFID sandbox simulations.' });
    return;
  }
  const db = loadDb();
  const deviceId = String(req.body?.device_id ?? 'RIS-GATE-MAIN-01');
  const cardUid = String(req.body?.card_uid ?? '');
  const direction = req.body?.direction === 'OUT' ? 'OUT' : 'IN';
  const eventTimestamp = req.body?.event_timestamp || new Date().toISOString();
  const eventId = String(req.body?.event_id || `SIM-${crypto.randomUUID().slice(0, 8)}`);

  const event = processRfidTapAtomic(
    db,
    deviceId,
    { event_id: eventId, card_uid: cardUid, event_timestamp: eventTimestamp, direction },
    'simulated_sandbox'
  );
  saveDb(db);
  res.json({ ok: true, simulated: true, event });
});

app.post('/api/rfid/cards', requireAuth, (req, res) => {
  const user = req.sessionUser!;
  if (!hasRolePermission(user.role, 'manageRfidInfrastructure')) {
    res.status(403).json({ error: 'Not authorized to manage RFID cards.' });
    return;
  }
  const db = loadDb();
  const uid = normalizeUid(String(req.body?.card_uid ?? ''));
  const studentId = String(req.body?.student_id ?? '');
  if (uid.length < 4 || !db.students.some((s) => s.id === studentId)) {
    res.status(400).json({ error: 'Valid Card UID and student record required.' });
    return;
  }
  if (db.rfid_cards.some((c) => normalizeUid(c.card_uid) === uid && c.status === 'Active')) {
    res.status(409).json({ error: `Card UID ${uid} is already actively assigned.` });
    return;
  }
  // Deactivate any previous active card for this student (replacement workflow)
  for (const prev of db.rfid_cards.filter((c) => c.student_id === studentId && c.status === 'Active')) {
    prev.status = 'Replaced';
    prev.deactivated_at = new Date().toISOString();
  }
  const card = {
    id: `card-${crypto.randomUUID().slice(0, 8)}`,
    card_uid: uid,
    student_id: studentId,
    status: 'Active' as const,
    issued_at: new Date().toISOString(),
    deactivated_at: null,
    notes: String(req.body?.notes ?? 'Assigned via RFID Console'),
  };
  db.rfid_cards.unshift(card);
  saveDb(db);
  res.status(201).json({ card });
});

// ============================================================
// ACCOUNTING & IMMUTABLE LEDGER
// ============================================================

app.post('/api/accounting/payments', requireAuth, (req, res) => {
  const user = req.sessionUser!;
  const db = loadDb();
  const studentId = String(req.body?.student_id ?? '');

  // Parent ownership check (never trust browser student_id blindly)
  if (user.role === 'parent' && !user.linked_child_ids.includes(studentId)) {
    res.status(403).json({ error: 'You may only submit fee payments for your verified children.' });
    return;
  }
  if (!hasRolePermission(user.role, 'recordPayments') && user.role !== 'parent') {
    res.status(403).json({ error: 'Role not authorized to submit fee payments.' });
    return;
  }

  const result = submitPayment(db, user, {
    student_id: studentId,
    amount: Number(req.body?.amount),
    method: req.body?.method,
    reference_number: String(req.body?.reference_number ?? ''),
    idempotency_key: String(req.body?.idempotency_key ?? ''),
    screenshot_note: String(req.body?.screenshot_note ?? ''),
    auto_confirm_offline: Boolean(req.body?.auto_confirm_offline),
  });
  saveDb(db);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.status(201).json(result);
});

app.post('/api/accounting/payments/:id/verify', requireAuth, (req, res) => {
  if (!hasRolePermission(req.sessionUser!.role, 'recordPayments')) {
    res.status(403).json({ error: 'Only Accountant, Admin, or Super Admin can verify payments.' });
    return;
  }
  const db = loadDb();
  const result = verifyPayment(db, req.sessionUser!, req.params.id);
  saveDb(db);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json(result);
});

app.post('/api/accounting/payments/:id/reject', requireAuth, (req, res) => {
  if (!hasRolePermission(req.sessionUser!.role, 'recordPayments')) {
    res.status(403).json({ error: 'Not authorized to reject payments.' });
    return;
  }
  const db = loadDb();
  const result = rejectPayment(db, req.sessionUser!, req.params.id, String(req.body?.reason ?? ''));
  saveDb(db);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json(result);
});

// Explicitly block mutation/deletion of confirmed payments for ALL roles
app.delete('/api/accounting/payments/:id', requireAuth, (req, res) => {
  const db = loadDb();
  const blocked = assertImmutablePaymentAttemptBlocked(db, req.sessionUser!, req.params.id);
  saveDb(db);
  if (blocked.blocked) {
    res.status(409).json({ error: blocked.error });
    return;
  }
  res.status(403).json({ error: 'Use Reject workflow for pending payments; deletion is disabled for ledger integrity.' });
});

app.post('/api/accounting/adjustments', requireAuth, (req, res) => {
  if (!hasRolePermission(req.sessionUser!.role, 'approveFinancialAdjustments')) {
    res.status(403).json({ error: 'Not authorized to request financial adjustments.' });
    return;
  }
  const db = loadDb();
  const result = requestAdjustment(db, req.sessionUser!, {
    original_payment_id: String(req.body?.original_payment_id ?? ''),
    type: req.body?.type,
    amount: Number(req.body?.amount),
    reason: String(req.body?.reason ?? ''),
  });
  saveDb(db);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.status(201).json(result);
});

app.post('/api/accounting/adjustments/:id/decide', requireAuth, (req, res) => {
  if (!hasRolePermission(req.sessionUser!.role, 'approveFinancialAdjustments')) {
    res.status(403).json({ error: 'Not authorized to decide financial adjustments.' });
    return;
  }
  const decision = req.body?.decision === 'Approved' ? 'Approved' : 'Rejected';
  const db = loadDb();
  const result = decideAdjustment(db, req.sessionUser!, req.params.id, decision, String(req.body?.decision_note ?? ''));
  saveDb(db);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json(result);
});

// ============================================================
// ACADEMICS, TIMETABLE, HOMEWORK, EXAMS, LIBRARY, HR, OPS
// ============================================================

app.post('/api/homework', requireAuth, (req, res) => {
  const user = req.sessionUser!;
  if (!['super_admin', 'admin', 'principal', 'teacher'].includes(user.role)) {
    res.status(403).json({ error: 'Not authorized to create homework.' });
    return;
  }
  const db = loadDb();
  const sectionId = String(req.body?.section_id ?? '');
  const sec = db.sections.find((s) => s.id === sectionId);
  if (!sec) {
    res.status(400).json({ error: 'Valid section required.' });
    return;
  }
  if (user.role === 'teacher' && !isTeacherAssignedToSection(user.linked_entity_id, sectionId, db.teacher_assignments)) {
    res.status(403).json({ error: 'Teachers can only assign homework to assigned sections.' });
    return;
  }
  const item = {
    id: `hw-${crypto.randomUUID().slice(0, 8)}`,
    title: String(req.body?.title ?? '').trim(),
    description: String(req.body?.description ?? '').trim(),
    class_id: sec.class_id,
    section_id: sec.id,
    subject: String(req.body?.subject ?? 'Mathematics').trim(),
    teacher_id: user.linked_entity_id,
    teacher_name: user.full_name,
    due_date: String(req.body?.due_date ?? new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)),
    created_at: new Date().toISOString(),
    submissions: [],
  };
  if (!item.title) {
    res.status(400).json({ error: 'Homework title is required.' });
    return;
  }
  db.homework.unshift(item);
  saveDb(db);
  res.status(201).json({ homework: item });
});

app.post('/api/homework/:id/submit', requireAuth, (req, res) => {
  const user = req.sessionUser!;
  if (user.role !== 'student') {
    res.status(403).json({ error: 'Only students submit homework.' });
    return;
  }
  const db = loadDb();
  const hw = db.homework.find((h) => h.id === req.params.id);
  if (!hw) {
    res.status(404).json({ error: 'Homework not found.' });
    return;
  }
  const note = String(req.body?.note ?? 'Submitted via Student Portal').trim();
  const existing = hw.submissions.find((s) => s.student_id === user.linked_entity_id);
  if (existing) {
    existing.note = note;
    existing.submitted_at = new Date().toISOString();
  } else {
    hw.submissions.push({
      student_id: user.linked_entity_id,
      submitted_at: new Date().toISOString(),
      note,
      grade: null,
      feedback: '',
    });
  }
  saveDb(db);
  res.json({ ok: true, homework: hw });
});

app.post('/api/exams/marks', requireAuth, (req, res) => {
  const user = req.sessionUser!;
  if (!['super_admin', 'admin', 'principal', 'teacher'].includes(user.role)) {
    res.status(403).json({ error: 'Not authorized to enter marks.' });
    return;
  }
  const db = loadDb();
  const exam = db.exams.find((e) => e.id === req.body?.exam_id);
  const student = db.students.find((s) => s.id === req.body?.student_id);
  const marks = Number(req.body?.marks_obtained);
  if (!exam || !student) {
    res.status(404).json({ error: 'Exam or student not found.' });
    return;
  }
  if (exam.marks_locked && user.role !== 'super_admin') {
    res.status(409).json({ error: 'Exam marks are locked after publication.' });
    return;
  }
  if (Number.isNaN(marks) || marks < 0 || marks > exam.max_marks) {
    res.status(400).json({ error: `Marks must be between 0 and ${exam.max_marks}.` });
    return;
  }
  const existing = db.exam_marks.find((m) => m.exam_id === exam.id && m.student_id === student.id);
  if (existing) {
    existing.marks_obtained = marks;
    existing.remarks = String(req.body?.remarks ?? '');
    existing.updated_at = new Date().toISOString();
  } else {
    db.exam_marks.push({
      id: `mk-${crypto.randomUUID().slice(0, 8)}`,
      exam_id: exam.id,
      student_id: student.id,
      marks_obtained: marks,
      remarks: String(req.body?.remarks ?? ''),
      entered_by_name: user.full_name,
      updated_at: new Date().toISOString(),
    });
  }
  saveDb(db);
  res.json({ ok: true });
});

app.post('/api/timetable/generate', requireAuth, (req, res) => {
  if (!['super_admin', 'admin', 'principal'].includes(req.sessionUser!.role)) {
    res.status(403).json({ error: 'Only Principal, Admin, or Super Admin can generate timetables.' });
    return;
  }
  const db = loadDb();
  const result = generateConstraintTimetable(db, req.body ?? {});
  if (result.ok && req.body?.commit === true) {
    db.timetable_slots = [
      ...db.timetable_slots.filter((s) => s.section_id !== req.body.section_id),
      ...result.slots,
    ];
    saveDb(db);
  }
  res.json(result);
});

app.post('/api/library/loans', requireAuth, (req, res) => {
  if (!hasRolePermission(req.sessionUser!.role, 'manageLibrary')) {
    res.status(403).json({ error: 'Only Librarian or Admin can issue books.' });
    return;
  }
  const db = loadDb();
  const book = db.library_books.find((b) => b.id === req.body?.book_id);
  const student = db.students.find((s) => s.id === req.body?.borrower_id);
  if (!book || !student) {
    res.status(404).json({ error: 'Book or borrower not found.' });
    return;
  }
  if (book.available_copies <= 0) {
    res.status(409).json({ error: 'No available copies left in stock.' });
    return;
  }
  book.available_copies -= 1;
  const loan = {
    id: `ln-${crypto.randomUUID().slice(0, 8)}`,
    book_id: book.id,
    borrower_id: student.id,
    borrower_type: 'student' as const,
    borrower_name: student.full_name,
    issued_date: new Date().toISOString().slice(0, 10),
    due_date: new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10),
    returned_date: null,
    fine_amount: 0,
    status: 'Issued' as const,
  };
  db.library_loans.unshift(loan);
  saveDb(db);
  res.status(201).json({ loan });
});

app.post('/api/library/loans/:id/return', requireAuth, (req, res) => {
  if (!hasRolePermission(req.sessionUser!.role, 'manageLibrary')) {
    res.status(403).json({ error: 'Not authorized to return books.' });
    return;
  }
  const db = loadDb();
  const loan = db.library_loans.find((l) => l.id === req.params.id);
  if (!loan || loan.status === 'Returned') {
    res.status(404).json({ error: 'Active loan not found.' });
    return;
  }
  const book = db.library_books.find((b) => b.id === loan.book_id);
  if (book) book.available_copies = Math.min(book.total_copies, book.available_copies + 1);
  loan.status = 'Returned';
  loan.returned_date = new Date().toISOString().slice(0, 10);
  saveDb(db);
  res.json({ loan });
});

app.post('/api/leaves', requireAuth, (req, res) => {
  const user = req.sessionUser!;
  const db = loadDb();
  const reqItem = {
    id: `lv-${crypto.randomUUID().slice(0, 8)}`,
    applicant_id: user.id,
    applicant_name: user.full_name,
    applicant_role: user.role,
    leave_type: req.body?.leave_type ?? 'Casual',
    from_date: String(req.body?.from_date ?? new Date().toISOString().slice(0, 10)),
    to_date: String(req.body?.to_date ?? new Date().toISOString().slice(0, 10)),
    reason: String(req.body?.reason ?? '').trim(),
    status: 'Pending' as const,
    decided_by_name: null,
    created_at: new Date().toISOString(),
  };
  db.leave_requests.unshift(reqItem);
  saveDb(db);
  res.status(201).json({ leave: reqItem });
});

app.post('/api/leaves/:id/decide', requireAuth, (req, res) => {
  if (!hasRolePermission(req.sessionUser!.role, 'approveLeaves')) {
    res.status(403).json({ error: 'Not authorized to approve/reject leaves.' });
    return;
  }
  const db = loadDb();
  const lv = db.leave_requests.find((l) => l.id === req.params.id);
  if (!lv) {
    res.status(404).json({ error: 'Leave request not found.' });
    return;
  }
  lv.status = req.body?.decision === 'Approved' ? 'Approved' : 'Rejected';
  lv.decided_by_name = req.sessionUser!.full_name;
  saveDb(db);
  res.json({ leave: lv });
});

app.post('/api/complaints', requireAuth, (req, res) => {
  const user = req.sessionUser!;
  if (user.role !== 'parent') {
    res.status(403).json({ error: 'Only parents submit parent complaints.' });
    return;
  }
  const studentId = String(req.body?.student_id ?? '');
  if (!user.linked_child_ids.includes(studentId)) {
    res.status(403).json({ error: 'Complaints must reference one of your verified children.' });
    return;
  }
  const db = loadDb();
  const cmp = {
    id: `cmp-${crypto.randomUUID().slice(0, 8)}`,
    parent_id: user.linked_entity_id,
    parent_name: user.full_name,
    student_id: studentId,
    subject: String(req.body?.subject ?? '').trim(),
    details: String(req.body?.details ?? '').trim(),
    status: 'Open' as const,
    response: '',
    created_at: new Date().toISOString(),
  };
  db.complaints.unshift(cmp);
  saveDb(db);
  res.status(201).json({ complaint: cmp });
});

app.post('/api/notifications/broadcast', requireAuth, (req, res) => {
  if (!hasRolePermission(req.sessionUser!.role, 'sendBroadcastNotifications')) {
    res.status(403).json({ error: 'Not authorized to broadcast notifications.' });
    return;
  }
  const db = loadDb();
  const channel = req.body?.channel ?? 'in_app';
  const configured =
    channel === 'in_app' ||
    (channel === 'whatsapp' && Boolean(process.env.WHATSAPP_CLOUD_ACCESS_TOKEN)) ||
    (channel === 'email' && Boolean(process.env.RESEND_API_KEY)) ||
    (channel === 'push' && Boolean(process.env.VAPID_PRIVATE_KEY)) ||
    (channel === 'sms' && Boolean(process.env.SMS_GATEWAY_API_KEY));

  const status =
    channel === 'in_app'
      ? 'successful'
      : req.sessionUser!.mode === 'simulated'
        ? 'simulated'
        : configured
          ? 'queued'
          : 'awaiting_config';

  const ntf = {
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    title: String(req.body?.title ?? '').trim(),
    message: String(req.body?.message ?? '').trim(),
    channel,
    recipient_role: req.body?.recipient_role ?? 'all',
    recipient_user_id: null,
    delivery_status: status as any,
    provider_response:
      status === 'successful'
        ? 'Delivered to in-app portal inbox.'
        : status === 'simulated'
          ? `Simulated ${channel} broadcast — no external provider called.`
          : status === 'awaiting_config'
            ? `Provider secret missing for ${channel}; message not externally sent.`
            : `Queued for ${channel} provider worker.`,
    attempts: status === 'awaiting_config' ? 0 : 1,
    created_at: new Date().toISOString(),
  };
  db.notifications.unshift(ntf);
  saveDb(db);
  res.status(201).json({ notification: ntf });
});

app.post('/api/backups/verify-restore', requireAuth, (req, res) => {
  if (!hasRolePermission(req.sessionUser!.role, 'manageBackups')) {
    res.status(403).json({ error: 'Only Super Admin can run backup & restore drills.' });
    return;
  }
  const db = loadDb();
  const payload = {
    accounts: db.accounts.length,
    students: db.students.length,
    payments: db.payment_transactions.length,
    receipts: db.fee_receipts.length,
    rfid_events: db.rfid_events.length,
  };
  const checksum = computeBackupChecksum(db);
  // Test full JSON round-trip deserialization & referential integrity checks
  const cloned = JSON.parse(JSON.stringify(db));
  const orphanAccounts = cloned.accounts.filter((a: any) => {
    if (a.linked_entity_type === 'student') return !cloned.students.some((s: any) => s.id === a.linked_entity_id);
    if (a.linked_entity_type === 'teacher') return !cloned.teachers.some((t: any) => t.id === a.linked_entity_id);
    if (a.linked_entity_type === 'parent') return !cloned.parents.some((p: any) => p.id === a.linked_entity_id);
    if (a.linked_entity_type === 'employee') return !cloned.employees.some((e: any) => e.id === a.linked_entity_id);
    return false;
  });
  const ok = orphanAccounts.length === 0 && computeBackupChecksum(cloned) === checksum;
  db.meta.last_backup_meta = {
    id: `bkp-${crypto.randomUUID().slice(0, 8)}`,
    created_at: new Date().toISOString(),
    created_by_name: req.sessionUser!.full_name,
    record_counts: payload,
    checksum,
    restore_verified: ok,
    last_restore_test_at: new Date().toISOString(),
  };
  appendAuditLog(db, {
    actor_id: req.sessionUser!.id,
    actor_name: req.sessionUser!.full_name,
    actor_role: req.sessionUser!.role,
    action: 'BACKUP_RESTORE_DRILL_VERIFIED',
    entity_type: 'backup',
    entity_id: db.meta.last_backup_meta.id,
    status: ok ? 'Success' : 'Failed',
    reason: `Checksum ${checksum} verified; ${orphanAccounts.length} orphan accounts detected.`,
    mode: req.sessionUser!.mode,
  });
  saveDb(db);
  res.json({ ok, backup: db.meta.last_backup_meta, orphan_accounts: orphanAccounts.length });
});

app.post('/api/backups/reset-sandbox', requireAuth, (req, res) => {
  if (!hasRolePermission(req.sessionUser!.role, 'manageBackups')) {
    res.status(403).json({ error: 'Only Super Admin can reset sandbox data.' });
    return;
  }
  const fresh = createSeedDatabase();
  saveDb(fresh);
  res.json({ ok: true, message: 'Sandbox dataset reset cleanly.' });
});

// ============================================================
// VITE MIDDLEWARE (DEV) OR STATIC SERVING (PROD)
// ============================================================

async function startServer() {
  const port = Number(process.env.PORT) || 3000;
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }
  app.listen(port, '0.0.0.0', () => {
    console.log(`Royal International School ERP server listening on http://localhost:${port}`);
  });
}

startServer();
