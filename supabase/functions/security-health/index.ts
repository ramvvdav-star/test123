// Supabase Edge Function: security-health
// Super Admin diagnostic endpoint returning real DB latency, job failures, backup status, and RFID freshness.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  const allowList = (Deno.env.get('ALLOWED_ORIGINS') ?? Deno.env.get('SITE_URL') ?? Deno.env.get('APP_URL') ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const allowedOrigin = allowList.includes(origin) ? origin : allowList[0] ?? '';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    Vary: 'Origin',
  };
  if (allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin;
  }
  return headers;
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);
  const jsonResponse = (body: Record<string, unknown>, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'GET' && req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: 'Server environment incomplete' }, 500);
  }

  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Authentication required' }, 401);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: userRes, error: authErr } = await userClient.auth.getUser();
  if (authErr || !userRes.user) {
    return jsonResponse({ error: 'Invalid session token' }, 401);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });
  const { data: profile } = await adminClient
    .from('profiles')
    .select('role, is_active, account_status')
    .eq('id', userRes.user.id)
    .maybeSingle();

  const acctStatus = String(profile?.account_status ?? 'active').toLowerCase();
  if (!profile || !profile.is_active || acctStatus !== 'active' || profile.role !== 'super_admin') {
    return jsonResponse({ error: 'Super Admin authority required' }, 403);
  }

  const startedAt = Date.now();
  const [studentsCount, failedJobs, latestBackup, activeIncidents, devices] = await Promise.all([
    adminClient.from('students').select('id', { count: 'exact', head: true }),
    adminClient.from('background_jobs').select('id', { count: 'exact', head: true }).eq('status', 'failed'),
    adminClient.from('backup_status_logs').select('*').order('created_at', { ascending: false }).limit(1).maybeSingle(),
    adminClient.from('security_incidents').select('id', { count: 'exact', head: true }).neq('status', 'resolved'),
    adminClient.from('rfid_device_credentials').select('device_id, is_active, last_heartbeat_at'),
  ]);

  const dbLatencyMs = Date.now() - startedAt;
  return jsonResponse({
    ok: !studentsCount.error,
    mode: 'live_production',
    checked_at: new Date().toISOString(),
    db_latency_ms: dbLatencyMs,
    student_count: studentsCount.count ?? 0,
    failed_jobs: failedJobs.count ?? 0,
    open_security_incidents: activeIncidents.count ?? 0,
    latest_backup: latestBackup.data ?? null,
    rfid_readers: devices.data ?? [],
  });
});
