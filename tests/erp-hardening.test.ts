import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canCreateRole,
  canResetPassword,
  hasRolePermission,
  sanitizeCsvCell,
} from '../src/shared/rbac.ts';
import { createSeedDatabase } from '../src/server/store.ts';
import { buildSessionUser, hashPassword, verifyPassword } from '../src/server/auth.ts';
import { provisionAccountTransactional } from '../src/server/provisioning.ts';
import {
  assertImmutablePaymentAttemptBlocked,
  computeStudentBalance,
  decideAdjustment,
  requestAdjustment,
  submitPayment,
  verifyPayment,
} from '../src/server/ledger.ts';
import {
  computeRfidHmac,
  processRfidTapAtomic,
  verifySignedGatewayEnvelope,
} from '../src/server/rfid.ts';
import { generateConstraintTimetable } from '../src/server/timetable.ts';
import { computeAcademicEarlyWarnings } from '../src/server/analytics.ts';

test('RBAC single source of truth allows super_admin -> super_admin and blocks privilege escalation', () => {
  assert.equal(canCreateRole('super_admin', 'super_admin'), true);
  assert.equal(canResetPassword('super_admin', 'super_admin'), true);
  assert.equal(canCreateRole('admin', 'super_admin'), false);
  assert.equal(canCreateRole('principal', 'admin'), false);
  assert.equal(canCreateRole('principal', 'teacher'), true);
  assert.equal(canCreateRole('teacher', 'student'), true);
  assert.equal(canCreateRole('teacher', 'parent'), false);
  assert.equal(hasRolePermission('parent', 'viewAllFinancials'), false);
  assert.equal(hasRolePermission('super_admin', 'manageBackups'), true);
});

test('Transactional account provisioning creates linked entities and rolls back cleanly on failure', () => {
  const db = createSeedDatabase();
  const superActor = buildSessionUser(
    db.accounts.find((a) => a.role === 'super_admin')!,
    'authenticated',
    db
  );

  // Success: student linked to section
  const stuRes = provisionAccountTransactional(db, superActor, {
    full_name: 'Nikhil Rao',
    email: 'nikhil.rao@ris.test',
    role: 'student',
    section_id: 'sec-10a',
  });
  assert.equal(stuRes.ok, true);
  if (stuRes.ok) {
    assert.equal(stuRes.linked_entity.type, 'student');
    assert.ok(db.students.some((s) => s.id === stuRes.linked_entity.id && s.user_id === stuRes.account.id));
  }

  // Success: parent linked to multiple children
  const parRes = provisionAccountTransactional(db, superActor, {
    full_name: 'Sonia Verma',
    email: 'sonia.verma@ris.test',
    role: 'parent',
    child_student_ids: ['stu-1', 'stu-2'],
  });
  assert.equal(parRes.ok, true);
  if (parRes.ok) {
    const parent = db.parents.find((p) => p.id === parRes.linked_entity.id);
    assert.deepEqual(parent?.child_student_ids, ['stu-1', 'stu-2']);
  }

  // Rollback: zero orphan accounts left behind when linked-entity step fails
  const beforeAccounts = db.accounts.length;
  const failRes = provisionAccountTransactional(db, superActor, {
    full_name: 'Orphan Check',
    email: 'orphan@ris.test',
    role: 'student',
    section_id: 'sec-10a',
    simulate_link_failure: true,
  });
  assert.equal(failRes.ok, false);
  assert.equal(failRes.rolled_back, true);
  assert.equal(db.accounts.length, beforeAccounts);
  assert.equal(db.accounts.some((a) => a.email === 'orphan@ris.test'), false);
});

test('Teacher cannot provision student in an unassigned section', () => {
  const db = createSeedDatabase();
  const teacherActor = buildSessionUser(
    db.accounts.find((a) => a.role === 'teacher')!,
    'authenticated',
    db
  );
  // Dr. Meera Iyer is assigned to sec-10a and sec-11s, NOT sec-9b
  const denied = provisionAccountTransactional(db, teacherActor, {
    full_name: 'Unauthorized Transfer',
    email: 'unauth.stu@ris.test',
    role: 'student',
    section_id: 'sec-9b',
  });
  assert.equal(denied.ok, false);
  if (!denied.ok) {
    assert.equal(denied.status, 403);
  }
});

