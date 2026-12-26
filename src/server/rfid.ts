import crypto from 'node:crypto';
import type {
  AttendanceStatus,
  ErpDatabase,
  OperationDeliveryStatus,
  RfidEvent,
} from '../shared/types.ts';
import { appendAuditLog, appendSecurityIncident } from './store.ts';

const MAX_TIMESTAMP_SKEW_MS = 5 * 60 * 1000;
const NONCE_TTL_MS = 15 * 60 * 1000;

export function normalizeUid(uid: string): string {
  return uid.trim().toUpperCase().replace(/[^A-Z0-9:-]/g, '');
}

export function computeRfidHmac(secret: string, canonical: string): string {
  return crypto.createHmac('sha256', secret).update(canonical).digest('hex');
}

export function timingSafeHexEquals(a: string, b: string): boolean {
  const normA = a.trim().toLowerCase();
  const normB = b.trim().toLowerCase();
  if (normA.length !== normB.length) return false;
  return crypto.timingSafeEqual(Buffer.from(normA), Buffer.from(normB));
}

export interface RfidTapInput {
  event_id: string;
  card_uid: string;
  event_timestamp: string;
  direction?: 'IN' | 'OUT';
  offline_queued?: boolean;
}

/**
 * Atomic RFID attendance pipeline — fixes the repository audit defect where
 * rfid-gateway only inserted into rfid_events without resolving active cards,
 * updating attendance, enforcing database idempotency, or queueing parent alerts.
 */
