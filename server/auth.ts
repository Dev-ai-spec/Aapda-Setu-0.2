import crypto from 'node:crypto';
import type express from 'express';
import type { Database } from 'sql.js';
import { executeWrite, queryOne } from './db.ts';
import { ensurePlatformSchema, type PlatformUser, type UserRole } from './platformDb.ts';

const EPHEMERAL_FALLBACK = crypto.randomBytes(32).toString('hex');
const SESSION_COOKIE = 'aapada_setu_session';

function getSessionSecret(): string {
  return process.env.SESSION_SECRET?.trim() || EPHEMERAL_FALLBACK;
}

interface SessionPayload {
  uid: number;
  email: string;
  role: UserRole;
  exp: number;
}

export function signSessionToken(user: PlatformUser): string {
  const payload: SessionPayload = {
    uid: user.id,
    email: user.email,
    role: user.role,
    exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed || typeof parsed.uid !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookie(req: express.Request, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function getAuthUser(req: express.Request, db: Database): PlatformUser | null {
  ensurePlatformSchema(db);
  const authHeader = req.headers.authorization;
  const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const token = bearer || parseCookie(req, SESSION_COOKIE);
  if (!token) return null;
  const payload = verifySessionToken(token);
  if (!payload) return null;
  return queryOne<PlatformUser>(
    db,
    'SELECT id, google_sub, email, display_name, avatar_url, role, preferred_lang FROM users WHERE id = ?;',
    [payload.uid]
  );
}

export function setSessionCookie(res: express.Response, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${60 * 60 * 24 * 7}`
  );
}

export function clearSessionCookie(res: express.Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
  );
}

/**
 * Verifies CSRF Origin / X-Requested-With on cookie-authenticated mutating routes.
 */
export function isSafeMutationOrigin(req: express.Request): boolean {
  if (req.headers['x-requested-with']) return true;
  const origin = req.headers.origin;
  if (!origin) return true; // same-origin non-browser or server call
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

interface JwkKey {
  kid: string;
  kty: string;
  n: string;
  e: string;
}

let cachedJwks: { keys: JwkKey[]; fetchedAt: number } | null = null;

async function fetchGoogleJwks(): Promise<JwkKey[]> {
  if (cachedJwks && Date.now() - cachedJwks.fetchedAt < 3600_000) {
    return cachedJwks.keys;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/certs', { signal: controller.signal });
    if (!res.ok) throw new Error('Unable to fetch Google public certificates.');
    const data = (await res.json()) as { keys?: JwkKey[] };
    const keys = Array.isArray(data.keys) ? data.keys : [];
    cachedJwks = { keys, fetchedAt: Date.now() };
    return keys;
  } finally {
    clearTimeout(timer);
  }
}

export interface VerifiedGoogleClaims {
  sub: string;
  email: string;
  name: string;
  picture?: string;
}

/**
 * Server-side cryptographic verification of Google ID token (RS256 signature + iss + aud + exp).
 */
export async function verifyGoogleIdToken(idToken: string, expectedAudience: string): Promise<VerifiedGoogleClaims> {
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Malformed Google credential.');
  const [headerB64, payloadB64, signatureB64] = parts;

  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as { alg?: string; kid?: string };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported Google token algorithm.');
  }

  const keys = await fetchGoogleJwks();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('Matching Google signing key not found.');

  const pubKey = crypto.createPublicKey({ key: { kty: 'RSA', n: jwk.n, e: jwk.e }, format: 'jwk' });
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigValid = verifier.verify(pubKey, Buffer.from(signatureB64, 'base64url'));
  if (!sigValid) throw new Error('Google ID token signature verification failed.');

  const claims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
    iss?: string;
    aud?: string;
    exp?: number;
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
    picture?: string;
  };

  if (claims.iss !== 'https://accounts.google.com' && claims.iss !== 'accounts.google.com') {
    throw new Error('Invalid Google token issuer.');
  }
  if (claims.aud !== expectedAudience) {
    throw new Error('Google token audience mismatch.');
  }
  if (!claims.exp || claims.exp < Math.floor(Date.now() / 1000)) {
    throw new Error('Google token has expired.');
  }
  if (!claims.sub || !claims.email || claims.email_verified === false) {
    throw new Error('Verified Google email claim required.');
  }

  return {
    sub: claims.sub,
    email: claims.email,
    name: claims.name || claims.email.split('@')[0],
    picture: claims.picture,
  };
}

export function upsertGoogleUser(db: Database, claims: VerifiedGoogleClaims): PlatformUser {
  ensurePlatformSchema(db);
  const existing = queryOne<PlatformUser>(
    db,
    'SELECT id, google_sub, email, display_name, avatar_url, role, preferred_lang FROM users WHERE google_sub = ? OR email = ?;',
    [claims.sub, claims.email]
  );
  if (existing) {
    executeWrite(
      db,
      'UPDATE users SET google_sub = ?, display_name = ?, avatar_url = ? WHERE id = ?;',
      [claims.sub, claims.name, claims.picture ?? null, existing.id]
    );
    return { ...existing, google_sub: claims.sub, display_name: claims.name, avatar_url: claims.picture ?? null };
  }
  // New Google sign-ins ALWAYS default strictly to CITIZEN (never self-escalate)
  executeWrite(
    db,
    'INSERT INTO users (google_sub, email, display_name, avatar_url, role) VALUES (?, ?, ?, ?, ?);',
    [claims.sub, claims.email, claims.name, claims.picture ?? null, 'CITIZEN']
  );
  const inserted = queryOne<PlatformUser>(
    db,
    'SELECT id, google_sub, email, display_name, avatar_url, role, preferred_lang FROM users WHERE google_sub = ?;',
    [claims.sub]
  );
  if (!inserted) throw new Error('Unable to create user record.');
  return inserted;
}
