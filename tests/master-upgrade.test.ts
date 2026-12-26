import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeCashbookLedger,
  sanitizeSpreadsheetFormula,
} from '../src/services/accountingEngine';
import {
  evaluateRfidCorrectionDecision,
  filterVisibleComplaints,
  filterVisiblePtmBookings,
  validateParentComplaintInput,
  validatePtmBookingInput,
  type ParentComplaintRecord,
  type PtmBookingRecord,
  type RfidCorrectionRequest,
} from '../src/services/ptmComplaintsEngine';
import type { FeeReceipt, RefundRequest } from '../src/types/school';

test('computeCashbookLedger computes opening, inflows, outflows, mode breakdown, and running balance accurately', () => {
  const baseReceipt = (overrides: Partial<FeeReceipt>): FeeReceipt => ({
    id: 'r1',
    receipt_number: 'RCP-001',
    student_id: 'stu-1',
    academic_session_id: 'sess-2026-27',
    payment_source: 'UPI Submission',
    source_id: 'src-1',
    payment_method: 'UPI',
    transaction_ref: 'UTR123',
    payment_date: '2026-04-05',
    component_breakdown: [],
    total_paid: 5000,
    previous_balance: 5000,
    remaining_balance: 0,
    verified_by: 'Accountant',
    status: 'Issued',
    cancellation_reason: '',
    cancelled_by: '',
    cancelled_at: '',
    created_at: '2026-04-05T10:00:00Z',
    ...overrides,
  });

  const receipts: FeeReceipt[] = [
    // Prior to period -> contributes +2000 to opening balance
    baseReceipt({ id: 'r0', receipt_number: 'RCP-000', payment_date: '2026-03-30', payment_method: 'Cash', total_paid: 2000 }),
    // Inside period
    baseReceipt({ id: 'r1', receipt_number: 'RCP-001', payment_date: '2026-04-02', payment_method: 'UPI', total_paid: 5000 }),
    baseReceipt({ id: 'r2', receipt_number: 'RCP-002', payment_date: '2026-04-03', payment_method: 'Cash', total_paid: 3000 }),
    // Cancelled -> must be ignored
    baseReceipt({ id: 'r3', receipt_number: 'RCP-003', payment_date: '2026-04-03', payment_method: 'Cash', total_paid: 9999, status: 'Cancelled' }),
  ];

  const expenses = [
    {
      id: 'ex1',
      expense_number: 'EXP-001',
      category: 'Stationery',
      title: 'Exam Paper Bundle',
      vendor_name: 'Delhi Printers',
      amount: 1200,
      expense_date: '2026-04-04',
      payment_method: 'Cash Office',
      reference_number: 'VCH-11',
      approval_status: 'Paid',
    },
    {
      id: 'ex2',
      expense_number: 'EXP-002',
      category: 'Electricity',
      title: 'Pending Bill',
      vendor_name: 'BSES',
      amount: 8000,
      expense_date: '2026-04-04',
      payment_method: 'Bank Transfer',
      reference_number: 'PENDING',
      approval_status: 'Pending Approval',
    },
  ];

  const refunds: RefundRequest[] = [
    {
      id: 'rf1',
      student_id: 'stu-1',
      academic_session_id: 'sess-2026-27',
      receipt_id: 'r1',
      amount: 500,
      reason: 'Transport withdrawal',
      status: 'Processed',
      requested_by: 'Accountant',
      approved_by: 'Admin',
      refund_date: '2026-04-05',
      refund_method: 'UPI',
      reference_number: 'REF-001',
      created_at: '2026-04-05T12:00:00Z',
    },
    {
      id: 'rf2',
      student_id: 'stu-1',
      academic_session_id: 'sess-2026-27',
      receipt_id: 'r2',
      amount: 700,
      reason: 'Unapproved request',
      status: 'Requested',
      requested_by: 'Parent',
      approved_by: '',
      refund_date: '2026-04-05',
      refund_method: 'Cash Office',
      reference_number: '',
      created_at: '2026-04-05T12:00:00Z',
    },
  ];

  const result = computeCashbookLedger({
    receipts,
    expenses,
    refunds,
    sessionId: 'sess-2026-27',
    dateFrom: '2026-04-01',
    dateTo: '2026-04-30',
  });

  assert.equal(result.openingBalance, 2000);
  assert.equal(result.totalInflow, 8000);
  assert.equal(result.totalOutflow, 1700);
  assert.equal(result.closingBalance, 8300);
  assert.equal(result.entries.length, 4);
  assert.equal(result.entries[0].running_balance, 7000); // 2000 + 5000
  assert.equal(result.entries[1].running_balance, 10000); // 7000 + 3000
  assert.equal(result.entries[2].running_balance, 8800); // 10000 - 1200
  assert.equal(result.entries[3].running_balance, 8300); // 8800 - 500
  assert.equal(result.byMethod.Cash.net, 1800); // 3000 - 1200
  assert.equal(result.byMethod.UPI.net, 4500); // 5000 - 500
});

