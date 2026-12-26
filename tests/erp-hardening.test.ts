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
