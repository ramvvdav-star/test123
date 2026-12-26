// Supabase Edge Function: rfid-gateway
// Handles authenticated physical RFID reader events, offline batch sync, and heartbeats.
// Secrets are strictly read from Deno.env (never exposed to browser clients).
// Unified cooldown policy: 3 minutes (180 seconds) across all readers.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const MAX_TIMESTAMP_SKEW_MS = 5 * 60 * 1000; // ±5 minutes replay window
const DUPLICATE_COOLDOWN_MS = 3 * 60 * 1000; // Unified 3-minute (180s) cooldown across readers
const NONCE_TTL_MINUTES = 15;

interface RfidTapPayload {
  event_id: string;
  device_id: string;
  card_uid: string;
  event_timestamp: string;
  direction?: 'IN' | 'OUT' | 'Entry' | 'Exit';
  offline_queued?: boolean;
}

interface SignedGatewayRequest {
  action: 'tap' | 'batch' | 'heartbeat';
  device_id: string;
  nonce: string;
  timestamp: string; // ISO-8601
  payload: RfidTapPayload | RfidTapPayload[] | { firmware_version?: string; queue_depth?: number };
  signature: string; // hex HMAC-SHA256 of `${device_id}.${timestamp}.${nonce}.${JSON.stringify(payload)}`
}

function timingSafeEqualHex(a: string, b: string): boolean {
  const normA = a.trim().toLowerCase();
  const normB = b.trim().toLowerCase();
  if (normA.length !== normB.length) return false;
  let diff = 0;
  for (let i = 0; i < normA.length; i++) {
    diff |= normA.charCodeAt(i) ^ normB.charCodeAt(i);
  }
  return diff === 0;
}