test('sanitizeSpreadsheetFormula neutralizes formula-injection prefixes', () => {
  assert.equal(sanitizeSpreadsheetFormula('=SUM(A1:A10)'), "'=SUM(A1:A10)");
  assert.equal(sanitizeSpreadsheetFormula('+cmd|"/C calc"!A0'), "'+cmd|\"/C calc\"!A0");
  assert.equal(sanitizeSpreadsheetFormula('-2+3'), "'-2+3");
  assert.equal(sanitizeSpreadsheetFormula('@SUM(1,2)'), "'@SUM(1,2)");
  assert.equal(sanitizeSpreadsheetFormula('Normal Student Name'), 'Normal Student Name');
});

test('PTM booking validation and visibility strictly enforce parent-child and teacher-section scope', () => {
  assert.equal(
    validatePtmBookingInput({
      studentId: 'stu-other',
      teacherId: 'tch-1',
      preferredDate: '2026-05-10',
      timeSlot: '09:00 AM - 09:20 AM',
      agenda: 'Discuss math test score',
      allowedStudentIds: ['stu-1'],
    }).valid,
    false
  );

  const bookings: PtmBookingRecord[] = [
    {
      id: 'ptm-1',
      student_id: 'stu-1',
      parent_id: 'par-1',
      parent_user_id: 'u-par-1',
      teacher_id: 'tch-1',
      section_id: 'sec-10a',
      preferred_date: '2026-05-10',
      time_slot: '09:00 AM - 09:20 AM',
      mode: 'In-Person',
      agenda: 'Review attendance',
      status: 'Requested',
      teacher_notes: '',
      created_at: '2026-05-01T10:00:00Z',
      updated_at: '2026-05-01T10:00:00Z',
    },
    {
      id: 'ptm-2',
      student_id: 'stu-2',
      parent_id: 'par-2',
      parent_user_id: 'u-par-2',
      teacher_id: 'tch-2',
      section_id: 'sec-9b',
      preferred_date: '2026-05-11',
      time_slot: '10:00 AM - 10:20 AM',
      mode: 'Phone Call',
      agenda: 'Discuss transport pickup',
      status: 'Requested',
      teacher_notes: '',
      created_at: '2026-05-01T11:00:00Z',
      updated_at: '2026-05-01T11:00:00Z',
    },
  ];

  const parentView = filterVisiblePtmBookings({
    bookings,
    role: 'parent',
    parentId: 'par-1',
    parentLinkedStudentIds: ['stu-1'],
  });
  assert.deepEqual(parentView.map((b) => b.id), ['ptm-1']);

  const teacherView = filterVisiblePtmBookings({
    bookings,
    role: 'teacher',
    teacherId: 'tch-1',
    teacherSectionIds: ['sec-10a'],
  });
  assert.deepEqual(teacherView.map((b) => b.id), ['ptm-1']);
});

