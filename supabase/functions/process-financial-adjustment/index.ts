import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  const allowList = (Deno.env.get('ALLOWED_ORIGINS') ?? Deno.env.get('SITE_URL') ?? Deno.env.get('APP_URL') ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const allowedOrigin = allowList.includes(origin) ? origin : allowList[0] ?? '';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin;
  }
  return headers;
}

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  if (!supabaseUrl || !serviceKey || !anonKey) {
    return json(500, { error: 'Server configuration missing.' });
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return json(401, { error: 'Missing authentication bearer token.' });
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: authData, error: authErr } = await userClient.auth.getUser();
  if (authErr || !authData.user) {
    return json(401, { error: 'Invalid or expired token.' });
  }

  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });
  const { data: caller, error: profErr } = await adminClient
    .from('profiles')
    .select('id, email, full_name, role, is_active, account_status')
    .eq('id', authData.user.id)
    .single();

  if (profErr || !caller || !['super_admin', 'admin', 'accountant'].includes(caller.role)) {
    return json(403, { error: 'Only authorized Finance / Admin roles can decide financial adjustments.' });
  }
  const callerStatus = String(caller.account_status ?? 'active').toLowerCase();
  if (!caller.is_active || callerStatus !== 'active') {
    return json(403, { error: 'Caller account is suspended or inactive.' });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'Invalid JSON payload.' });
  }

  const adjustmentId = String(body.adjustment_id ?? '').trim();
  const rawDecision = String(body.decision ?? '').trim();
  const decisionNotes = String(body.decision_notes ?? body.notes ?? '').trim();

  // Normalize accepted client values to the SQL RPC contract ('Approved' | 'Rejected')
  const normalizedDecision =
    rawDecision === 'Approve' || rawDecision === 'Approved'
      ? 'Approved'
      : rawDecision === 'Reject' || rawDecision === 'Rejected'
      ? 'Rejected'
      : '';

  if (!adjustmentId || !normalizedDecision) {
    return json(400, { error: 'adjustment_id and decision (Approved|Rejected) are required.' });
  }

  // Note: approve_financial_adjustment_atomic atomically verifies maker-checker,
  // enforces remaining adjustable balance, updates status, and inserts account_audit_logs.
  const { data: rpcResult, error: rpcErr } = await adminClient.rpc(
    'approve_financial_adjustment_atomic',
    {
      p_adjustment_id: adjustmentId,
      p_decision: normalizedDecision,
      p_approver_id: caller.id,
      p_approver_name: caller.full_name,
      p_approver_role: caller.role,
      p_notes: decisionNotes,
    }
  );

  if (rpcErr) {
    return json(409, { error: rpcErr.message });
  }

  return json(200, { ok: true, result: rpcResult });
});
