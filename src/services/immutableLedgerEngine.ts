import type {
  FeeReceipt,
  FinancialAdjustmentRecord,
  FinancialAdjustmentType,
  PaymentAllocation,
  PaymentTransactionRecord,
  StudentFeeAssignment,
  UserRole,
} from '../types/school';
import { getAssignmentNetPayable, roundCurrency } from './accountingEngine';

export const IMMUTABLE_PAYMENT_WARNING =
  'Once this payment is confirmed, the original financial record cannot be edited or deleted.';

export function assertTransactionNotLockedForMutation(txn: PaymentTransactionRecord): void {
  if (txn.is_locked || txn.status === 'Confirmed') {
    throw new Error(
      `Immutable ledger violation: Confirmed transaction ${txn.id} (${txn.reference_number || txn.gateway_payment_id}) cannot be modified or deleted. Create a linked reversal, refund, or adjustment instead.`
    );
  }
}

export function assertReceiptNotLockedForMutation(receipt: FeeReceipt): void {
  if (receipt.is_locked || receipt.status === 'Issued' || receipt.status === 'Adjusted' || receipt.status === 'Refunded') {
    throw new Error(
      `Immutable receipt violation: Receipt ${receipt.receipt_number} is permanently locked and cannot be edited, cancelled directly, or deleted. Submit a linked reversal or refund adjustment.`
    );
  }
}

export function checkIdempotencyDuplicate(
  existing: PaymentTransactionRecord[],
  idempotencyKey: string,
  gatewayPaymentId?: string,
  referenceNumber?: string
): { isDuplicate: boolean; existingRecord?: PaymentTransactionRecord; reason: string } {
  const cleanKey = idempotencyKey.trim();
  const cleanGw = (gatewayPaymentId || '').trim().toLowerCase();
  const cleanRef = (referenceNumber || '').trim().toLowerCase();

  if (cleanKey) {
    const found = existing.find((t) => t.idempotency_key === cleanKey);
    if (found) {
      return {
        isDuplicate: true,
        existingRecord: found,
        reason: `Idempotency key "${cleanKey}" already processed (transaction ${found.id}).`,
      };
    }
  }

  if (cleanGw) {
    const found = existing.find(
      (t) => t.gateway_payment_id && t.gateway_payment_id.trim().toLowerCase() === cleanGw
    );
    if (found) {
      return {
        isDuplicate: true,
        existingRecord: found,
        reason: `Gateway payment ID "${gatewayPaymentId}" already recorded (status: ${found.status}).`,
      };
    }
  }

  if (cleanRef) {
    const found = existing.find(
      (t) =>
        t.status !== 'Failed' &&
        t.status !== 'Bounced' &&
        t.reference_number &&
        t.reference_number.trim().toLowerCase() === cleanRef
    );
    if (found) {
      return {
        isDuplicate: true,
        existingRecord: found,
        reason: `Payment reference "${referenceNumber}" already exists (status: ${found.status}).`,
      };
    }
  }

  return { isDuplicate: false, reason: '' };
}

/**
 * Pure eligible refund / reversal balance calculator.
 * Prevents duplicate reversals and cumulative over-refunds against an original confirmed transaction.
 */
export function getEligibleAdjustableAmount(
  originalTxn: PaymentTransactionRecord,
  allAdjustments: FinancialAdjustmentRecord[],
  ignoreAdjustmentId?: string
): {
  originalAmount: number;
  alreadyReversedOrRefunded: number;
  pendingReversedOrRefunded: number;
  remainingEligible: number;
} {
  if (originalTxn.status !== 'Confirmed') {
    return {
      originalAmount: roundCurrency(originalTxn.amount),
      alreadyReversedOrRefunded: 0,
      pendingReversedOrRefunded: 0,
      remainingEligible: 0,
    };
  }

  const linked = allAdjustments.filter(
    (adj) =>
      adj.id !== ignoreAdjustmentId &&
      adj.original_transaction_id === originalTxn.id &&
      (adj.adjustment_type === 'Reversal' || adj.adjustment_type === 'Refund') &&
      adj.status !== 'Rejected'
  );

  const alreadyReversedOrRefunded = roundCurrency(
    linked
      .filter((a) => a.status === 'Approved' || a.status === 'Processed')
      .reduce((sum, a) => sum + a.amount, 0)
  );
  const pendingReversedOrRefunded = roundCurrency(
    linked
      .filter((a) => a.status === 'Pending Approval')
      .reduce((sum, a) => sum + a.amount, 0)
  );

  const remainingEligible = roundCurrency(
    Math.max(0, originalTxn.amount - alreadyReversedOrRefunded - pendingReversedOrRefunded)
  );

  return {
    originalAmount: roundCurrency(originalTxn.amount),
    alreadyReversedOrRefunded,
    pendingReversedOrRefunded,
    remainingEligible,
  };
}

