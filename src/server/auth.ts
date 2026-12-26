import crypto from 'node:crypto';
import type { ErpDatabase, SessionUser, UserAccount } from '../shared/types.ts';
import { getTeacherSectionIds } from '../shared/rbac.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  return process.env.SESSION_SIGNING_SECRET?.trim() || EPHEMERAL_SECRET;
}

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(storedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

interface TokenPayload {
  sub: string;
  role: UserAccount['role'];
  mode: 'authenticated' | 'simulated';
  tv: number;
  iat: number;
  exp: number;
}

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

function sign(data: string): string {
  return crypto.createHmac('sha256', getSigningSecret()).update(data).digest('base64url');
}

export function issueSessionToken(account: UserAccount, mode: 'authenticated' | 'simulated'): string {
  const payload: TokenPayload = {
    sub: account.id,
    role: account.role,
    mode,
    tv: account.token_version,
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = sign(body);
  return `${body}.${sig}`;
}

export function verifySessionToken(
  token: string,
  db: ErpDatabase
): { session: SessionUser | null; error?: string } {
  const parts = token.split('.');
  if (parts.length !== 2) return { session: null, error: 'Malformed session token' };
  const [body, sig] = parts;
  const expected = sign(body);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { session: null, error: 'Invalid session signature' };
  }
  let payload: TokenPayload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenPayload;
  } catch {
    return { session: null, error: 'Unreadable session payload' };
  }
  if (Date.now() > payload.exp) {
    return { session: null, error: 'Session expired' };
  }
  const account = db.accounts.find((acc) => acc.id === payload.sub);
  if (!account) {
    return { session: null, error: 'Account no longer exists' };
  }
  if (account.status !== 'Active') {
    return { session: null, error: `Account is ${account.status.toLowerCase()}` };
  }
  if (account.token_version !== payload.tv) {
    return { session: null, error: 'Session has been revoked' };
  }
  return { session: buildSessionUser(account, payload.mode, db) };
}

export function buildSessionUser(
  account: UserAccount,
  mode: 'authenticated' | 'simulated',
  db: ErpDatabase
): SessionUser {
  const assigned_section_ids =
    account.role === 'teacher'
      ? getTeacherSectionIds(account.linked_entity_id, db.teacher_assignments)
      : [];
  const linked_child_ids =
    account.role === 'parent'
      ? db.parents.find((p) => p.id === account.linked_entity_id)?.child_student_ids ?? []
      : account.role === 'student'
        ? [account.linked_entity_id]
        : [];
  return {
    id: account.id,
    email: account.email,
    full_name: account.full_name,
    role: account.role,
    linked_entity_type: account.linked_entity_type,
    linked_entity_id: account.linked_entity_id,
    mode,
    token_version: account.token_version,
    assigned_section_ids,
    linked_child_ids,
  };
}
