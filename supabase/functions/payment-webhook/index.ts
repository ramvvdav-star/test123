import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hmacSha256Hex(secret: string, rawBody: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(rawBody));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const webhookSecret = Deno.env.get('PAYMENT_WEBHOOK_SECRET') ?? '';
  if (!supabaseUrl || !serviceKey || !webhookSecret) {
    return json(503, { error: 'Webhook server configuration incomplete (awaiting PAYMENT_WEBHOOK_SECRET).' });
  }

  const rawBody = await req.text();
  const providedSig =
    req.headers.get('x-razorpay-signature') ??
    req.headers.get('x-webhook-signature') ??
    '';

  if (!providedSig) {
    return json(401, { error: 'Missing payment webhook signature header.' });
  }

  const expectedSig = await hmacSha256Hex(webhookSecret, rawBody);
  if (!constantTimeEqual(expectedSig.toLowerCase(), providedSig.trim().toLowerCase())) {
    return json(401, { error: 'Invalid payment webhook signature.' });
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json(400, { error: 'Invalid JSON payload.' });
  }

  const gatewayPaymentId = String(payload.gateway_payment_id ?? '').trim();
  const gatewayOrderId = String(payload.gateway_order_id ?? '').trim();
  const idempotencyKey = String(payload.idempotency_key ?? gatewayPaymentId).trim();
  const studentId = String(payload.student_id ?? '').trim();
  const academicSessionId = String(payload.academic_session_id ?? '').trim();
  const amount = Number(payload.amount ?? 0);
  const currency = String(payload.currency ?? 'INR').toUpperCase();

  if (!gatewayPaymentId || !studentId || !academicSessionId || !Number.isFinite(amount) || amount <= 0) {
    return json(400, { error: 'Missing or invalid required payment verification fields.' });
  }
  if (currency !== 'INR') {
    return json(400, { error: `Unsupported currency: ${currency}` });
  }

  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });

  // Parameterized idempotency / duplicate gateway_payment_id checks (no raw filter interpolation)
  const [byKey, byGwId] = await Promise.all([
    adminClient
      .from('payment_transactions')
      .select('id, status, receipt_id')
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle(),
    adminClient
      .from('payment_transactions')
      .select('id, status, receipt_id')
      .eq('gateway_payment_id', gatewayPaymentId)
      .maybeSingle(),
  ]);
  const existing = byKey.data ?? byGwId.data;

  if (existing) {
    return json(200, {
      ok: true,
      duplicate: true,
      transaction_id: existing.id,
      status: existing.status,
      receipt_id: existing.receipt_id,
    });
  }

  // Verify student exists before locking transaction
  const { data: student, error: stuErr } = await adminClient
    .from('students')
    .select('id, full_name, admission_number, class_id, section_id')
    .eq('id', studentId)
    .single();

  if (stuErr || !student) {
    return json(404, { error: 'Referenced student record not found.' });
  }

  const now = new Date().toISOString();
  const txnId = `ptx-gw-${crypto.randomUUID()}`;
  const txnNumber = `TXN-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
  const receiptId = `rcp-${crypto.randomUUID()}`;
  const receiptNumber = `RIS-RCP-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;

  const { error: txnErr } = await adminClient.from('payment_transactions').insert({
    id: txnId,
    transaction_number: txnNumber,
    idempotency_key: idempotencyKey,
    student_id: student.id,
    academic_session_id: academicSessionId,
    channel: 'Online Gateway',
    amount,
    currency: 'INR',
    status: 'confirmed',
    gateway_name: String(payload.gateway_name ?? 'Configured Gateway'),
    gateway_order_id: gatewayOrderId || null,
    gateway_payment_id: gatewayPaymentId,
    gateway_signature_verified: true,
    external_reference: gatewayPaymentId,
    receipt_id: receiptId,
    receipt_number: receiptNumber,
    payment_date: now.slice(0, 10),
    recorded_by_name: 'Verified Payment Webhook',
    recorded_by_role: 'super_admin',
    confirmed_by_name: 'Verified Payment Webhook',
    confirmed_at: now,
    is_locked: true,
    student_snapshot: {
      full_name: student.full_name,
      admission_number: student.admission_number,
      class_id: student.class_id,
      section_id: student.section_id,
    },
  });

  if (txnErr) {
    return json(409, { error: txnErr.message });
  }

  const { error: rcpErr } = await adminClient.from('fee_receipts').insert({
    id: receiptId,
    receipt_number: receiptNumber,
    transaction_id: txnId,
    student_id: student.id,
    academic_session_id: academicSessionId,
    payment_source: 'Online Gateway',
    source_id: gatewayPaymentId,
    payment_method: 'Online Gateway',
    transaction_ref: gatewayPaymentId,
    payment_date: now.slice(0, 10),
    total_paid: amount,
    verified_by: 'Verified Payment Webhook',
    confirmed_by_name: 'Verified Payment Webhook',
    confirmed_at: now,
    status: 'Issued',
    is_locked: true,
    student_name_snapshot: student.full_name,
    admission_number_snapshot: student.admission_number,
  });

  if (rcpErr) {
    return json(500, {
      error: `Payment locked (${txnNumber}) but receipt creation failed: ${rcpErr.message}`,
      transaction_id: txnId,
    });
  }

  await adminClient.from('account_audit_logs').insert({
    id: `aud-${crypto.randomUUID()}`,
    actor_user_id: 'webhook-system',
    actor_email: 'webhook@system',
    actor_name: 'Payment Webhook',
    actor_role: 'super_admin',
    action: 'WEBHOOK_CONFIRM_PAYMENT_LOCKED',
    category: 'Finance',
    entity_type: 'payment_transactions',
    entity_id: txnId,
    updated_values: {
      transaction_number: txnNumber,
      gateway_payment_id: gatewayPaymentId,
      amount,
      receipt_number: receiptNumber,
    },
    reason: 'HMAC-SHA256 verified gateway payment confirmed and permanently locked.',
    operation_status: 'Success',
  });

  return json(201, {
    ok: true,
    duplicate: false,
    transaction_id: txnId,
    transaction_number: txnNumber,
    receipt_id: receiptId,
    receipt_number: receiptNumber,
  });
});
