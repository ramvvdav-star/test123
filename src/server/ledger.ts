import crypto from 'node:crypto';
import type {
  ErpDatabase,
  FeeReceipt,
  FinancialAdjustment,
  PaymentMethod,
  PaymentTransaction,
  SessionUser,
} from '../shared/types.ts';
import { appendAuditLog } from './store.ts';

export function roundMoney(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function computeStudentBalance(db: ErpDatabase, studentId: string) {
  const assignments = db.student_fee_assignments.filter((a) => a.student_id === studentId);
  const totalBase = roundMoney(assignments.reduce((s, a) => s + a.base_amount, 0));
  const totalConcession = roundMoney(assignments.reduce((s, a) => s + a.concession_amount, 0));
  const totalLateFee = roundMoney(assignments.reduce((s, a) => s + a.late_fee_amount, 0));
  const totalCarryForward = roundMoney(assignments.reduce((s, a) => s + a.carry_forward_amount, 0));
  const grossPayable = roundMoney(totalBase + totalLateFee + totalCarryForward - totalConcession);

  const confirmedPayments = db.payment_transactions.filter(
    (p) => p.student_id === studentId && p.status === 'Confirmed'
  );
  const pendingPayments = db.payment_transactions.filter(
    (p) => p.student_id === studentId && p.status === 'Pending Verification'
  );
  const totalConfirmedPaid = roundMoney(confirmedPayments.reduce((s, p) => s + p.amount, 0));
  const totalPendingVerification = roundMoney(pendingPayments.reduce((s, p) => s + p.amount, 0));

  const approvedAdjustments = db.financial_adjustments.filter(
    (adj) => adj.student_id === studentId && adj.status === 'Approved'
  );
  const totalRefundedOrReversed = roundMoney(
    approvedAdjustments
      .filter((a) => a.type === 'Refund' || a.type === 'Reversal')
      .reduce((s, a) => s + a.amount, 0)
  );
  const totalApprovedWaivers = roundMoney(
    approvedAdjustments
      .filter((a) => a.type === 'Concession' || a.type === 'Late Fee Waiver')
      .reduce((s, a) => s + a.amount, 0)
  );

  const netPaid = roundMoney(totalConfirmedPaid - totalRefundedOrReversed);
  const outstanding = roundMoney(Math.max(0, grossPayable - totalApprovedWaivers - netPaid));

  return {
    student_id: studentId,
    total_base: totalBase,
    total_concession: totalConcession,
    total_late_fee: totalLateFee,
    total_carry_forward: totalCarryForward,
    gross_payable: grossPayable,
    total_confirmed_paid: totalConfirmedPaid,
    total_pending_verification: totalPendingVerification,
    total_refunded_or_reversed: totalRefundedOrReversed,
    total_approved_waivers: totalApprovedWaivers,
    net_paid: netPaid,
    outstanding,
    status: outstanding <= 0 && grossPayable > 0 ? 'Paid' : netPaid > 0 ? 'Partial' : 'Pending',
  };
}

export function submitPayment(
  db: ErpDatabase,
  actor: SessionUser,
  input: {
    student_id: string;
    amount: number;
    method: PaymentMethod;
    reference_number: string;
    idempotency_key: string;
    screenshot_note?: string;
    auto_confirm_offline?: boolean;
  }
): { ok: true; payment: PaymentTransaction; receipt?: FeeReceipt } | { ok: false; status: number; error: string } {
  const amount = roundMoney(input.amount);
  if (amount <= 0) {
    return { ok: false, status: 400, error: 'Payment amount must be greater than zero.' };
  }
  const refClean = input.reference_number.trim();
  const idemClean = input.idempotency_key.trim();
  if (!refClean) {
    return { ok: false, status: 400, error: 'Transaction or receipt reference number is required.' };
  }
  const student = db.students.find((s) => s.id === input.student_id);
  if (!student) {
    return { ok: false, status: 404, error: 'Student record not found.' };
  }

  // Enforce duplicate idempotency key & UTR reference check atomically
  if (idemClean && db.payment_transactions.some((p) => p.idempotency_key === idemClean)) {
    return { ok: false, status: 409, error: `Duplicate idempotency key "${idemClean}" rejected.` };
  }
  const dupRef = db.payment_transactions.find(
    (p) =>
      p.status !== 'Rejected' &&
      p.status !== 'Failed' &&
      p.reference_number.toLowerCase() === refClean.toLowerCase()
  );
  if (dupRef) {
    return {
      ok: false,
      status: 409,
      error: `Reference "${refClean}" is already recorded under transaction ${dupRef.id} (${dupRef.status}).`,
    };
  }

  // CRITICAL AUDIT RULE: UPI screenshots are NEVER auto-confirmed!
  const canConfirmDirectly =
    input.auto_confirm_offline === true &&
    input.method !== 'UPI' &&
    ['super_admin', 'admin', 'accountant'].includes(actor.role);

  const payment: PaymentTransaction = {
    id: `pay-${crypto.randomUUID().slice(0, 8)}`,
    student_id: student.id,
    amount,
    method: input.method,
    reference_number: refClean,
    idempotency_key: idemClean || `idem-${crypto.randomUUID().slice(0, 8)}`,
    screenshot_note: input.screenshot_note?.trim() || '',
    status: canConfirmDirectly ? 'Confirmed' : 'Pending Verification',
    is_locked: canConfirmDirectly,
    receipt_id: null,
    submitted_by_id: actor.id,
    submitted_by_name: actor.full_name,
    submitted_at: new Date().toISOString(),
    verified_by_id: canConfirmDirectly ? actor.id : null,
    verified_by_name: canConfirmDirectly ? actor.full_name : null,
    verified_at: canConfirmDirectly ? new Date().toISOString() : null,
    rejection_reason: '',
    reconciled_with_bank: canConfirmDirectly && input.method === 'Bank Transfer',
    component_allocations: [{ component_id: 'fc-tuition', amount }],
  };

  db.payment_transactions.unshift(payment);

  let receipt: FeeReceipt | undefined;
  if (canConfirmDirectly) {
    receipt = issueReceiptForPayment(db, payment, actor);
  }

  appendAuditLog(db, {
    actor_id: actor.id,
    actor_name: actor.full_name,
    actor_role: actor.role,
    action: canConfirmDirectly ? 'OFFLINE_PAYMENT_CONFIRMED_LOCKED' : 'PAYMENT_SUBMITTED_PENDING',
    entity_type: 'payment',
    entity_id: payment.id,
    status: 'Success',
    reason: canConfirmDirectly
      ? `${payment.method} ₹${amount} confirmed and locked with ${receipt?.receipt_number}`
      : `${payment.method} ₹${amount} entered Pending Verification queue (screenshot alone never confirms paid)`,
    mode: actor.mode,
  });

  return { ok: true, payment, receipt };
}

export function issueReceiptForPayment(
  db: ErpDatabase,
  payment: PaymentTransaction,
  actor: SessionUser
): FeeReceipt {
  db.meta.receipt_seq += 1;
  const receipt: FeeReceipt = {
    id: `rcp-${crypto.randomUUID().slice(0, 8)}`,
    receipt_number: `RIS-RCP-2026-${db.meta.receipt_seq}`,
    payment_id: payment.id,
    student_id: payment.student_id,
    amount: payment.amount,
    method: payment.method,
    reference_number: payment.reference_number,
    issued_at: new Date().toISOString(),
    issued_by_name: actor.full_name,
    status: 'Issued',
    is_locked: true,
  };
  payment.receipt_id = receipt.id;
  db.fee_receipts.unshift(receipt);
  return receipt;
}

export function verifyPayment(
  db: ErpDatabase,
  actor: SessionUser,
  paymentId: string
): { ok: true; payment: PaymentTransaction; receipt: FeeReceipt } | { ok: false; status: number; error: string } {
  const payment = db.payment_transactions.find((p) => p.id === paymentId);
  if (!payment) return { ok: false, status: 404, error: 'Payment transaction not found.' };
  if (payment.is_locked || payment.status === 'Confirmed') {
    return {
      ok: false,
      status: 409,
      error: `Immutable ledger rule: ${payment.id} is already confirmed and permanently locked.`,
    };
  }
  if (payment.status !== 'Pending Verification') {
    return { ok: false, status: 409, error: `Cannot verify payment in status "${payment.status}".` };
  }

  payment.status = 'Confirmed';
  payment.is_locked = true;
  payment.verified_by_id = actor.id;
  payment.verified_by_name = actor.full_name;
  payment.verified_at = new Date().toISOString();
  payment.reconciled_with_bank = payment.method !== 'Cash';

  const receipt = issueReceiptForPayment(db, payment, actor);

  appendAuditLog(db, {
    actor_id: actor.id,
    actor_name: actor.full_name,
    actor_role: actor.role,
    action: 'PAYMENT_VERIFIED_AND_LOCKED',
    entity_type: 'payment',
    entity_id: payment.id,
    status: 'Success',
    reason: `Verified ref ${payment.reference_number} -> issued immutable receipt ${receipt.receipt_number}`,
    mode: actor.mode,
  });

  return { ok: true, payment, receipt };
}

export function rejectPayment(
  db: ErpDatabase,
  actor: SessionUser,
  paymentId: string,
  reason: string
): { ok: true; payment: PaymentTransaction } | { ok: false; status: number; error: string } {
  const payment = db.payment_transactions.find((p) => p.id === paymentId);
  if (!payment) return { ok: false, status: 404, error: 'Payment transaction not found.' };
  if (payment.is_locked || payment.status === 'Confirmed') {
    return {
      ok: false,
      status: 409,
      error: 'Immutable ledger violation: Confirmed payments cannot be rejected or altered. Request a linked Refund or Reversal instead.',
    };
  }
  if (!reason.trim()) {
    return { ok: false, status: 400, error: 'A rejection reason is required.' };
  }
  payment.status = 'Rejected';
  payment.rejection_reason = reason.trim();
  payment.verified_by_id = actor.id;
  payment.verified_by_name = actor.full_name;
  payment.verified_at = new Date().toISOString();

  appendAuditLog(db, {
    actor_id: actor.id,
    actor_name: actor.full_name,
    actor_role: actor.role,
    action: 'PAYMENT_REJECTED',
    entity_type: 'payment',
    entity_id: payment.id,
    status: 'Success',
    reason: reason.trim(),
    mode: actor.mode,
  });
  return { ok: true, payment };
}

export function assertImmutablePaymentAttemptBlocked(
  db: ErpDatabase,
  actor: SessionUser,
  paymentId: string
): { blocked: true; error: string } | { blocked: false } {
  const payment = db.payment_transactions.find((p) => p.id === paymentId);
  if (payment && (payment.is_locked || payment.status === 'Confirmed')) {
    appendAuditLog(db, {
      actor_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      action: 'IMMUTABLE_LEDGER_EDIT_BLOCKED',
      entity_type: 'payment',
      entity_id: payment.id,
      status: 'Denied',
      reason: 'Confirmed transactions are immutable for all roles including Super Admin.',
      mode: actor.mode,
    });
    return {
      blocked: true,
      error: `Immutable ledger protection: Confirmed transaction ${payment.id} cannot be edited or deleted by any role. Submit a maker-checker adjustment instead.`,
    };
  }
  return { blocked: false };
}

export function requestAdjustment(
  db: ErpDatabase,
  actor: SessionUser,
  input: {
    original_payment_id: string;
    type: FinancialAdjustment['type'];
    amount: number;
    reason: string;
  }
): { ok: true; adjustment: FinancialAdjustment } | { ok: false; status: number; error: string } {
  const original = db.payment_transactions.find((p) => p.id === input.original_payment_id);
  if (!original || original.status !== 'Confirmed') {
    return { ok: false, status: 400, error: 'Adjustments can only reference a Confirmed payment.' };
  }
  const amount = roundMoney(input.amount);
  if (amount <= 0) {
    return { ok: false, status: 400, error: 'Adjustment amount must be positive.' };
  }
  if (!input.reason.trim()) {
    return { ok: false, status: 400, error: 'Reason is required for audit trail.' };
  }

  const alreadyAdjusted = db.financial_adjustments
    .filter((a) => a.original_payment_id === original.id && a.status !== 'Rejected')
    .reduce((s, a) => s + a.amount, 0);
  const eligible = roundMoney(original.amount - alreadyAdjusted);
  if (amount > eligible) {
    return {
      ok: false,
      status: 409,
      error: `Requested ₹${amount} exceeds remaining eligible balance ₹${eligible} on payment ${original.id}.`,
    };
  }

  const adjustment: FinancialAdjustment = {
    id: `adj-${crypto.randomUUID().slice(0, 8)}`,
    original_payment_id: original.id,
    student_id: original.student_id,
    type: input.type,
    amount,
    reason: input.reason.trim(),
    status: 'Pending Approval',
    requested_by_id: actor.id,
    requested_by_name: actor.full_name,
    requested_at: new Date().toISOString(),
    decided_by_id: null,
    decided_by_name: null,
    decided_at: null,
    decision_note: '',
  };
  db.financial_adjustments.unshift(adjustment);
  appendAuditLog(db, {
    actor_id: actor.id,
    actor_name: actor.full_name,
    actor_role: actor.role,
    action: 'ADJUSTMENT_REQUESTED',
    entity_type: 'financial_adjustment',
    entity_id: adjustment.id,
    status: 'Success',
    reason: `${adjustment.type} ₹${amount} on ${original.id}: ${adjustment.reason}`,
    mode: actor.mode,
  });
  return { ok: true, adjustment };
}

export function decideAdjustment(
  db: ErpDatabase,
  actor: SessionUser,
  adjustmentId: string,
  decision: 'Approved' | 'Rejected',
  decisionNote: string
): { ok: true; adjustment: FinancialAdjustment } | { ok: false; status: number; error: string } {
  const adjustment = db.financial_adjustments.find((a) => a.id === adjustmentId);
  if (!adjustment) return { ok: false, status: 404, error: 'Adjustment request not found.' };
  if (adjustment.status !== 'Pending Approval') {
    return { ok: false, status: 409, error: `Adjustment already ${adjustment.status}.` };
  }
  // Strict maker-checker: requester cannot approve/reject their own request!
  if (adjustment.requested_by_id === actor.id && decision === 'Approved') {
    appendAuditLog(db, {
      actor_id: actor.id,
      actor_name: actor.full_name,
      actor_role: actor.role,
      action: 'MAKER_CHECKER_SELF_APPROVAL_BLOCKED',
      entity_type: 'financial_adjustment',
      entity_id: adjustment.id,
      status: 'Denied',
      reason: 'Requester cannot self-approve a financial adjustment.',
      mode: actor.mode,
    });
    return {
      ok: false,
      status: 403,
      error: 'Maker-checker policy violation: You cannot approve your own financial adjustment request. Sign in as a different authorized approver (e.g., Admin or Super Admin).',
    };
  }
  adjustment.status = decision;
  adjustment.decided_by_id = actor.id;
  adjustment.decided_by_name = actor.full_name;
  adjustment.decided_at = new Date().toISOString();
  adjustment.decision_note = decisionNote.trim();

  if (decision === 'Approved' && (adjustment.type === 'Refund' || adjustment.type === 'Reversal')) {
    const receipt = db.fee_receipts.find((r) => r.payment_id === adjustment.original_payment_id);
    if (receipt) {
      receipt.status = adjustment.type === 'Refund' ? 'Refunded' : 'Adjusted';
    }
  }

  appendAuditLog(db, {
    actor_id: actor.id,
    actor_name: actor.full_name,
    actor_role: actor.role,
    action: `ADJUSTMENT_${decision.toUpperCase()}`,
    entity_type: 'financial_adjustment',
    entity_id: adjustment.id,
    status: 'Success',
    reason: decisionNote.trim() || `${decision} by ${actor.full_name}`,
    mode: actor.mode,
  });

  return { ok: true, adjustment };
}