test('Atomic RFID pipeline resolves cards, enforces 180s cooldown, handles idempotency, and blocks lost/unknown cards', () => {
  const db = createSeedDatabase();
  const tsBase = '2026-12-27T08:05:00.000Z';
  const tsDup = '2026-12-27T08:06:30.000Z'; // 90s later -> within 180s cooldown
  const tsLate = '2026-12-27T08:30:00.000Z'; // after 08:15 cutoff

  const valid = processRfidTapAtomic(db, 'RIS-GATE-MAIN-01', {
    event_id: 'EVT-TEST-1',
    card_uid: '04:A2:7C:91',
    event_timestamp: tsBase,
    direction: 'IN',
  }, 'hardware_live');
  assert.equal(valid.outcome, 'accepted');
  assert.equal(valid.attendance_status, 'Present');
  assert.equal(valid.notification_status, 'awaiting_config');

  // Event ID idempotency
  const retry = processRfidTapAtomic(db, 'RIS-GATE-MAIN-01', {
    event_id: 'EVT-TEST-1',
    card_uid: '04:A2:7C:91',
    event_timestamp: tsBase,
    direction: 'IN',
  }, 'hardware_live');
  assert.equal(retry.outcome, 'duplicate_suppressed');

  // 180s cooldown suppression with new event ID
  const dupTap = processRfidTapAtomic(db, 'RIS-GATE-MAIN-01', {
    event_id: 'EVT-TEST-2',
    card_uid: '04:A2:7C:91',
    event_timestamp: tsDup,
    direction: 'IN',
  }, 'hardware_live');
  assert.equal(dupTap.outcome, 'duplicate_suppressed');

  // Lost card rejected
  const lostTap = processRfidTapAtomic(db, 'RIS-GATE-MAIN-01', {
    event_id: 'EVT-TEST-3',
    card_uid: '04:FF:00:12',
    event_timestamp: tsLate,
    direction: 'IN',
  }, 'hardware_live');
  assert.equal(lostTap.outcome, 'inactive_card');

  // Unknown card rejected
  const unknownTap = processRfidTapAtomic(db, 'RIS-GATE-MAIN-01', {
    event_id: 'EVT-TEST-4',
    card_uid: 'AA:BB:CC:DD',
    event_timestamp: tsLate,
    direction: 'IN',
  }, 'hardware_live');
  assert.equal(unknownTap.outcome, 'unknown_card');

  // Late arrival detection on another active student card
  const lateTap = processRfidTapAtomic(db, 'RIS-GATE-MAIN-01', {
    event_id: 'EVT-TEST-5',
    card_uid: '04:B8:11:44',
    event_timestamp: tsLate,
    direction: 'IN',
  }, 'simulated_sandbox');
  assert.equal(lateTap.outcome, 'accepted');
  assert.equal(lateTap.attendance_status, 'Late');
  assert.equal(lateTap.notification_status, 'simulated');
});

test('RFID gateway HMAC signature verification and nonce replay protection', () => {
  const db = createSeedDatabase();
  process.env.RFID_SECRET_GATE_MAIN = 'test-device-hmac-secret-123';
  const payload = { event_id: 'E1', card_uid: '04:A2:7C:91' };
  const timestamp = new Date().toISOString();
  const nonce = 'nonce-unique-1';
  const canonical = `RIS-GATE-MAIN-01.${timestamp}.${nonce}.${JSON.stringify(payload)}`;
  const signature = computeRfidHmac('test-device-hmac-secret-123', canonical);

  const ok = verifySignedGatewayEnvelope(db, {
    action: 'tap',
    device_id: 'RIS-GATE-MAIN-01',
    nonce,
    timestamp,
    payload,
    signature,
  });
  assert.equal(ok.ok, true);

  // Replay with same nonce rejected
  const replay = verifySignedGatewayEnvelope(db, {
    action: 'tap',
    device_id: 'RIS-GATE-MAIN-01',
    nonce,
    timestamp,
    payload,
    signature,
  });
  assert.equal(replay.ok, false);
  if (!replay.ok) assert.equal(replay.status, 409);

  // Bad signature rejected
  const badSig = verifySignedGatewayEnvelope(db, {
    action: 'tap',
    device_id: 'RIS-GATE-MAIN-01',
    nonce: 'nonce-unique-2',
    timestamp,
    payload,
    signature: '0'.repeat(64),
  });
  assert.equal(badSig.ok, false);
  if (!badSig.ok) assert.equal(badSig.status, 401);
  delete process.env.RFID_SECRET_GATE_MAIN;
});

