import { createHash, createPublicKey, JsonWebKey, randomBytes, verify } from 'node:crypto';

/**
 * Single sign-on through Keycloak (OpenID Connect, authorization code with PKCE). Keycloak keeps
 * the ministry's accounts; this app keeps who may do what (roles stay here). A Keycloak user signs in here
 * only as an active employee with a role whose payroll ID or email matches. Active Directory can be connected to
 * Keycloak later without changing this app.
 */
export interface KeycloakConfig {
  /** e.g. https://sso.moa.gov.et/realms/moa */
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** Where Keycloak sends people back: the API's callback behind the web app's address. */
  redirectUri: string;
  /** The web app, where people land after signing in or out. */
  appUrl: string;
}

/** Read at call time, so the settings can change without a code change (and the tests can set them). */
export function keycloakConfig(): KeycloakConfig | null {
  const base = process.env.KEYCLOAK_URL?.trim().replace(/\/$/, '');
  const realm = process.env.KEYCLOAK_REALM?.trim();
  const clientId = process.env.KEYCLOAK_CLIENT_ID?.trim();
  const appUrl = (process.env.APP_URL || process.env.FRONTEND_URL || '').trim().replace(/\/$/, '');
  if (!base || !realm || !clientId || !appUrl) return null;
  return {
    issuer: `${base}/realms/${encodeURIComponent(realm)}`,
    clientId,
    clientSecret: process.env.KEYCLOAK_CLIENT_SECRET ?? '',
    redirectUri: `${appUrl}/api/auth/sso/callback`,
    appUrl,
  };
}

/** Username and password sign-in in the app itself; on until Keycloak is in use, then it can be turned off. */
export const passwordSignIn = () => (process.env.PASSWORD_SIGN_IN ?? 'on').trim().toLowerCase() !== 'off';

const b64url = (b: Buffer) => b.toString('base64url');
export const randomToken = (bytes = 32) => b64url(randomBytes(bytes));
export const pkceChallenge = (verifier: string) => b64url(createHash('sha256').update(verifier).digest());

export function authorizeUrl(cfg: KeycloakConfig, p: { state: string; nonce: string; verifier: string }) {
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    scope: 'openid profile email',
    state: p.state,
    nonce: p.nonce,
    code_challenge: pkceChallenge(p.verifier),
    code_challenge_method: 'S256',
  });
  return `${cfg.issuer}/protocol/openid-connect/auth?${q}`;
}

/** Keycloak's own sign-out, so the next person on a shared computer is not signed in as the last one. */
export function logoutUrl(cfg: KeycloakConfig, idToken: string) {
  const q = new URLSearchParams({ client_id: cfg.clientId, post_logout_redirect_uri: `${cfg.appUrl}/`, id_token_hint: idToken });
  return `${cfg.issuer}/protocol/openid-connect/logout?${q}`;
}

const TIMEOUT_MS = 10_000;

/** Swaps the code from Keycloak for tokens, server to server. */
export async function exchangeCode(cfg: KeycloakConfig, code: string, verifier: string) {
  const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: cfg.redirectUri, client_id: cfg.clientId, code_verifier: verifier });
  if (cfg.clientSecret) body.set('client_secret', cfg.clientSecret);
  const res = await fetch(`${cfg.issuer}/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => ({}))) as { id_token?: string; error?: string; error_description?: string };
  if (!res.ok || !json.id_token) throw new Error(`Keycloak did not accept the sign-in: ${json.error_description ?? json.error ?? res.status}`);
  return json.id_token;
}

// ---- checking the ID token ----

interface Jwk extends JsonWebKey { kid?: string; use?: string; alg?: string }
let keys: { issuer: string; at: number; list: Jwk[] } | null = null;
const KEYS_FOR_MS = 10 * 60_000;

async function signingKeys(issuer: string, refresh = false) {
  if (!refresh && keys && keys.issuer === issuer && Date.now() - keys.at < KEYS_FOR_MS) return keys.list;
  const res = await fetch(`${issuer}/protocol/openid-connect/certs`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Could not read Keycloak's signing keys: ${res.status}`);
  const list = ((await res.json()) as { keys: Jwk[] }).keys.filter((k) => k.kty === 'RSA' && (!k.use || k.use === 'sig'));
  keys = { issuer, at: Date.now(), list };
  return list;
}

export interface IdClaims {
  iss: string;
  sub: string;
  aud: string | string[];
  azp?: string;
  exp: number;
  iat?: number;
  nonce?: string;
  preferred_username?: string;
  email?: string;
  name?: string;
  email_verified?: boolean;
}

const SKEW_S = 60;

/** Checks the signature (RS256, from Keycloak's published keys), issuer, audience, expiry and nonce. */
export async function verifyIdToken(cfg: KeycloakConfig, token: string, nonce: string): Promise<IdClaims> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('The ID token is not a JWT.');
  const [h, p, s] = parts;
  const header = JSON.parse(Buffer.from(h, 'base64url').toString()) as { alg?: string; kid?: string };
  if (header.alg !== 'RS256') throw new Error(`Unexpected ID token algorithm ${header.alg}.`);
  let list = await signingKeys(cfg.issuer);
  if (!list.some((k) => k.kid === header.kid)) list = await signingKeys(cfg.issuer, true); // Keycloak rotated its keys
  const jwk = list.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('The ID token was signed with an unknown key.');
  const ok = verify('RSA-SHA256', Buffer.from(`${h}.${p}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(s, 'base64url'));
  if (!ok) throw new Error('The ID token signature is not valid.');

  const c = JSON.parse(Buffer.from(p, 'base64url').toString()) as IdClaims;
  const now = Math.floor(Date.now() / 1000);
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (c.iss !== cfg.issuer) throw new Error('The ID token is from another issuer.');
  if (!aud.includes(cfg.clientId)) throw new Error('The ID token is for another application.');
  if (aud.length > 1 && c.azp !== cfg.clientId) throw new Error('The ID token was issued to another application.');
  if (!(c.exp > now - SKEW_S)) throw new Error('The ID token has expired.');
  if (c.nonce !== nonce) throw new Error('The ID token does not match this sign-in.');
  return c;
}

/** Forget the cached signing keys (tests). */
export const forgetSigningKeys = () => (keys = null);