export function validateAdjustmentRequest(params: {
  adjustmentType: FinancialAdjustmentType;
  amount: number;
  reason: string;
  originalTxn?: PaymentTransactionRecord;
  allAdjustments: FinancialAdjustmentRecord[];
}): { valid: boolean; error: string } {
  const { adjustmentType, amount, reason, originalTxn, allAdjustments } = params;

  if (!reason.trim() || reason.trim().length < 5) {
    return { valid: false, error: 'A mandatory reason (at least 5 characters) is required for every financial adjustment.' };
  }
  if (!(amount > 0)) {
    return { valid: false, error: 'Adjustment amount must be greater than ₹0.' };
  }

  if (adjustmentType === 'Reversal' || adjustmentType === 'Refund') {
    if (!originalTxn) {
      return { valid: false, error: `${adjustmentType} must reference an existing confirmed transaction.` };
    }
    if (originalTxn.status !== 'Confirmed') {
      return { valid: false, error: `Only confirmed transactions can be adjusted via ${adjustmentType}.` };
    }

    const { remainingEligible } = getEligibleAdjustableAmount(originalTxn, allAdjustments);
    if (adjustmentType === 'Reversal' && amount > remainingEligible) {
      return {
        valid: false,
        error: `Over-reversal blocked: requested ₹${roundCurrency(amount)} exceeds remaining eligible amount ₹${remainingEligible}.`,
      };
    }
    if (adjustmentType === 'Refund' && amount > remainingEligible) {
      return {
        valid: false,
        error: `Over-refund blocked: requested ₹${roundCurrency(amount)} exceeds remaining refundable amount ₹${remainingEligible}.`,
      };
    }
  }

  return { valid: true, error: '' };
}

export function validateAdjustmentDecision(params: {
  adjustment: FinancialAdjustmentRecord;
  approverId: string;
  approverRole: UserRole;
  decision: 'Approve' | 'Reject';
  originalTxn?: PaymentTransactionRecord;
  allAdjustments: FinancialAdjustmentRecord[];
}): { valid: boolean; error: string } {
  const { adjustment, approverId, approverRole, decision, originalTxn, allAdjustments } = params;

  if (approverRole !== 'super_admin' && approverRole !== 'admin' && approverRole !== 'accountant') {
    return { valid: false, error: 'Your role is not authorized to approve or reject financial adjustments.' };
  }

  if (adjustment.status !== 'Pending Approval') {
    return { valid: false, error: `Adjustment ${adjustment.adjustment_number} is already ${adjustment.status}.` };
  }

  // Strict maker-checker separation of duties
  if (decision === 'Approve' && adjustment.requested_by_id === approverId) {
    return {
      valid: false,
      error: 'Maker-checker violation: The staff member who requested an adjustment cannot approve their own request.',
    };
  }

  if (
    decision === 'Approve' &&
    (adjustment.adjustment_type === 'Reversal' || adjustment.adjustment_type === 'Refund')
  ) {
    if (!originalTxn) {
      return { valid: false, error: 'Referenced original transaction could not be found.' };
    }
    const { remainingEligible } = getEligibleAdjustableAmount(
      originalTxn,
      allAdjustments,
      adjustment.id
    );
    if (adjustment.amount > remainingEligible) {
      return {
        valid: false,
        error: `Cannot approve: adjustment ₹${adjustment.amount} exceeds remaining eligible amount ₹${remainingEligible}.`,
      };
    }
  }

  return { valid: true, error: '' };
}

/**
 * Dynamically computes student balance strictly from fee charges, confirmed immutable
 * payment transactions, and approved/processed linked adjustments.
 * Original payment rows are never mutated.
 */