test('Immutable ledger keeps UPI pending, blocks duplicate UTR, blocks deletion, and enforces maker-checker', () => {
  const db = createSeedDatabase();
  const accountant = buildSessionUser(
    db.accounts.find((a) => a.role === 'accountant')!,
    'authenticated',
    db
  );
  const admin = buildSessionUser(
    db.accounts.find((a) => a.role === 'admin')!,
    'authenticated',
    db
  );

  // UPI submission with auto_confirm_offline=true MUST still stay Pending Verification
  const submitted = submitPayment(db, accountant, {
    student_id: 'stu-3',
    amount: 6000,
    method: 'UPI',
    reference_number: 'UPI999888777666',
    idempotency_key: 'idem-upi-test',
    auto_confirm_offline: true,
  });
  assert.equal(submitted.ok, true);
  if (submitted.ok) {
    assert.equal(submitted.payment.status, 'Pending Verification');
    assert.equal(submitted.receipt, undefined);

    // Duplicate UTR blocked
    const dup = submitPayment(db, accountant, {
      student_id: 'stu-3',
      amount: 6000,
      method: 'UPI',
      reference_number: 'UPI999888777666',
      idempotency_key: 'idem-upi-test-2',
    });
    assert.equal(dup.ok, false);
    if (!dup.ok) assert.equal(dup.status, 409);

    // Verify locks transaction & issues sequential receipt
    const verified = verifyPayment(db, accountant, submitted.payment.id);
    assert.equal(verified.ok, true);
    if (verified.ok) {
      assert.equal(verified.payment.is_locked, true);
      assert.ok(verified.receipt.receipt_number.startsWith('RIS-RCP-2026-'));

      // Confirmed payment deletion blocked even for admins
      const blocked = assertImmutablePaymentAttemptBlocked(db, admin, verified.payment.id);
      assert.equal(blocked.blocked, true);

      // Maker-checker self-approval blocked
      const req = requestAdjustment(db, accountant, {
        original_payment_id: verified.payment.id,
        type: 'Refund',
        amount: 1000,
        reason: 'Overpayment refund check',
      });
      assert.equal(req.ok, true);
      if (req.ok) {
        const selfApprove = decideAdjustment(db, accountant, req.adjustment.id, 'Approved', 'Trying self');
        assert.equal(selfApprove.ok, false);
        if (!selfApprove.ok) assert.equal(selfApprove.status, 403);

        // Separate checker (Admin) can approve
        const checkerApprove = decideAdjustment(db, admin, req.adjustment.id, 'Approved', 'Verified bank reversal');
        assert.equal(checkerApprove.ok, true);
      }
    }
  }

  const bal = computeStudentBalance(db, 'stu-3');
  assert.equal(bal.net_paid, 5000);
});

