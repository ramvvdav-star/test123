// Supabase Edge Function: sync-google-sheets
// Synchronizes queued attendance / RFID / fee summary rows to Google Sheets
// using server-side credentials stored strictly in Deno environment secrets.
// Never place Google OAuth tokens or Service Account JSON in browser code or ESP32 firmware.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const ALLOWED_ROLES = new Set(['admin', 'super_admin', 'accountant']);
const ALLOWED_RANGES = /^[A-Za-z0-9_ ]{1,40}![A-Z]{1,3}[0-9]*:[A-Z]{1,3}[0-9]*$/;

interface SyncRequest {
  queue_ids?: string[];
  sheet_range?: string;
  dry_run?: boolean;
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

interface ServiceAccountCredentials {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const clean = pem
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function sanitizeSheetCell(value: unknown): string | number | boolean {
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  const text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) return `'${text}`;
  return text;
}

async function mintServiceAccountAccessToken(saJsonRaw: string): Promise<string> {
  const parsed = JSON.parse(saJsonRaw) as ServiceAccountCredentials;
  if (!parsed.client_email || !parsed.private_key) {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is missing client_email or private_key.');
  }
  const tokenUri = parsed.token_uri || 'https://oauth2.googleapis.com/token';
  const nowSec = Math.floor(Date.now() / 1000);
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimB64 = base64UrlEncode(
    JSON.stringify({
      iss: parsed.client_email,
      scope: 'https://www.googleapis.com/auth/spreadsheets',
      aud: tokenUri,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const signingInput = `${headerB64}.${claimB64}`;
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(parsed.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );
  const assertion = `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;

  const tokenRes = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`Google OAuth2 token exchange failed (${tokenRes.status}): ${errText.slice(0, 200)}`);
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) {
    throw new Error('Google OAuth2 response did not include access_token.');
  }
  return tokenJson.access_token;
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
    return jsonResponse({ error: 'Supabase runtime environment is not configured.' }, 500);
  }

  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Missing Authorization bearer token.' }, 401);
  }

  // 1. Verify caller session and role using anon client with caller JWT
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) {
    return jsonResponse({ error: 'Invalid or expired authentication session.' }, 401);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const { data: profile, error: profileErr } = await adminClient
    .from('profiles')
    .select('role, is_active, account_status')
    .eq('id', userData.user.id)
    .maybeSingle();

  const acctStatus = String(profile?.account_status ?? 'active').toLowerCase();
  if (
    profileErr ||
    !profile ||
    !profile.is_active ||
    acctStatus !== 'active' ||
    !ALLOWED_ROLES.has(String(profile.role))
  ) {
    return jsonResponse(
      { error: 'Forbidden: Only active Admin, Super Admin, or Accountant may trigger Google Sheets sync.' },
      403
    );
  }

  // 2. Validate request body
  let payload: SyncRequest = {};
  try {
    payload = (await req.json()) as SyncRequest;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const sheetRange = (payload.sheet_range || 'Attendance!A1:F1').trim();
  if (!ALLOWED_RANGES.test(sheetRange)) {
    return jsonResponse({ error: 'Invalid Google Sheets range format.' }, 400);
  }

  // 3. Check required server-side Google Sheets credentials (prefer Service Account JSON)
  const spreadsheetId = Deno.env.get('GOOGLE_SHEETS_SPREADSHEET_ID');
  const serviceAccountJson = Deno.env.get('GOOGLE_SERVICE_ACCOUNT_JSON');
  const staticAccessToken = Deno.env.get('GOOGLE_OAUTH_ACCESS_TOKEN');

  if (!spreadsheetId || (!serviceAccountJson && !staticAccessToken)) {
    return jsonResponse(
      {
        status: 'awaiting_config',
        message:
          'Google Sheets sync is ready but awaiting server-side secrets (GOOGLE_SHEETS_SPREADSHEET_ID and GOOGLE_SERVICE_ACCOUNT_JSON).',
      },
      503
    );
  }

  // 4. Load pending rows from google_sheets_sync_queue
  let query = adminClient
    .from('google_sheets_sync_queue')
    .select('id, event_type, row_values, created_at')
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .limit(200);

  if (Array.isArray(payload.queue_ids) && payload.queue_ids.length > 0) {
    query = query.in('id', payload.queue_ids.slice(0, 200));
  }

  const { data: pendingRows, error: queueErr } = await query;
  if (queueErr) {
    return jsonResponse({ error: `Failed to read sync queue: ${queueErr.message}` }, 500);
  }

  if (!pendingRows || pendingRows.length === 0) {
    return jsonResponse({ status: 'ok', synced: 0, message: 'No pending rows to synchronize.' });
  }

  if (payload.dry_run) {
    return jsonResponse({
      status: 'dry_run',
      pendingCount: pendingRows.length,
      sheetRange,
      authMode: serviceAccountJson ? 'service_account_jwt' : 'static_oauth_token',
    });
  }

  // 5. Acquire OAuth2 access token via Service Account RS256 JWT (or fallback token)
  let accessToken = staticAccessToken || '';
  if (serviceAccountJson) {
    try {
      accessToken = await mintServiceAccountAccessToken(serviceAccountJson);
    } catch (err) {
      return jsonResponse(
        {
          error: err instanceof Error ? err.message : 'Failed to exchange Google Service Account JWT.',
          status: 'auth_error',
        },
        502
      );
    }
  }

  // 6. Append formula-safe RAW values to Google Sheets API v4 (strictly allowlisted Google host)
  const values = pendingRows.map((row) =>
    Array.isArray(row.row_values)
      ? row.row_values.map((cell) => sanitizeSheetCell(cell))
      : [sanitizeSheetCell(row.event_type), sanitizeSheetCell(row.created_at)]
  );

  const sheetsUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${encodeURIComponent(sheetRange)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;

  const googleRes = await fetch(sheetsUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ values }),
  });

  if (!googleRes.ok) {
    const errText = await googleRes.text();
    const ids = pendingRows.map((r) => r.id);
    await adminClient
      .from('google_sheets_sync_queue')
      .update({
        status: 'failed',
        last_error: errText.slice(0, 500),
        updated_at: new Date().toISOString(),
      })
      .in('id', ids);

    return jsonResponse(
      { error: 'Google Sheets API rejected append request.', statusCode: googleRes.status },
      502
    );
  }

  const syncedIds = pendingRows.map((r) => r.id);
  await adminClient
    .from('google_sheets_sync_queue')
    .update({
      status: 'synced',
      synced_at: new Date().toISOString(),
      last_error: null,
      updated_at: new Date().toISOString(),
    })
    .in('id', syncedIds);

  return jsonResponse({
    status: 'ok',
    synced: syncedIds.length,
    sheetRange,
    valueInputOption: 'RAW',
    authMode: serviceAccountJson ? 'service_account_jwt' : 'static_oauth_token',
  });
});