export function computeDynamicStudentBalance(params: {
  studentId: string;
  sessionId?: string;
  assignments: StudentFeeAssignment[];
  transactions: PaymentTransactionRecord[];
  adjustments: FinancialAdjustmentRecord[];
}) {
  const { studentId, sessionId, assignments, transactions, adjustments } = params;

  const scopedAssignments = assignments.filter(
    (a) => a.student_id === studentId && (!sessionId || a.academic_session_id === sessionId)
  );
  const totalCharges = roundCurrency(
    scopedAssignments.reduce((sum, a) => sum + getAssignmentNetPayable(a), 0)
  );

  const confirmedPayments = roundCurrency(
    transactions
      .filter(
        (t) =>
          t.student_id === studentId &&
          t.status === 'Confirmed' &&
          (!sessionId || t.academic_session_id === sessionId)
      )
      .reduce((sum, t) => sum + t.amount, 0)
  );

  const scopedAdjustments = adjustments.filter(
    (adj) =>
      adj.student_id === studentId &&
      (adj.status === 'Approved' || adj.status === 'Processed') &&
      (!sessionId || adj.academic_session_id === sessionId)
  );

  const reversalsAndRefunds = roundCurrency(
    scopedAdjustments
      .filter((a) => a.adjustment_type === 'Reversal' || a.adjustment_type === 'Refund')
      .reduce((sum, a) => sum + a.amount, 0)
  );

  const additionalPaymentsAndCredits = roundCurrency(
    scopedAdjustments
      .filter((a) => a.adjustment_type === 'Additional Payment' || a.adjustment_type === 'Fee Adjustment')
      .reduce((sum, a) => sum + a.amount, 0)
  );

  const netPaid = roundCurrency(
    Math.max(0, confirmedPayments + additionalPaymentsAndCredits - reversalsAndRefunds)
  );
  const netOutstanding = roundCurrency(Math.max(0, totalCharges - netPaid));

  return {
    totalCharges,
    confirmedPayments,
    reversalsAndRefunds,
    additionalPaymentsAndCredits,
    netPaid,
    netOutstanding,
  };
}

export function buildReceiptSnapshot(params: {
  receiptNumber: string;
  schoolName: string;
  studentName: string;
  admissionNumber: string;
  className: string;
  sectionName: string;
  sessionName: string;
  studentId: string;
  sessionId: string;
  paymentSource: FeeReceipt['payment_source'];
  sourceId: string;
  paymentTransactionId: string;
  paymentMethod: string;
  transactionRef: string;
  paymentDate: string;
  feeCategoryLabel: string;
  installmentLabel: string;
  componentBreakdown: PaymentAllocation[];
  totalPaid: number;
  previousBalance: number;
  remainingBalance: number;
  confirmedByName: string;
  confirmedByRole: UserRole;
  nowIso?: string;
}): FeeReceipt {
  const now = params.nowIso || new Date().toISOString();
  return {
    id: `rcp-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    receipt_number: params.receiptNumber,
    student_id: params.studentId,
    academic_session_id: params.sessionId,
    payment_source: params.paymentSource,
    source_id: params.sourceId,
    payment_transaction_id: params.paymentTransactionId,
    payment_method: params.paymentMethod,
    transaction_ref: params.transactionRef,
    payment_date: params.paymentDate,
    component_breakdown: params.componentBreakdown,
    total_paid: roundCurrency(params.totalPaid),
    previous_balance: roundCurrency(params.previousBalance),
    remaining_balance: roundCurrency(params.remainingBalance),
    verified_by: params.confirmedByName,
    status: 'Issued',
    cancellation_reason: '',
    cancelled_by: '',
    cancelled_at: '',
    created_at: now,
    is_locked: true,
    locked_at: now,
    school_name_snapshot: params.schoolName,
    student_name_snapshot: params.studentName,
    admission_number_snapshot: params.admissionNumber,
    class_name_snapshot: params.className,
    section_name_snapshot: params.sectionName,
    session_name_snapshot: params.sessionName,
    fee_category_snapshot: params.feeCategoryLabel || 'Composite School Fees',
    installment_snapshot: params.installmentLabel || 'Current Installment',
    confirmed_by_name_snapshot: params.confirmedByName,
    confirmed_by_role_snapshot: params.confirmedByRole,
    confirmed_at_snapshot: now,
    linked_adjustment_ids: [],
  };
}

/**
 * Constant-time string comparison for HMAC signature verification.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Web Crypto HMAC-SHA256 hex signature helper (works in browsers, Deno Edge Functions, and Node 20+).
 */
export async function computeHmacSha256Hex(secret: string, payload: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyWebhookSignature(
  secret: string,
  rawPayload: string,
  providedSignatureHex: string
): Promise<boolean> {
  if (!secret || !providedSignatureHex) return false;
  const expected = await computeHmacSha256Hex(secret, rawPayload);
  return constantTimeEqual(expected.toLowerCase(), providedSignatureHex.trim().toLowerCase());
}