test('Parent complaint validation and visibility isolate families and restrict accountant scope', () => {
  assert.equal(
    validateParentComplaintInput({
      studentId: 'stu-999',
      subject: 'Unauthorized access',
      description: 'Trying to file complaint for unlinked student.',
      allowedStudentIds: ['stu-1'],
    }).valid,
    false
  );

  const complaints: ParentComplaintRecord[] = [
    {
      id: 'c1',
      ticket_number: 'RIS-GRV-001',
      student_id: 'stu-1',
      parent_id: 'par-1',
      parent_user_id: 'u-par-1',
      category: 'Fee & Accounting',
      priority: 'High',
      subject: 'Duplicate receipt clarification',
      description: 'Please clarify receipt number mismatch.',
      status: 'Open',
      assigned_role: 'accountant',
      response_notes: '',
      resolved_by_name: '',
      resolved_by_role: '',
      resolved_at: null,
      created_at: '2026-05-01T09:00:00Z',
      updated_at: '2026-05-01T09:00:00Z',
    },
    {
      id: 'c2',
      ticket_number: 'RIS-GRV-002',
      student_id: 'stu-2',
      parent_id: 'par-2',
      parent_user_id: 'u-par-2',
      category: 'Transport',
      priority: 'Normal',
      subject: 'Bus delay notice',
      description: 'Bus arrived 15 minutes late today.',
      status: 'Open',
      assigned_role: 'admin',
      response_notes: '',
      resolved_by_name: '',
      resolved_by_role: '',
      resolved_at: null,
      created_at: '2026-05-01T09:30:00Z',
      updated_at: '2026-05-01T09:30:00Z',
    },
  ];

  assert.deepEqual(
    filterVisibleComplaints({
      complaints,
      role: 'parent',
      parentId: 'par-1',
      parentLinkedStudentIds: ['stu-1'],
    }).map((c) => c.id),
    ['c1']
  );

  assert.deepEqual(
    filterVisibleComplaints({ complaints, role: 'accountant' }).map((c) => c.id),
    ['c1']
  );

  assert.deepEqual(
    filterVisibleComplaints({ complaints, role: 'principal' }).map((c) => c.id),
    ['c1', 'c2']
  );
});

test('evaluateRfidCorrectionDecision enforces maker-checker and approver role boundaries', () => {
  const req: RfidCorrectionRequest = {
    id: 'rc-1',
    student_id: 'stu-1',
    class_id: 'cls-10',
    section_id: 'sec-10a',
    attendance_date: '2026-05-01',
    requested_status: 'Present',
    current_status: 'Absent',
    reason: 'RFID card left at home; verified manually at gate register.',
    requested_by_id: 'maker-uid-1',
    requested_by_name: 'Admin Maker',
    requested_by_role: 'admin',
    status: 'Pending',
    reviewed_by_id: null,
    reviewed_by_name: '',
    reviewed_by_role: '',
    reviewer_notes: '',
    reviewed_at: null,
    created_at: '2026-05-01T08:30:00Z',
  };

  // Self-approval blocked
  const selfAttempt = evaluateRfidCorrectionDecision({
    request: req,
    decision: 'Approved',
    reviewerId: 'maker-uid-1',
    reviewerRole: 'admin',
  });
  assert.equal(selfAttempt.allowed, false);
  assert.match(selfAttempt.error, /maker-checker/i);

  // Teacher cannot approve
  const teacherAttempt = evaluateRfidCorrectionDecision({
    request: req,
    decision: 'Approved',
    reviewerId: 'teacher-uid-2',
    reviewerRole: 'teacher',
  });
  assert.equal(teacherAttempt.allowed, false);

  // Separate Principal can approve
  const principalAttempt = evaluateRfidCorrectionDecision({
    request: req,
    decision: 'Approved',
    reviewerId: 'principal-uid-3',
    reviewerRole: 'principal',
  });
  assert.equal(principalAttempt.allowed, true);
});
