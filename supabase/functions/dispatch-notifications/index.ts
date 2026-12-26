// Supabase Edge Function: dispatch-notifications
// Provider-independent dispatcher for Email (Resend), WhatsApp Cloud API,
// and Web Push notifications. All credentials live strictly in server-side Deno.env.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const ALLOWED_ROLES = new Set(['super_admin', 'admin', 'principal', 'accountant', 'teacher']);
const ALLOWED_CHANNELS = new Set(['email', 'whatsapp', 'push']);

interface DispatchPayload {
  notification_id: string;
  recipient_id: string;
  recipient_address: string;
  channel: 'email' | 'whatsapp' | 'push';
  subject?: string;
  message: string;
}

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

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);
  const jsonResponse = (body: Record<string, unknown>, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: 'Server environment not configured' }, 500);
  }

  // Verify caller JWT cryptographically against Supabase Auth
  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Missing Authorization Bearer header' }, 401);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: userRes, error: authErr } = await userClient.auth.getUser();
  if (authErr || !userRes?.user) {
    return jsonResponse({ error: 'Invalid or expired authentication token' }, 401);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const { data: profile, error: profErr } = await adminClient
    .from('profiles')
    .select('id, role, is_active, account_status')
    .eq('id', userRes.user.id)
    .maybeSingle();

  const acctStatus = String(profile?.account_status ?? 'active').toLowerCase();
  if (profErr || !profile || !profile.is_active || acctStatus !== 'active' || !ALLOWED_ROLES.has(String(profile.role))) {
    return jsonResponse({ error: 'Forbidden: Active staff role required to dispatch notifications' }, 403);
  }

  let payload: DispatchPayload;
  try {
    payload = (await req.json()) as DispatchPayload;
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  if (
    !payload.notification_id ||
    !payload.recipient_address ||
    !payload.channel ||
    !payload.message ||
    !ALLOWED_CHANNELS.has(payload.channel)
  ) {
    return jsonResponse({ error: 'Missing or invalid required notification fields' }, 400);
  }

  let provider = 'unconfigured';
  let status: 'queued' | 'processing' | 'sent' | 'delivered' | 'failed' | 'retrying' | 'simulated' | 'awaiting_config' = 'failed';
  let providerMessageId: string | null = null;
  let lastError: string | null = null;

  try {
    if (payload.channel === 'email') {
      const resendKey = Deno.env.get('RESEND_API_KEY');
      const fromAddr = Deno.env.get('EMAIL_FROM_ADDRESS') || 'no-reply@royalinternationalschooldelhi.in';
      if (!resendKey) {
        provider = 'resend_not_configured';
        status = 'awaiting_config';
        lastError = 'Awaiting RESEND_API_KEY secret in Supabase Edge Function environment.';
      } else {
        provider = 'resend';
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromAddr,
            to: [payload.recipient_address],
            subject: payload.subject || 'Royal International School Notification',
            text: payload.message,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          status = res.status >= 500 ? 'retrying' : 'failed';
          lastError = String(data?.message || `Email provider HTTP ${res.status}`);
        } else {
          status = 'sent';
          providerMessageId = String(data?.id || '');
        }
      }
    } else if (payload.channel === 'whatsapp') {
      const waToken = Deno.env.get('WHATSAPP_CLOUD_ACCESS_TOKEN');
      const waPhoneId = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID');
      if (!waToken || !waPhoneId) {
        provider = 'whatsapp_not_configured';
        status = 'awaiting_config';
        lastError = 'Awaiting WHATSAPP_CLOUD_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID secrets.';
      } else {
        provider = 'meta_whatsapp_cloud';
        const res = await fetch(`https://graph.facebook.com/v20.0/${waPhoneId}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${waToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: payload.recipient_address.replace(/[^\d]/g, ''),
            type: 'text',
            text: { body: payload.message },
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          status = res.status >= 500 ? 'retrying' : 'failed';
          lastError = String(data?.error?.message || `WhatsApp API HTTP ${res.status}`);
        } else {
          status = 'sent';
          providerMessageId = String(data?.messages?.[0]?.id || '');
        }
      }
    } else if (payload.channel === 'push') {
      const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY');
      const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY');
      if (!vapidPublic || !vapidPrivate) {
        provider = 'web_push_not_configured';
        status = 'awaiting_config';
        lastError = 'Awaiting VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY secrets.';
      } else {
        provider = 'web_push_vapid';
        status = 'awaiting_config';
        lastError = 'Configure Web Push sender worker with VAPID credentials to dispatch live payloads.';
      }
    }
  } catch (err) {
    status = 'retrying';
    lastError = err instanceof Error ? err.message : 'Network dispatch error';
  }

  const nextRetry =
    status === 'retrying' ? new Date(Date.now() + 5 * 60_000).toISOString() : null;

  await adminClient.from('notification_delivery_attempts').insert({
    notification_id: payload.notification_id,
    recipient_id: payload.recipient_id || userRes.user.id,
    recipient_address: payload.recipient_address,
    channel: payload.channel,
    provider,
    status,
    last_error: lastError,
    provider_message_id: providerMessageId,
    next_retry_at: nextRetry,
  });

  const httpStatus = status === 'awaiting_config' ? 503 : 200;
  return jsonResponse({ ok: status === 'sent', status, provider, providerMessageId, lastError }, httpStatus);
});