export function processRfidTapAtomic(
  db: ErpDatabase,
  deviceId: string,
  tap: RfidTapInput,
  source: RfidEvent['source']
): RfidEvent {
  const nowIso = new Date().toISOString();
  const cleanUid = normalizeUid(tap.card_uid || '');
  const device = db.rfid_devices.find((d) => d.device_id === deviceId);
  const cooldownSeconds = device?.duplicate_cooldown_seconds ?? db.meta.school.rfid_cooldown_seconds ?? 180;
  const lateCutoff = device?.late_cutoff_time ?? db.meta.school.late_cutoff_time ?? '08:15';

  // 1. Atomic event_id idempotency check
  const existingEvent = db.rfid_events.find((e) => e.event_id === tap.event_id);
  if (existingEvent) {
    return {
      ...existingEvent,
      outcome: 'duplicate_suppressed',
      reason: `Event ID ${tap.event_id} already processed (idempotent retry suppressed).`,
    };
  }

  // 2. Malformed check
  if (!tap.event_id || cleanUid.length < 4) {
    const rejected: RfidEvent = {
      id: `rev-${crypto.randomUUID().slice(0, 8)}`,
      event_id: tap.event_id || `malformed-${Date.now()}`,
      device_id: deviceId,
      card_uid: cleanUid,
      student_id: null,
      direction: tap.direction ?? 'IN',
      event_timestamp: tap.event_timestamp || nowIso,
      processed_at: nowIso,
      source,
      outcome: 'rejected',
      attendance_status: null,
      notification_status: 'failed',
      reason: 'Malformed event payload (missing event_id or valid card_uid).',
    };
    db.rfid_events.unshift(rejected);
    return rejected;
  }

  // 3. Resolve UID to card record & enforce active ownership
  const matchingCards = db.rfid_cards.filter((c) => normalizeUid(c.card_uid) === cleanUid);
  const activeCard = matchingCards.find((c) => c.status === 'Active');

  if (!activeCard) {
    const inactiveCard = matchingCards[0];
    const outcome = inactiveCard ? 'inactive_card' : 'unknown_card';
    const reason = inactiveCard
      ? `Card ${cleanUid} is marked "${inactiveCard.status}". Attendance NOT recorded.`
      : `Unknown card UID ${cleanUid}. Register and assign card before scanning.`;
    const rejected: RfidEvent = {
      id: `rev-${crypto.randomUUID().slice(0, 8)}`,
      event_id: tap.event_id,
      device_id: deviceId,
      card_uid: cleanUid,
      student_id: inactiveCard?.student_id ?? null,
      direction: tap.direction ?? 'IN',
      event_timestamp: tap.event_timestamp || nowIso,
      processed_at: nowIso,
      source,
      outcome,
      attendance_status: null,
      notification_status: 'failed',
      reason,
    };
    db.rfid_events.unshift(rejected);
    appendSecurityIncident(db, {
      severity: inactiveCard ? 'medium' : 'low',
      category: outcome,
      summary: `${deviceId}: ${reason}`,
    });
    return rejected;
  }

  const student = db.students.find((s) => s.id === activeCard.student_id && s.status === 'Active');
  if (!student) {
    const rejected: RfidEvent = {
      id: `rev-${crypto.randomUUID().slice(0, 8)}`,
      event_id: tap.event_id,
      device_id: deviceId,
      card_uid: cleanUid,
      student_id: activeCard.student_id,
      direction: tap.direction ?? 'IN',
      event_timestamp: tap.event_timestamp || nowIso,
      processed_at: nowIso,
      source,
      outcome: 'rejected',
      attendance_status: null,
      notification_status: 'failed',
      reason: 'Card is linked to an inactive, withdrawn, or missing student record.',
    };
    db.rfid_events.unshift(rejected);
    return rejected;
  }

  // 4. Unified 3-minute (180s) duplicate cooldown per card across readers
  const tapTimeMs = Number.isNaN(Date.parse(tap.event_timestamp))
    ? Date.now()
    : Date.parse(tap.event_timestamp);
  const recentDup = db.rfid_events.find(
    (e) =>
      e.outcome === 'accepted' &&
      normalizeUid(e.card_uid) === cleanUid &&
      Math.abs(tapTimeMs - Date.parse(e.event_timestamp)) < cooldownSeconds * 1000
  );
  if (recentDup) {
    const dupEvent: RfidEvent = {
      id: `rev-${crypto.randomUUID().slice(0, 8)}`,
      event_id: tap.event_id,
      device_id: deviceId,
      card_uid: cleanUid,
      student_id: student.id,
      direction: tap.direction ?? recentDup.direction,
      event_timestamp: new Date(tapTimeMs).toISOString(),
      processed_at: nowIso,
      source,
      outcome: 'duplicate_suppressed',
      attendance_status: null,
      notification_status: 'failed',
      reason: `Duplicate tap suppressed within ${cooldownSeconds}s cooldown policy (previous ${recentDup.event_id}).`,
    };
    db.rfid_events.unshift(dupEvent);
    return dupEvent;
  }

  // 5. Compute date, time, direction, and late status
  const tapDateObj = new Date(tapTimeMs);
  const dateStr = tapDateObj.toISOString().slice(0, 10);
  const hhmm = tapDateObj.toISOString().slice(11, 16);

  let att = db.attendance.find((a) => a.student_id === student.id && a.date === dateStr);
  const direction: 'IN' | 'OUT' =
    tap.direction ?? (att && att.first_in_time && !att.last_out_time ? 'OUT' : 'IN');

  let computedStatus: AttendanceStatus = att?.status ?? 'Present';
  if (direction === 'IN' && (!att || !att.first_in_time)) {
    computedStatus = hhmm > lateCutoff ? 'Late' : 'Present';
  }

  const attSource =
    source === 'hardware_live'
      ? 'rfid_live'
      : source === 'offline_sync'
        ? 'rfid_offline_sync'
        : 'rfid_simulated';

  if (!att) {
    att = {
      id: `att-${crypto.randomUUID().slice(0, 8)}`,
      student_id: student.id,
      class_id: student.class_id,
      section_id: student.section_id,
      date: dateStr,
      status: computedStatus,
      first_in_time: direction === 'IN' ? hhmm : null,
      last_out_time: direction === 'OUT' ? hhmm : null,
      source: attSource,
      marked_by_id: null,
      remarks: `RFID ${direction} tap via ${deviceId} (${hhmm})${computedStatus === 'Late' ? ` — after ${lateCutoff} cutoff` : ''}`,
      updated_at: nowIso,
    };
    db.attendance.unshift(att);
  } else {
    if (direction === 'IN' && !att.first_in_time) {
      att.first_in_time = hhmm;
      att.status = computedStatus;
    } else if (direction === 'OUT') {
      att.last_out_time = hhmm;
    }
    att.source = attSource;
    att.remarks = `RFID ${direction} tap via ${deviceId} (${hhmm})`;
    att.updated_at = nowIso;
  }

  // 6. Dispatch parent notification with truthful status
  const whatsappConfigured = Boolean(
    process.env.WHATSAPP_CLOUD_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
  );
  const notificationStatus: OperationDeliveryStatus =
    source === 'simulated_sandbox'
      ? 'simulated'
      : whatsappConfigured
        ? 'queued'
        : 'awaiting_config';

  const parent = db.parents.find((p) => p.child_student_ids.includes(student.id));
  db.notifications.unshift({
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    title: `${student.full_name} — ${direction === 'IN' ? (computedStatus === 'Late' ? 'Late Arrival' : 'Entered Campus') : 'Exited Campus'}`,
    message: `Recorded at ${hhmm} via reader ${deviceId} (${source === 'simulated_sandbox' ? 'Sandbox Simulation' : 'Hardware Gateway'}).`,
    channel: 'whatsapp',
    recipient_role: 'parent',
    recipient_user_id: parent?.user_id ?? null,
    delivery_status: notificationStatus,
    provider_response:
      notificationStatus === 'simulated'
        ? 'Simulated sandbox alert — no external WhatsApp message sent.'
        : notificationStatus === 'awaiting_config'
          ? 'WHATSAPP_CLOUD_ACCESS_TOKEN not configured; persisted in-app only.'
          : 'Queued for WhatsApp Cloud API delivery.',
    attempts: notificationStatus === 'awaiting_config' ? 0 : 1,
    created_at: nowIso,
  });

  const acceptedEvent: RfidEvent = {
    id: `rev-${crypto.randomUUID().slice(0, 8)}`,
    event_id: tap.event_id,
    device_id: deviceId,
    card_uid: cleanUid,
    student_id: student.id,
    direction,
    event_timestamp: tapDateObj.toISOString(),
    processed_at: nowIso,
    source,
    outcome: 'accepted',
    attendance_status: att.status,
    notification_status: notificationStatus,
    reason: `Card ${cleanUid} resolved to ${student.full_name} (${direction} at ${hhmm} -> ${att.status})`,
  };
  db.rfid_events.unshift(acceptedEvent);

  appendAuditLog(db, {
    actor_id: null,
    actor_name: deviceId,
    actor_role: 'rfid_device',
    action: 'RFID_ATTENDANCE_PROCESSED',
    entity_type: 'attendance',
    entity_id: student.id,
    status: 'Success',
    reason: acceptedEvent.reason,
    mode: source === 'simulated_sandbox' ? 'simulated' : 'hardware_gateway',
  });

  return acceptedEvent;
}