async function computeHmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function normalizeDirection(input?: string): 'Entry' | 'Exit' {
  if (input === 'OUT' || input === 'Exit') return 'Exit';
  return 'Entry';
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Gateway environment not configured' }, 500);
  }

  let body: SignedGatewayRequest;
  try {
    body = (await req.json()) as SignedGatewayRequest;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body' }, 400);
  }

  if (!body.device_id || !body.nonce || !body.timestamp || !body.signature || !body.action) {
    return jsonResponse({ error: 'Missing required signature envelope fields' }, 400);
  }

  const tsMs = Date.parse(body.timestamp);
  if (Number.isNaN(tsMs) || Math.abs(Date.now() - tsMs) > MAX_TIMESTAMP_SKEW_MS) {
    return jsonResponse({ error: 'Timestamp outside allowed ±5 minute replay window' }, 401);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  // 1. Lookup device-specific HMAC credential reference
  const { data: cred, error: credErr } = await adminClient
    .from('rfid_device_credentials')
    .select('device_id, secret_env_key, is_active')
    .eq('device_id', body.device_id)
    .maybeSingle();

  if (credErr || !cred || !cred.is_active) {
    return jsonResponse({ error: 'Unknown or deactivated RFID reader device' }, 403);
  }

  const deviceSecret = Deno.env.get(cred.secret_env_key);
  if (!deviceSecret) {
    return jsonResponse(
      { error: `Device secret env var (${cred.secret_env_key}) not configured on server` },
      503
    );
  }

  // 2. Verify HMAC-SHA256 signature with constant-time compare
  const canonical = `${body.device_id}.${body.timestamp}.${body.nonce}.${JSON.stringify(body.payload)}`;
  const expectedSig = await computeHmacSha256Hex(deviceSecret, canonical);
  if (!timingSafeEqualHex(expectedSig, body.signature)) {
    await adminClient.from('security_incidents').insert({
      severity: 'high',
      category: 'rfid_signature_failure',
      summary: `Invalid HMAC signature rejected for reader ${body.device_id}`,
      status: 'open',
    });
    return jsonResponse({ error: 'Invalid HMAC signature' }, 401);
  }

  // 3. Enforce single-use nonce replay protection
  const expiresAt = new Date(Date.now() + NONCE_TTL_MINUTES * 60_000).toISOString();
  const { error: nonceErr } = await adminClient.from('rfid_nonces').insert({
    nonce: body.nonce,
    device_id: body.device_id,
    expires_at: expiresAt,
  });
  if (nonceErr) {
    return jsonResponse({ error: 'Duplicate nonce detected (replay rejected)' }, 409);
  }

  // 4. Update device heartbeat timestamp
  const nowIso = new Date().toISOString();
  const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  await adminClient
    .from('rfid_device_credentials')
    .update({
      last_heartbeat_at: nowIso,
      last_ip: clientIp,
      ...(body.action === 'heartbeat' &&
      typeof body.payload === 'object' &&
      body.payload &&
      'firmware_version' in body.payload
        ? { firmware_version: String(body.payload.firmware_version || '') }
        : {}),
    })
    .eq('device_id', body.device_id);

  // Sync device status row if registered in rfid_devices
  const { data: deviceRow } = await adminClient
    .from('rfid_devices')
    .select('id, is_active, connection_status')
    .eq('id', body.device_id)
    .maybeSingle();

  if (deviceRow) {
    await adminClient
      .from('rfid_devices')
      .update({
        last_heartbeat_at: nowIso,
        connection_status: deviceRow.is_active ? 'Online' : 'Revoked',
      })
      .eq('id', deviceRow.id);
  }

  if (body.action === 'heartbeat') {
    return jsonResponse({
      ok: true,
      mode: 'hardware_gateway',
      device_id: body.device_id,
      server_time: nowIso,
    });
  }

  if (!deviceRow || !deviceRow.is_active || deviceRow.connection_status === 'Revoked') {
    return jsonResponse({ error: 'Reader device is not registered or is revoked in rfid_devices' }, 403);
  }

  // 5. Process single tap or offline batch sync with atomic card validation,
  //    unified 3-minute (180s) cooldown across readers, attendance upsert, and alert queueing.
  const LATE_CUTOFF_HHMM = Deno.env.get('RFID_LATE_CUTOFF_TIME') ?? '08:15';
  const events: RfidTapPayload[] =
    body.action === 'batch' && Array.isArray(body.payload)
      ? body.payload
      : [body.payload as RfidTapPayload];

  const results: Array<{
    event_id: string;
    status: string;
    attendance_status?: string;
    notification_status?: string;
    reason?: string;
  }> = [];

  for (const ev of events.slice(0, 200)) {
    if (!ev?.event_id || !ev?.card_uid || !ev?.event_timestamp) {
      results.push({ event_id: ev?.event_id || 'unknown', status: 'rejected', reason: 'Malformed event' });
      continue;
    }

    const normalizedUid = ev.card_uid.trim().toUpperCase();
    const direction = normalizeDirection(ev.direction);

    // 5a. Atomic event_id idempotency check against public.rfid_attendance_events
    const { data: existingEvent } = await adminClient
      .from('rfid_attendance_events')
      .select('id')
      .eq('id', ev.event_id)
      .maybeSingle();

    if (existingEvent) {
      results.push({ event_id: ev.event_id, status: 'duplicate_suppressed', reason: 'Event ID already processed' });
      continue;
    }

    // 5b. Resolve scanned UID to an Active RFID card linked to an active student
    const { data: card } = await adminClient
      .from('rfid_cards')
      .select('id, student_id, status')
      .eq('card_uid', normalizedUid)
      .maybeSingle();

    if (!card || card.status !== 'Active') {
      const outcome = card ? 'inactive_card' : 'unknown_card';
      await adminClient.from('rfid_device_logs').insert({
        id: `rfid-log-${crypto.randomUUID()}`,
        device_id: deviceRow.id,
        level: 'Security',
        event_type: outcome.toUpperCase(),
        message: `Rejected card ${normalizedUid} (${card ? `status=${card.status}` : 'unregistered'}).`,
      });
      await adminClient.from('security_incidents').insert({
        severity: card ? 'medium' : 'low',
        category: outcome,
        summary: `Reader ${body.device_id} rejected card ${normalizedUid} (${outcome}).`,
        status: 'open',
      });
      results.push({
        event_id: ev.event_id,
        status: outcome,
        reason: card ? `Card status is ${card.status}` : 'Unregistered card UID',
      });
      continue;
    }

    const { data: student } = await adminClient
      .from('students')
      .select('id, class_id, section_id, full_name, is_active')
      .eq('id', card.student_id)
      .maybeSingle();

    if (!student || !student.is_active) {
      results.push({ event_id: ev.event_id, status: 'rejected', reason: 'Card not linked to an active student record' });
      continue;
    }

    // 5c. Unified 3-minute (180s) cooldown per card across ALL readers
    const evTime = Date.parse(ev.event_timestamp);
    const baseMs = Number.isNaN(evTime) ? Date.now() : evTime;
    const eventIso = new Date(baseMs).toISOString();
    const cooldownFloor = new Date(baseMs - DUPLICATE_COOLDOWN_MS).toISOString();
    const cooldownCeiling = new Date(baseMs + DUPLICATE_COOLDOWN_MS).toISOString();

    const { data: recentDup } = await adminClient
      .from('rfid_attendance_events')
      .select('id')
      .eq('card_uid', normalizedUid)
      .in('sync_status', ['Synced', 'Offline Queued'])
      .gte('event_timestamp', cooldownFloor)
      .lte('event_timestamp', cooldownCeiling)
      .limit(1);

    if (recentDup && recentDup.length > 0) {
      results.push({
        event_id: ev.event_id,
        status: 'duplicate_suppressed',
        reason: 'Within 3-minute (180s) cross-reader cooldown window',
      });
      continue;
    }

    // 5d. Compute attendance status (Late vs Present) and insert event + upsert attendance
    const eventDate = eventIso.slice(0, 10);
    const eventHhmm = eventIso.slice(11, 16);
    const attendanceStatus = direction === 'Entry' && eventHhmm > LATE_CUTOFF_HHMM ? 'Late' : 'Present';

    const { error: insertErr } = await adminClient.from('rfid_attendance_events').insert({
      id: ev.event_id,
      device_id: deviceRow.id,
      card_id: card.id,
      card_uid: normalizedUid,
      student_id: student.id,
      direction,
      event_timestamp: eventIso,
      synced_at: nowIso,
      sync_status: ev.offline_queued ? 'Offline Queued' : 'Synced',
      is_simulated: false,
      hardware_authenticated: true,
      verification_note: `HMAC-SHA256 verified ${ev.offline_queued ? 'offline batch' : 'live'} tap.`,
    });

    if (insertErr) {
      results.push({ event_id: ev.event_id, status: 'error', reason: insertErr.message });
      continue;
    }

    const { error: attErr } = await adminClient.from('attendance').upsert(
      {
        student_id: student.id,
        class_id: student.class_id,
        section_id: student.section_id,
        date: eventDate,
        status: attendanceStatus,
        remarks: `RFID ${direction} tap via ${body.device_id} at ${eventHhmm}${ev.offline_queued ? ' (offline sync)' : ''}`,
      },
      { onConflict: 'student_id,date' }
    );

    if (attErr) {
      results.push({ event_id: ev.event_id, status: 'attendance_error', reason: attErr.message });
      continue;
    }

    // 5e. Queue parent alert with truthful delivery status
    const whatsappReady = Boolean(
      Deno.env.get('WHATSAPP_CLOUD_ACCESS_TOKEN') && Deno.env.get('WHATSAPP_PHONE_NUMBER_ID')
    );
    const notificationStatus = whatsappReady ? 'queued' : 'awaiting_config';
    await adminClient.from('notification_deliveries').insert({
      channel: 'whatsapp',
      recipient_role: 'parent',
      student_id: student.id,
      title: `${student.full_name} — ${direction === 'Entry' ? (attendanceStatus === 'Late' ? 'Late Arrival' : 'Entered School') : 'Exited School'}`,
      message: `Tap recorded at ${eventHhmm} via ${body.device_id}.`,
      delivery_status: notificationStatus,
      provider_response: whatsappReady
        ? 'Queued for WhatsApp Cloud API dispatch'
        : 'WHATSAPP_CLOUD_ACCESS_TOKEN not configured on server',
    });

    results.push({
      event_id: ev.event_id,
      status: 'accepted',
      attendance_status: attendanceStatus,
      notification_status: notificationStatus,
    });
  }

  return jsonResponse({ ok: true, cooldown_seconds: 180, processed: results.length, results });
});
