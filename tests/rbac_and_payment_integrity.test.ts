import assert from 'node:assert/strict';
import {
  canApproveFinancialAdjustments,
  canApproveLeaveForStaff,
  canCreateRole,
  canCreateStudentInSection,
  canDeleteStudentPermanently,
  canEditEmployeeProfile,
  canManageEmployeeDocuments,
  canManageTargetAccount,
  canModifyFinancialTransactions,
  canResetPasswordFor,
  canTransferStudents,
  canUseUniversalDirectorySearch,
  canViewAuditLogs,
  canViewCounsellingNotes,
  canViewEmployeeConfidentialRemarks,
  canViewEmployeePayroll,
  canViewEmployeeProfile,
  canViewStudentProfile,
  generateUniqueEmployeeCode,
  generateUniqueStudentCode,
  getProfileRoute,
  getStudentProfileEditPermissions,
  getTeacherVisibleStudents,
  parseBulkStudentsCsv,
  sanitizeCsvCell,
  validateUniqueStudent,
  validateUniqueTeacher,
} from '../src/services/rbacEngine.ts';
import {
  IMMUTABLE_PAYMENT_WARNING,
  assertReceiptNotLockedForMutation,
  assertTransactionNotLockedForMutation,
  buildReceiptSnapshot,
  checkIdempotencyDuplicate,
  computeDynamicStudentBalance,
  computeHmacSha256Hex,
  getEligibleAdjustableAmount,
  validateAdjustmentDecision,
  validateAdjustmentRequest,
  verifyWebhookSignature,
} from '../src/services/immutableLedgerEngine.ts';
import type {
  FinancialAdjustmentRecord,
  PaymentTransactionRecord,
  StudentFeeAssignment,
  StudentRecord,
  TeacherAssignment,
  TeacherRecord,
} from '../src/types/school.ts';

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS  ${name}`);
}

const sampleStudents: StudentRecord[] = [
  {
    id: 'stu-1',
    user_id: 'u-stu-1',
    admission_number: 'RIS-2026-101',
    roll_number: '01',
    full_name: 'Riya Verma',
    class_id: 'cls-10',
    section_id: 'sec-10a',
    date_of_birth: '2011-04-12',
    gender: 'Female',
    guardian_name: 'Rajesh Verma',
    phone: '9811000001',
    email: 'riya.verma@example.invalid',
    address: 'New Delhi',
    blood_group: 'B+',
    photo_url: '',
    documents: [],
    is_active: true,
    is_sample: true,
    created_at: '2026-04-01T00:00:00.000Z',
  },
  {
    id: 'stu-2',
    user_id: 'u-stu-2',
    admission_number: 'RIS-2026-102',
    roll_number: '02',
    full_name: 'Kabir Mehta',
    class_id: 'cls-9',
    section_id: 'sec-9b',
    date_of_birth: '2012-08-21',
    gender: 'Male',
    guardian_name: 'Anita Mehta',
    phone: '9811000002',
    email: 'kabir.mehta@example.invalid',
    address: 'New Delhi',
    blood_group: 'O+',
    photo_url: '',
    documents: [],
    is_active: true,
    is_sample: true,
    created_at: '2026-04-01T00:00:00.000Z',
  },
];

const sampleTeachers: TeacherRecord[] = [
  {
    id: 'tch-1',
    user_id: 'u-tch-1',
    employee_id: 'TCH-2026-01',
    full_name: 'Dr. Meera Iyer',
    designation: 'PGT Mathematics',
    department: 'Mathematics',
    qualification: 'PhD',
    subjects: ['Mathematics'],
    phone: '9811000101',
    email: 'meera.iyer@example.invalid',
    can_edit_attendance: true,
    can_message_parents: true,
    attendance_status_today: 'Present',
    is_active: true,
    is_sample: true,
    created_at: '2026-04-01T00:00:00.000Z',
  },
];

const assignments: TeacherAssignment[] = [
  {
    id: 'ta-1',
    teacher_id: 'tch-1',
    class_id: 'cls-10',
    section_id: 'sec-10a',
    subject_id: 'sub-math10',
    is_class_teacher: true,
  },
];

const confirmedTxn: PaymentTransactionRecord = {
  id: 'txn-1',
  idempotency_key: 'idem-001',
  student_id: 'stu-1',
  academic_session_id: 'sess-2026-27',
  channel: 'online_gateway',
  payment_method: 'Online Gateway',
  amount: 10000,
  currency: 'INR',
  payment_date: '2026-05-01',
  gateway_name: 'Razorpay',
  gateway_order_id: 'order_1',
  gateway_payment_id: 'pay_ABC123',
  reference_number: 'REF-1001',
  cheque_number: '',
  bank_name: '',
  fee_category_label: 'Tuition Fee',
  installment_label: 'Quarter 1',
  component_allocations: [],
  supporting_doc_name: '',
  supporting_doc_url: '',
  remarks: '',
  status: 'Confirmed',
  webhook_verified: true,
  is_locked: true,
  locked_at: '2026-05-01T10:00:00.000Z',
  confirmed_by_id: 'system-webhook',
  confirmed_by_name: 'Verified Gateway Webhook',
  confirmed_by_role: 'super_admin',
  confirmed_at: '2026-05-01T10:00:00.000Z',
  receipt_id: 'rcp-1',
  created_at: '2026-05-01T10:00:00.000Z',
};

const feeAssignments: StudentFeeAssignment[] = [
  {
    id: 'sfa-1',
    student_id: 'stu-1',
    academic_session_id: 'sess-2026-27',
    fee_structure_id: 'fs-10',
    fee_category_id: 'fc-tuition',
    component_name: 'Tuition Fee',
    installment_label: 'Quarter 1 Tuition',
    due_date: '2026-04-15',
    base_amount: 15000,
    discount_amount: 1000,
    late_fee_amount: 0,
    amount_paid: 10000,
    status: 'Partial',
    is_carried_forward: false,
    carried_from_session_id: null,
    created_at: '2026-04-01T00:00:00.000Z',
  },
];

async function run() {
  // 1. Hierarchical account creation rules
  await test('1. Admin can create principal, teacher, student, and staff but not super_admin', () => {
    assert.equal(canCreateRole('super_admin', 'super_admin'), true);
    assert.equal(canCreateRole('admin', 'principal'), true);
    assert.equal(canCreateRole('admin', 'teacher'), true);
    assert.equal(canCreateRole('admin', 'student'), true);
    assert.equal(canCreateRole('admin', 'super_admin'), false);
  });

  // 2. Principal restrictions
  await test('2. Principal cannot create or manage admin/super_admin accounts', () => {
    assert.equal(canCreateRole('principal', 'teacher'), true);
    assert.equal(canCreateRole('principal', 'student'), true);
    assert.equal(canCreateRole('principal', 'admin'), false);
    assert.equal(canCreateRole('principal', 'super_admin'), false);
    assert.equal(canManageTargetAccount('principal', 'admin'), false);
    assert.equal(canManageTargetAccount('principal', 'principal'), false);
    assert.equal(canManageTargetAccount('principal', 'teacher'), true);
  });

  // 3. Teacher creation & management boundaries
  await test('3. Teacher can only create and manage student accounts', () => {
    assert.equal(canCreateRole('teacher', 'student'), true);
    assert.equal(canCreateRole('teacher', 'teacher'), false);
    assert.equal(canCreateRole('teacher', 'principal'), false);
    assert.equal(canCreateRole('teacher', 'admin'), false);
    assert.equal(canManageTargetAccount('teacher', 'student'), true);
    assert.equal(canManageTargetAccount('teacher', 'teacher'), false);
  });

  // 4. Student cannot create or manage any accounts
  await test('4. Student has zero account creation/management permissions', () => {
    assert.equal(canCreateRole('student', 'student'), false);
    assert.equal(canManageTargetAccount('student', 'student'), false);
    assert.equal(canTransferStudents('student'), false);
  });

  // 5. Password reset hierarchy
  await test('5. Password reset enforces strict subordinate hierarchy', () => {
    assert.equal(canResetPasswordFor('admin', 'principal'), true);
    assert.equal(canResetPasswordFor('admin', 'super_admin'), false);
    assert.equal(canResetPasswordFor('principal', 'teacher'), true);
    assert.equal(canResetPasswordFor('principal', 'admin'), false);
    assert.equal(canResetPasswordFor('teacher', 'student'), false);
  });

  // 6. Teacher section scoping
  await test('6. Teacher only sees and creates students in assigned sections', () => {
    const visible = getTeacherVisibleStudents('tch-1', sampleStudents, assignments);
    assert.deepEqual(
      visible.map((s) => s.id),
      ['stu-1']
    );
    assert.equal(
      canCreateStudentInSection({
        actorRole: 'teacher',
        actorTeacherId: 'tch-1',
        sectionId: 'sec-10a',
        assignments,
      }).allowed,
      true
    );
    assert.equal(
      canCreateStudentInSection({
        actorRole: 'teacher',
        actorTeacherId: 'tch-1',
        sectionId: 'sec-9b',
        assignments,
      }).allowed,
      false
    );
  });

  // 7. Confidential notes & audit logs & permanent deletion
  await test('7. Counselling notes, audit logs, and permanent delete are strictly restricted', () => {
    assert.equal(canViewCounsellingNotes('super_admin'), true);
    assert.equal(canViewCounsellingNotes('admin'), true);
    assert.equal(canViewCounsellingNotes('principal'), true);
    assert.equal(canViewCounsellingNotes('teacher'), false);
    assert.equal(canViewCounsellingNotes('student'), false);

    assert.equal(canViewAuditLogs('admin'), true);
    assert.equal(canViewAuditLogs('principal'), false);
    assert.equal(canViewAuditLogs('teacher'), false);

    assert.equal(canDeleteStudentPermanently('super_admin'), true);
    assert.equal(canDeleteStudentPermanently('admin'), false);
    assert.equal(canDeleteStudentPermanently('principal'), false);
    assert.equal(canDeleteStudentPermanently('teacher'), false);
  });

  // 8. Principal financial restrictions
  await test('8. Principal cannot modify or approve confirmed financial transactions', () => {
    assert.equal(canModifyFinancialTransactions('principal'), false);
    assert.equal(canApproveFinancialAdjustments('principal'), false);
    assert.equal(canModifyFinancialTransactions('accountant'), true);
    assert.equal(canApproveFinancialAdjustments('accountant'), true);
  });

  // 9. Unique ID generators & duplicate validation
  await test('9. Duplicate admission number, email, and employee ID are rejected', () => {
    const dupStu = validateUniqueStudent(sampleStudents, {
      admission_number: 'RIS-2026-101',
      email: 'riya.verma@example.invalid',
    });
    assert.equal(dupStu.valid, false);
    assert.equal(dupStu.errors.length, 2);

    const dupTch = validateUniqueTeacher(sampleTeachers, {
      employee_id: 'TCH-2026-01',
      email: 'meera.iyer@example.invalid',
    });
    assert.equal(dupTch.valid, false);
    assert.equal(dupTch.errors.length, 2);

    const nextStuCode = generateUniqueStudentCode(sampleStudents, 2026);
    assert.equal(nextStuCode.startsWith('RIS-2026-'), true);
    const nextEmpCode = generateUniqueEmployeeCode(sampleTeachers, 'TCH');
    assert.equal(nextEmpCode.includes('TCH-'), true);
  });

  // 10. Bulk CSV import validation & formula-injection sanitization
  await test('10. CSV parser flags duplicates/bad email/phone and sanitizes formula injection', () => {
    const csv = [
      'full_name,admission_number,roll_number,class,section,email,phone',
      'Valid Student,RIS-2026-200,12,Class X,A,valid@example.invalid,9811009999',
      'Dup Student,RIS-2026-101,13,Class X,A,bad-email,12',
    ].join('\n');
    const rows = parseBulkStudentsCsv(csv, sampleStudents);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].errors.length, 0);
    assert.ok(rows[1].errors.some((e) => e.includes('Duplicate admission number')));
    assert.ok(rows[1].errors.some((e) => e.includes('Invalid email')));
    assert.ok(rows[1].errors.some((e) => e.includes('Invalid contact number')));

    assert.equal(sanitizeCsvCell('=SUM(A1:A2)'), `"'=SUM(A1:A2)"`);
    assert.equal(sanitizeCsvCell('+cmd'), `"'+cmd"`);
    assert.equal(sanitizeCsvCell('Normal Name'), `"Normal Name"`);
  });

  // 11. Exact mandatory warning string
  await test('11. Offline payment confirmation warning matches exact required wording', () => {
    assert.equal(
      IMMUTABLE_PAYMENT_WARNING,
      'Once this payment is confirmed, the original financial record cannot be edited or deleted.'
    );
  });

  // 12. Immutable confirmed transaction lock
  await test('12. Locked confirmed transactions refuse mutation', () => {
    assert.throws(
      () => assertTransactionNotLockedForMutation(confirmedTxn),
      /Immutable ledger violation/
    );
    const pendingTxn: PaymentTransactionRecord = {
      ...confirmedTxn,
      id: 'txn-pending',
      status: 'Pending',
      is_locked: false,
    };
    assert.doesNotThrow(() => assertTransactionNotLockedForMutation(pendingTxn));
  });

  // 13. Immutable locked receipt
  await test('13. Locked issued receipts refuse direct mutation and preserve snapshots', () => {
    const snap = buildReceiptSnapshot({
      receiptNumber: 'RIS/2026-27/0099',
      schoolName: 'Royal International School',
      studentName: 'Riya Verma',
      admissionNumber: 'RIS-2026-101',
      className: 'Class X',
      sectionName: 'A',
      sessionName: '2026-27',
      studentId: 'stu-1',
      sessionId: 'sess-2026-27',
      paymentSource: 'Online Gateway',
      sourceId: 'txn-1',
      paymentTransactionId: 'txn-1',
      paymentMethod: 'Razorpay',
      transactionRef: 'pay_ABC123',
      paymentDate: '2026-05-01',
      feeCategoryLabel: 'Tuition Fee',
      installmentLabel: 'Q1',
      componentBreakdown: [],
      totalPaid: 10000,
      previousBalance: 14000,
      remainingBalance: 4000,
      confirmedByName: 'Verified Gateway Webhook',
      confirmedByRole: 'super_admin',
      nowIso: '2026-05-01T10:00:00.000Z',
    });
    assert.equal(snap.is_locked, true);
    assert.equal(snap.student_name_snapshot, 'Riya Verma');
    assert.equal(snap.class_name_snapshot, 'Class X');
    assert.equal(snap.confirmed_by_name_snapshot, 'Verified Gateway Webhook');
    assert.throws(() => assertReceiptNotLockedForMutation(snap), /Immutable receipt violation/);
  });

  // 14. Idempotency & duplicate gateway/reference deduplication
  await test('14. Idempotency key, gateway payment ID, and reference duplicates are detected', () => {
    assert.equal(checkIdempotencyDuplicate([confirmedTxn], 'idem-001').isDuplicate, true);
    assert.equal(
      checkIdempotencyDuplicate([confirmedTxn], 'idem-new', 'PAY_ABC123').isDuplicate,
      true
    );
    assert.equal(
      checkIdempotencyDuplicate([confirmedTxn], 'idem-new', 'pay_new', 'ref-1001').isDuplicate,
      true
    );
    assert.equal(
      checkIdempotencyDuplicate([confirmedTxn], 'idem-new', 'pay_new', 'REF-9999').isDuplicate,
      false
    );
  });

  // 15. HMAC-SHA256 webhook signature verification
  await test('15. HMAC-SHA256 webhook verification accepts valid signature and rejects tampered payload', async () => {
    const secret = 'test-webhook-secret-value';
    const payload = JSON.stringify({ event: 'payment.captured', id: 'pay_ABC123', amount: 10000 });
    const validSig = await computeHmacSha256Hex(secret, payload);

    assert.equal(await verifyWebhookSignature(secret, payload, validSig), true);
    assert.equal(await verifyWebhookSignature(secret, payload + ' ', validSig), false);
    assert.equal(await verifyWebhookSignature(secret, payload, 'deadbeef'), false);
    assert.equal(await verifyWebhookSignature('', payload, validSig), false);
  });

  // 16. Mandatory reason & valid amount on adjustment requests
  await test('16. Adjustment request requires valid reason and positive amount', () => {
    assert.equal(
      validateAdjustmentRequest({
        adjustmentType: 'Refund',
        amount: 2000,
        reason: 'ok',
        originalTxn: confirmedTxn,
        allAdjustments: [],
      }).valid,
      false
    );
    assert.equal(
      validateAdjustmentRequest({
        adjustmentType: 'Refund',
        amount: 0,
        reason: 'Approved scholarship refund',
        originalTxn: confirmedTxn,
        allAdjustments: [],
      }).valid,
      false
    );
    assert.equal(
      validateAdjustmentRequest({
        adjustmentType: 'Refund',
        amount: 2500,
        reason: 'Partial fee refund for bus route withdrawal',
        originalTxn: confirmedTxn,
        allAdjustments: [],
      }).valid,
      true
    );
  });

  // 17. Over-refund & cumulative reversal guard
  await test('17. Cumulative over-refund and duplicate over-reversal are blocked', () => {
    const existingAdj: FinancialAdjustmentRecord[] = [
      {
        id: 'adj-1',
        adjustment_number: 'ADJ-2026-0001',
        adjustment_type: 'Refund',
        execution_mode: 'Gateway Refund',
        student_id: 'stu-1',
        academic_session_id: 'sess-2026-27',
        original_transaction_id: 'txn-1',
        original_receipt_id: 'rcp-1',
        amount: 7000,
        reason: 'Bus withdrawal refund',
        supporting_reference: '',
        gateway_refund_id: '',
        status: 'Approved',
        requested_by_id: 'acc-1',
        requested_by_name: 'Accountant A',
        requested_by_role: 'accountant',
        requested_at: '2026-05-05T10:00:00.000Z',
        approved_by_id: 'admin-1',
        approved_by_name: 'Admin B',
        approved_by_role: 'admin',
        approved_at: '2026-05-05T12:00:00.000Z',
        decision_notes: 'Verified',
        idempotency_key: 'adj-idem-1',
      },
    ];
    const elig = getEligibleAdjustableAmount(confirmedTxn, existingAdj);
    assert.equal(elig.remainingEligible, 3000);

    const overReq = validateAdjustmentRequest({
      adjustmentType: 'Reversal',
      amount: 3500,
      reason: 'Attempted excess reversal',
      originalTxn: confirmedTxn,
      allAdjustments: existingAdj,
    });
    assert.equal(overReq.valid, false);
    assert.match(overReq.error, /Over-reversal blocked/);
  });

  // 18. Maker-checker self-approval block
  await test('18. Maker-checker strictly blocks self-approval and unauthorized approvers', () => {
    const pendingAdj: FinancialAdjustmentRecord = {
      id: 'adj-2',
      adjustment_number: 'ADJ-2026-0002',
      adjustment_type: 'Reversal',
      execution_mode: 'Bookkeeping Adjustment',
      student_id: 'stu-1',
      academic_session_id: 'sess-2026-27',
      original_transaction_id: 'txn-1',
      original_receipt_id: 'rcp-1',
      amount: 2000,
      reason: 'Duplicate entry reversal',
      supporting_reference: '',
      gateway_refund_id: '',
      status: 'Pending Approval',
      requested_by_id: 'acc-1',
      requested_by_name: 'Accountant A',
      requested_by_role: 'accountant',
      requested_at: '2026-05-06T10:00:00.000Z',
      approved_by_id: null,
      approved_by_name: '',
      approved_by_role: '',
      approved_at: null,
      decision_notes: '',
      idempotency_key: 'adj-idem-2',
    };

    const selfApprove = validateAdjustmentDecision({
      adjustment: pendingAdj,
      approverId: 'acc-1',
      approverRole: 'accountant',
      decision: 'Approve',
      originalTxn: confirmedTxn,
      allAdjustments: [pendingAdj],
    });
    assert.equal(selfApprove.valid, false);
    assert.match(selfApprove.error, /Maker-checker violation/);

    const principalApprove = validateAdjustmentDecision({
      adjustment: pendingAdj,
      approverId: 'prin-1',
      approverRole: 'principal',
      decision: 'Approve',
      originalTxn: confirmedTxn,
      allAdjustments: [pendingAdj],
    });
    assert.equal(principalApprove.valid, false);

    const peerApprove = validateAdjustmentDecision({
      adjustment: pendingAdj,
      approverId: 'admin-1',
      approverRole: 'admin',
      decision: 'Approve',
      originalTxn: confirmedTxn,
      allAdjustments: [pendingAdj],
    });
    assert.equal(peerApprove.valid, true);
  });

  // 19. Dynamic balance derivation without mutating original transaction
  await test('19. Dynamic student balance derives from charges + confirmed txns + approved adjustments', () => {
    const adjs: FinancialAdjustmentRecord[] = [
      {
        id: 'adj-r',
        adjustment_number: 'ADJ-2026-0003',
        adjustment_type: 'Refund',
        execution_mode: 'Gateway Refund',
        student_id: 'stu-1',
        academic_session_id: 'sess-2026-27',
        original_transaction_id: 'txn-1',
        original_receipt_id: 'rcp-1',
        amount: 2000,
        reason: 'Partial refund',
        supporting_reference: '',
        gateway_refund_id: '',
        status: 'Approved',
        requested_by_id: 'acc-1',
        requested_by_name: 'Accountant A',
        requested_by_role: 'accountant',
        requested_at: '2026-05-07T10:00:00.000Z',
        approved_by_id: 'admin-1',
        approved_by_name: 'Admin B',
        approved_by_role: 'admin',
        approved_at: '2026-05-07T11:00:00.000Z',
        decision_notes: '',
        idempotency_key: 'adj-idem-3',
      },
      {
        id: 'adj-p',
        adjustment_number: 'ADJ-2026-0004',
        adjustment_type: 'Additional Payment',
        execution_mode: 'Bookkeeping Adjustment',
        student_id: 'stu-1',
        academic_session_id: 'sess-2026-27',
        original_transaction_id: null,
        original_receipt_id: null,
        amount: 1500,
        reason: 'Additional balance settlement',
        supporting_reference: '',
        gateway_refund_id: '',
        status: 'Processed',
        requested_by_id: 'acc-1',
        requested_by_name: 'Accountant A',
        requested_by_role: 'accountant',
        requested_at: '2026-05-08T10:00:00.000Z',
        approved_by_id: 'admin-1',
        approved_by_name: 'Admin B',
        approved_by_role: 'admin',
        approved_at: '2026-05-08T11:00:00.000Z',
        decision_notes: '',
        idempotency_key: 'adj-idem-4',
      },
      {
        id: 'adj-pending',
        adjustment_number: 'ADJ-2026-0005',
        adjustment_type: 'Refund',
        execution_mode: 'Gateway Refund',
        student_id: 'stu-1',
        academic_session_id: 'sess-2026-27',
        original_transaction_id: 'txn-1',
        original_receipt_id: 'rcp-1',
        amount: 5000,
        reason: 'Pending refund should not affect balance yet',
        supporting_reference: '',
        gateway_refund_id: '',
        status: 'Pending Approval',
        requested_by_id: 'acc-1',
        requested_by_name: 'Accountant A',
        requested_by_role: 'accountant',
        requested_at: '2026-05-09T10:00:00.000Z',
        approved_by_id: null,
        approved_by_name: '',
        approved_by_role: '',
        approved_at: null,
        decision_notes: '',
        idempotency_key: 'adj-idem-5',
      },
    ];
    const bal = computeDynamicStudentBalance({
      studentId: 'stu-1',
      sessionId: 'sess-2026-27',
      assignments: feeAssignments,
      transactions: [confirmedTxn],
      adjustments: adjs,
    });
    assert.equal(bal.totalCharges, 14000);
    assert.equal(bal.confirmedPayments, 10000);
    assert.equal(bal.reversalsAndRefunds, 2000);
    assert.equal(bal.additionalPaymentsAndCredits, 1500);
    assert.equal(bal.netPaid, 9500);
    assert.equal(bal.netOutstanding, 4500);
  });

  // 20. Pending approval reserves refundable amount against double-request
  await test('20. Pending refund reserves eligible amount to prevent concurrent over-refund requests', () => {
    const pendingRefund: FinancialAdjustmentRecord[] = [
      {
        id: 'adj-res',
        adjustment_number: 'ADJ-2026-0006',
        adjustment_type: 'Refund',
        execution_mode: 'Gateway Refund',
        student_id: 'stu-1',
        academic_session_id: 'sess-2026-27',
        original_transaction_id: 'txn-1',
        original_receipt_id: 'rcp-1',
        amount: 8000,
        reason: 'Awaiting checker sign-off',
        supporting_reference: '',
        gateway_refund_id: '',
        status: 'Pending Approval',
        requested_by_id: 'acc-1',
        requested_by_name: 'Accountant A',
        requested_by_role: 'accountant',
        requested_at: '2026-05-09T10:00:00.000Z',
        approved_by_id: null,
        approved_by_name: '',
        approved_by_role: '',
        approved_at: null,
        decision_notes: '',
        idempotency_key: 'adj-idem-6',
      },
    ];
    const second = validateAdjustmentRequest({
      adjustmentType: 'Refund',
      amount: 3000,
      reason: 'Second concurrent refund attempt',
      originalTxn: confirmedTxn,
      allAdjustments: pendingRefund,
    });
    assert.equal(second.valid, false);
    assert.match(second.error, /Over-refund blocked/);
  });

  // 21. Centralized profile URL generation
  await test('21. Centralized profile routes safely encode IDs', () => {
    assert.equal(getProfileRoute('student', 'stu-1'), '/students/stu-1');
    assert.equal(getProfileRoute('teacher', 'tch-1'), '/teachers/tch-1');
    assert.equal(getProfileRoute('staff', 'emp-1'), '/staff/emp-1');
    assert.equal(getProfileRoute('student', 'stu/1 2'), '/students/stu%2F1%202');
  });

  // 22. Student 360 profile access scoping (incl. URL manipulation protection)
  await test('22. Student 360 profile access blocks unauthorized teachers, parents, and students', () => {
    const riya = sampleStudents[0]; // sec-10a
    const kabir = sampleStudents[1]; // sec-9b
    const links = [{ id: 'sp-1', parent_id: 'par-1', student_id: 'stu-1', relationship: 'Father' }];

    assert.equal(canViewStudentProfile({ actorRole: 'super_admin', student: kabir, assignments, studentParentLinks: links }), true);
    assert.equal(canViewStudentProfile({ actorRole: 'admin', student: kabir, assignments, studentParentLinks: links }), true);
    assert.equal(canViewStudentProfile({ actorRole: 'principal', student: kabir, assignments, studentParentLinks: links }), true);
    assert.equal(canViewStudentProfile({ actorRole: 'teacher', actorTeacherId: 'tch-1', student: riya, assignments, studentParentLinks: links }), true);
    assert.equal(canViewStudentProfile({ actorRole: 'teacher', actorTeacherId: 'tch-1', student: kabir, assignments, studentParentLinks: links }), false);
    assert.equal(canViewStudentProfile({ actorRole: 'parent', actorLinkedEntityId: 'par-1', student: riya, assignments, studentParentLinks: links }), true);
    assert.equal(canViewStudentProfile({ actorRole: 'parent', actorLinkedEntityId: 'par-1', student: kabir, assignments, studentParentLinks: links }), false);
    assert.equal(canViewStudentProfile({ actorRole: 'student', actorLinkedEntityId: 'stu-1', student: riya, assignments, studentParentLinks: links }), true);
    assert.equal(canViewStudentProfile({ actorRole: 'student', actorLinkedEntityId: 'stu-1', student: kabir, assignments, studentParentLinks: links }), false);
  });

  // 23. Field-level edit permissions on Student 360 profile
  await test('23. Teachers cannot edit sensitive student fields or transfer classes from Student 360', () => {
    const riya = sampleStudents[0]; // sec-10a (assigned to tch-1)
    const kabir = sampleStudents[1]; // sec-9b (not assigned to tch-1)

    const adminPerms = getStudentProfileEditPermissions({ actorRole: 'admin', student: riya, assignments });
    assert.equal(adminPerms.canEditSensitive, true);
    assert.equal(adminPerms.canToggleStatus, true);
    assert.equal(adminPerms.canResetPassword, true);
    assert.equal(adminPerms.canViewFees, true);
    assert.equal(adminPerms.canViewCounselling, true);

    const assignedTeacherPerms = getStudentProfileEditPermissions({
      actorRole: 'teacher',
      actorTeacherId: 'tch-1',
      student: riya,
      assignments,
    });
    assert.equal(assignedTeacherPerms.canEditPersonal, true);
    assert.equal(assignedTeacherPerms.canEditAcademic, true);
    assert.equal(assignedTeacherPerms.canEditSensitive, false);
    assert.equal(assignedTeacherPerms.canToggleStatus, false);
    assert.equal(assignedTeacherPerms.canResetPassword, false);
    assert.equal(assignedTeacherPerms.canViewFees, false);
    assert.equal(assignedTeacherPerms.canViewCounselling, false);

    const unassignedTeacherPerms = getStudentProfileEditPermissions({
      actorRole: 'teacher',
      actorTeacherId: 'tch-1',
      student: kabir,
      assignments,
    });
    assert.equal(unassignedTeacherPerms.canEditPersonal, false);
    assert.equal(unassignedTeacherPerms.canEditAcademic, false);

    const studentPerms = getStudentProfileEditPermissions({ actorRole: 'student', student: riya, assignments });
    assert.equal(studentPerms.canEditPersonal, false);
    assert.equal(studentPerms.canEditAcademic, false);
    assert.equal(studentPerms.canViewFees, false);
  });

  // 24. Employee 360 profile visibility hierarchy
  await test('24. Employee 360 visibility enforces self/superior scoping and hides admin profiles from subordinates', () => {
    assert.equal(canViewEmployeeProfile({ actorRole: 'super_admin', targetKind: 'staff', targetId: 'emp-1', targetRole: 'admin' }), true);
    assert.equal(canViewEmployeeProfile({ actorRole: 'admin', targetKind: 'teacher', targetId: 'tch-1', targetRole: 'teacher' }), true);
    assert.equal(canViewEmployeeProfile({ actorRole: 'admin', targetKind: 'staff', targetId: 'emp-sa', targetRole: 'super_admin' }), false);
    assert.equal(canViewEmployeeProfile({ actorRole: 'principal', targetKind: 'teacher', targetId: 'tch-1', targetRole: 'teacher' }), true);
    assert.equal(canViewEmployeeProfile({ actorRole: 'principal', targetKind: 'staff', targetId: 'emp-adm', targetRole: 'admin' }), false);
    assert.equal(canViewEmployeeProfile({ actorRole: 'teacher', actorLinkedEntityId: 'tch-1', targetKind: 'teacher', targetId: 'tch-1', targetRole: 'teacher' }), true);
    assert.equal(canViewEmployeeProfile({ actorRole: 'teacher', actorLinkedEntityId: 'tch-1', targetKind: 'teacher', targetId: 'tch-2', targetRole: 'teacher' }), false);
    assert.equal(canViewEmployeeProfile({ actorRole: 'student', actorLinkedEntityId: 'stu-1', targetKind: 'teacher', targetId: 'tch-1', targetRole: 'teacher' }), false);
  });

  // 25. Subordinate cannot edit superior or peer employee profile
  await test('25. Subordinates cannot modify superior or unauthorized employee accounts', () => {
    assert.equal(canEditEmployeeProfile({ actorRole: 'super_admin', targetKind: 'staff', targetId: 'emp-1', targetRole: 'admin' }), true);
    assert.equal(canEditEmployeeProfile({ actorRole: 'admin', targetKind: 'teacher', targetId: 'tch-1', targetRole: 'teacher' }), true);
    assert.equal(canEditEmployeeProfile({ actorRole: 'admin', targetKind: 'staff', targetId: 'emp-sa', targetRole: 'super_admin' }), false);
    assert.equal(canEditEmployeeProfile({ actorRole: 'principal', targetKind: 'teacher', targetId: 'tch-1', targetRole: 'teacher' }), true);
    assert.equal(canEditEmployeeProfile({ actorRole: 'principal', targetKind: 'staff', targetId: 'emp-adm', targetRole: 'admin' }), false);
    assert.equal(canEditEmployeeProfile({ actorRole: 'principal', targetKind: 'staff', targetId: 'emp-pr2', targetRole: 'principal' }), false);
    assert.equal(canEditEmployeeProfile({ actorRole: 'teacher', actorLinkedEntityId: 'tch-1', targetKind: 'teacher', targetId: 'tch-1', targetRole: 'teacher' }), false);
  });

  // 26. Strict payroll isolation (never exposed merely by viewing general profile)
  await test('26. Payroll data is strictly isolated to super_admin, accountant, or self', () => {
    assert.equal(canViewEmployeePayroll({ actorRole: 'super_admin', actorLinkedEntityId: 'sa-1', targetId: 'tch-1' }), true);
    assert.equal(canViewEmployeePayroll({ actorRole: 'accountant', actorLinkedEntityId: 'acc-1', targetId: 'tch-1' }), true);
    assert.equal(canViewEmployeePayroll({ actorRole: 'teacher', actorLinkedEntityId: 'tch-1', targetId: 'tch-1' }), true);
    assert.equal(canViewEmployeePayroll({ actorRole: 'admin', actorLinkedEntityId: 'adm-1', targetId: 'tch-1' }), false);
    assert.equal(canViewEmployeePayroll({ actorRole: 'principal', actorLinkedEntityId: 'pri-1', targetId: 'tch-1' }), false);
    assert.equal(canViewEmployeePayroll({ actorRole: 'teacher', actorLinkedEntityId: 'tch-1', targetId: 'tch-2' }), false);
  });

  // 27. Confidential HR remarks, document verification, and leave approvals
  await test('27. Confidential HR remarks, document verification, and leave approval enforce role rules', () => {
    assert.equal(canViewEmployeeConfidentialRemarks('super_admin'), true);
    assert.equal(canViewEmployeeConfidentialRemarks('admin'), true);
    assert.equal(canViewEmployeeConfidentialRemarks('principal'), true);
    assert.equal(canViewEmployeeConfidentialRemarks('teacher'), false);
    assert.equal(canViewEmployeeConfidentialRemarks('accountant'), false);

    assert.equal(canManageEmployeeDocuments({ actorRole: 'admin', targetId: 'tch-1', targetRole: 'teacher' }), true);
    assert.equal(canManageEmployeeDocuments({ actorRole: 'admin', targetId: 'sa-1', targetRole: 'super_admin' }), false);
    assert.equal(canManageEmployeeDocuments({ actorRole: 'principal', targetId: 'tch-1', targetRole: 'teacher' }), true);
    assert.equal(canManageEmployeeDocuments({ actorRole: 'principal', targetId: 'adm-1', targetRole: 'admin' }), false);
    assert.equal(canManageEmployeeDocuments({ actorRole: 'teacher', actorLinkedEntityId: 'tch-1', targetId: 'tch-1', targetRole: 'teacher' }), false);

    assert.equal(canApproveLeaveForStaff({ actorRole: 'admin', targetRole: 'teacher' }), true);
    assert.equal(canApproveLeaveForStaff({ actorRole: 'principal', targetRole: 'teacher' }), true);
    assert.equal(canApproveLeaveForStaff({ actorRole: 'principal', targetRole: 'employee' }), true);
    assert.equal(canApproveLeaveForStaff({ actorRole: 'principal', targetRole: 'admin' }), false);
    assert.equal(canApproveLeaveForStaff({ actorRole: 'teacher', targetRole: 'teacher' }), false);
  });

  // 28. Universal directory search access
  await test('28. Universal directory search is restricted to authorized staff roles', () => {
    assert.equal(canUseUniversalDirectorySearch('super_admin'), true);
    assert.equal(canUseUniversalDirectorySearch('admin'), true);
    assert.equal(canUseUniversalDirectorySearch('principal'), true);
    assert.equal(canUseUniversalDirectorySearch('teacher'), true);
    assert.equal(canUseUniversalDirectorySearch('accountant'), true);
    assert.equal(canUseUniversalDirectorySearch('student'), false);
    assert.equal(canUseUniversalDirectorySearch('parent'), false);
  });

  console.log(`\nALL ${passed} TESTS PASSED`);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