export function verifySignedGatewayEnvelope(
  db: ErpDatabase,
  envelope: {
    action: 'tap' | 'batch' | 'heartbeat';
    device_id: string;
    nonce: string;
    timestamp: string;
    payload: unknown;
    signature: string;
  }
): { ok: true; deviceId: string } | { ok: false; status: number; error: string } {
  if (!envelope.device_id || !envelope.nonce || !envelope.timestamp || !envelope.signature) {
    return { ok: false, status: 400, error: 'Missing required signature envelope fields.' };
  }
  const tsMs = Date.parse(envelope.timestamp);
  if (Number.isNaN(tsMs) || Math.abs(Date.now() - tsMs) > MAX_TIMESTAMP_SKEW_MS) {
    return { ok: false, status: 401, error: 'Timestamp outside allowed ±5 minute replay window.' };
  }
  const device = db.rfid_devices.find((d) => d.device_id === envelope.device_id && d.is_active);
  if (!device) {
    return { ok: false, status: 403, error: 'Unknown or deactivated RFID reader device.' };
  }
  const secret = process.env[device.secret_env_key]?.trim();
  if (!secret) {
    return {
      ok: false,
      status: 503,
      error: `Awaiting configuration: server env var ${device.secret_env_key} is not set.`,
    };
  }
  const canonical = `${envelope.device_id}.${envelope.timestamp}.${envelope.nonce}.${JSON.stringify(envelope.payload)}`;
  const expected = computeRfidHmac(secret, canonical);
  if (!timingSafeHexEquals(expected, envelope.signature)) {
    appendSecurityIncident(db, {
      severity: 'high',
      category: 'rfid_signature_failure',
      summary: `Invalid HMAC signature rejected for reader ${envelope.device_id}`,
    });
    return { ok: false, status: 401, error: 'Invalid HMAC-SHA256 signature.' };
  }

  // Prune expired nonces and reject duplicates
  const nowMs = Date.now();
  db.rfid_nonces = db.rfid_nonces.filter((n) => Date.parse(n.expires_at) > nowMs);
  if (db.rfid_nonces.some((n) => n.nonce === envelope.nonce && n.device_id === envelope.device_id)) {
    return { ok: false, status: 409, error: 'Duplicate nonce detected (replay rejected).' };
  }
  db.rfid_nonces.push({
    nonce: envelope.nonce,
    device_id: envelope.device_id,
    expires_at: new Date(nowMs + NONCE_TTL_MS).toISOString(),
  });
  device.last_heartbeat_at = new Date().toISOString();
  device.connection_status = 'Online';
  return { ok: true, deviceId: device.device_id };
}
