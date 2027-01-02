import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { UnauthorizedError } from '../errors/app-error';

const developmentKey = randomBytes(32);
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

function signingKey(): Buffer {
  const configured = process.env.JWT_SECRET;
  if (configured && configured.length >= 32 && configured !== 'moa_ams_secure_jwt_secret_2026') return Buffer.from(configured);
  if (process.env.NODE_ENV === 'production') throw new Error('Set JWT_SECRET to a unique secret of at least 32 characters.');
  return developmentKey;
}

function signature(payload: string) {
  return createHmac('sha256', signingKey()).update(`moa-session-v1.${payload}`).digest();
}

/**
 * A fingerprint of the stored password (its hash, keyed so it reveals nothing): a session carries the one it was
 * signed in with, so changing the password, on any machine or by an administrator, ends every older session.
 */
export function passwordStamp(storedPassword: string | null | undefined): string {
  return createHmac('sha256', signingKey()).update(`moa-password-v1.${storedPassword ?? ''}`).digest('base64url').slice(0, 22);
}

export function createSessionToken(userId: string, storedPassword?: string | null): string {
  const payload = Buffer.from(JSON.stringify({ sub: userId, pw: passwordStamp(storedPassword), exp: Date.now() + SESSION_TTL_MS })).toString('base64url');
  return `${payload}.${signature(payload).toString('base64url')}`;
}

/** Who a session is for, and the password it was signed in with (none on sessions from before passwords were stamped) */
export function readSessionToken(token: string): { userId: string; passwordStamp?: string } {
  const invalid = () => new UnauthorizedError('Invalid or expired session. Please sign in again.');
  if (typeof token !== 'string' || token.length > 2048) throw invalid();
  const [payload, sig, extra] = token.split('.');
  if (!payload || !sig || extra !== undefined || !/^[\w-]+$/.test(payload) || !/^[\w-]+$/.test(sig)) throw invalid();
  const actual = Buffer.from(sig, 'base64url');
  const expected = signature(payload);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw invalid();
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof data.sub !== 'string' || !data.sub || !Number.isFinite(data.exp) || data.exp <= Date.now()) throw invalid();
    return { userId: data.sub, passwordStamp: typeof data.pw === 'string' ? data.pw : undefined };
  } catch { throw invalid(); }
}

function derive(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (err, key) => err ? reject(err) : resolve(key));
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const key = await derive(password, salt);
  return `scrypt$${salt}$${key.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (typeof password !== 'string' || !password || password.length > 1024 || typeof stored !== 'string') return false;
  if (!stored.startsWith('scrypt$')) {
    // Existing credentials are upgraded only after a successful password check.
    const left = Buffer.from(password), right = Buffer.from(stored);
    return left.length === right.length && timingSafeEqual(left, right);
  }
  const [, salt, hash, extra] = stored.split('$');
  if (extra !== undefined || !/^[a-f0-9]{32}$/.test(salt ?? '') || !/^[a-f0-9]{128}$/.test(hash ?? '')) return false;
  return timingSafeEqual(await derive(password, salt), Buffer.from(hash, 'hex'));
}

/** A short-lived signed value, for state that passes through the browser (the single sign-on cookie) */
export function signValue(purpose: string, data: object, ttlMs: number): string {
  const payload = Buffer.from(JSON.stringify({ ...data, exp: Date.now() + ttlMs })).toString('base64url');
  const sig = createHmac('sha256', signingKey()).update(`moa-${purpose}-v1.${payload}`).digest('base64url');
  return `${payload}.${sig}`;
}

/** The data of a value made by signValue, or null when it is altered, for another purpose, or expired */
export function readSignedValue<T extends object>(purpose: string, value: unknown): T | null {
  if (typeof value !== 'string' || value.length > 4096) return null;
  const [payload, sig, extra] = value.split('.');
  if (!payload || !sig || extra !== undefined) return null;
  const actual = Buffer.from(sig, 'base64url');
  const expected = createHmac('sha256', signingKey()).update(`moa-${purpose}-v1.${payload}`).digest();
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return Number.isFinite(data.exp) && data.exp > Date.now() ? data : null;
  } catch { return null; }
}