test('Password hashing uses salted scrypt and CSV export neutralizes formula injection', () => {
  const { hash, salt } = hashPassword('RoyalSecure!2026');
  assert.equal(verifyPassword('RoyalSecure!2026', hash, salt), true);
  assert.equal(verifyPassword('WrongPassword', hash, salt), false);
  assert.equal(sanitizeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
});

test('Constraint timetable detects infeasible overload and Early Warning flags at-risk students', () => {
  const db = createSeedDatabase();
  const infeasible = generateConstraintTimetable(db, {
    section_id: 'sec-10a',
    subject_requirements: [{ subject: 'Mathematics', teacher_id: 'tch-1', periods_per_week: 40 }],
  });
  assert.equal(infeasible.ok, false);
  assert.ok(infeasible.conflicts.length > 0);

  const warnings = computeAcademicEarlyWarnings(db);
  assert.ok(warnings.some((w) => w.student_id === 'stu-3'));
  assert.ok(warnings.some((w) => w.student_id === 'stu-5'));
});

test('Unified 180s RFID cooldown and Early Warning engine match production rules', async () => {
  const { RFID_DUPLICATE_COOLDOWN_SECONDS, processRfidScanEvent } = await import('../src/services/rfidEngine.ts');
  const { computeEarlyWarningAlerts } = await import('../src/services/analyticsEngine.ts');

  assert.equal(RFID_DUPLICATE_COOLDOWN_SECONDS, 180);

  const devices = [{
    id: 'dev-1',
    device_code: 'RIS-GATE-01',
    location: 'Main Gate',
    direction: 'Entry' as const,
    firmware_version: 'v1',
    connection_status: 'Online' as const,
    auth_mode: 'HMAC-SHA256 Signed Webhook' as const,
    secret_fingerprint: 'fp',
    last_heartbeat_at: '',
    last_sync_at: '',
    pending_offline_count: 0,
    is_active: true,
  }];
  const cards = [{
    id: 'card-1',
    card_uid: '04:AA:BB:CC',
    student_id: 'stu-1',
    status: 'Active' as const,
    issued_at: '2026-04-01T00:00:00.000Z',
    deactivated_at: '',
    replaced_by_card_id: null,
    notes: '',
  }];
  const students = [{
    id: 'stu-1',
    user_id: null,
    admission_number: 'RIS-101',
    full_name: 'Aryan Test',
    date_of_birth: '2012-01-01',
    gender: 'Male',
    class_id: 'cls-10',
    section_id: 'sec-10a',
    roll_number: '1',
    guardian_name: 'Parent',
    phone: '9999999999',
    email: 'a@ris.test',
    address: 'Delhi',
    blood_group: 'O+',
    photo_url: '',
    documents: [],
    is_active: true,
    is_sample: true,
    created_at: '2026-04-01T00:00:00.000Z',
  }];

  const first = processRfidScanEvent({
    devices,
    cards,
    events: [],
    attendance: [],
    students,
    deviceCode: 'RIS-GATE-01',
    cardUid: '04:AA:BB:CC',
    eventTimestamp: '2026-12-27T08:00:00.000Z',
    isSimulated: true,
  });
  assert.equal(first.accepted, true);

  // 150s later MUST be blocked under unified 180s cooldown (old 120s rule would have accepted)
  const blocked150 = processRfidScanEvent({
    devices,
    cards,
    events: [first.eventRecord],
    attendance: first.updatedAttendance,
    students,
    deviceCode: 'RIS-GATE-01',
    cardUid: '04:AA:BB:CC',
    eventTimestamp: '2026-12-27T08:02:30.000Z',
    isSimulated: true,
  });
  assert.equal(blocked150.accepted, false);
  assert.equal(blocked150.eventRecord.sync_status, 'Duplicate Blocked');

  // 181s later MUST be accepted
  const accepted181 = processRfidScanEvent({
    devices,
    cards,
    events: [first.eventRecord],
    attendance: first.updatedAttendance,
    students,
    deviceCode: 'RIS-GATE-01',
    cardUid: '04:AA:BB:CC',
    eventTimestamp: '2026-12-27T08:03:01.000Z',
    isSimulated: true,
  });
  assert.equal(accepted181.accepted, true);

  const mockSnapshot = {
    classes: [{ id: 'cls-10', name: 'Class X', academic_year: '2026-2027', display_order: 1 }],
    sections: [{ id: 'sec-10a', class_id: 'cls-10', name: 'A', class_teacher_id: null, room_number: '101' }],
    students,
    attendance: [
      { id: 'a1', student_id: 'stu-1', class_id: 'cls-10', section_id: 'sec-10a', date: '2026-12-20', status: 'Absent', remarks: '', marked_by_teacher_id: null },
      { id: 'a2', student_id: 'stu-1', class_id: 'cls-10', section_id: 'sec-10a', date: '2026-12-21', status: 'Absent', remarks: '', marked_by_teacher_id: null },
      { id: 'a3', student_id: 'stu-1', class_id: 'cls-10', section_id: 'sec-10a', date: '2026-12-22', status: 'Absent', remarks: '', marked_by_teacher_id: null },
    ],
    examinations: [
      { id: 'ex-1', name: 'UT1', academic_year: '2026-2027', start_date: '2026-08-01', end_date: '2026-08-05', is_published: true },
      { id: 'ex-2', name: 'Mid-Term', academic_year: '2026-2027', start_date: '2026-10-01', end_date: '2026-10-10', is_published: true },
    ],
    marks: [
      { id: 'm1', examination_id: 'ex-1', student_id: 'stu-1', subject_id: 'sub-1', marks_obtained: 80, max_marks: 100, remarks: '' },
      { id: 'm2', examination_id: 'ex-2', student_id: 'stu-1', subject_id: 'sub-1', marks_obtained: 55, max_marks: 100, remarks: '' },
    ],
    homework: [
      { id: 'h1', class_id: 'cls-10', section_id: 'sec-10a', subject_id: 'sub-1', teacher_id: 't1', title: 'HW 1', instructions: '', due_date: '2026-12-10', attachment_url: '', attachment_name: '', created_at: '2026-12-01' },
      { id: 'h2', class_id: 'cls-10', section_id: 'sec-10a', subject_id: 'sub-1', teacher_id: 't1', title: 'HW 2', instructions: '', due_date: '2026-12-12', attachment_url: '', attachment_name: '', created_at: '2026-12-02' },
    ],
    homeworkSubmissions: [],
  } as unknown as Parameters<typeof computeEarlyWarningAlerts>[0];

  const ew = computeEarlyWarningAlerts(mockSnapshot, '2026-12-27');
  assert.equal(ew.length, 1);
  assert.equal(ew[0].riskLevel, 'High');
  assert.equal(ew[0].scoreDropPct, 25);
  assert.equal(ew[0].missingHomeworkCount, 2);
});

