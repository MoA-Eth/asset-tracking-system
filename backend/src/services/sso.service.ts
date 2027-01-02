import { prisma } from '../lib/prisma';
import { AuthResponse } from '../types/asset-management';
import { UnauthorizedError } from '../errors/app-error';
import { createSessionToken, readSignedValue, signValue } from '../security/credentials';
import {
  authorizeUrl,
  exchangeCode,
  IdClaims,
  keycloakConfig,
  logoutUrl,
  passwordSignIn,
  randomToken,
  verifyIdToken,
} from '../security/keycloak';
import { AuthService } from './auth.service';

/** What the sign-in page offers */
export const signInOptions = () => ({ sso: !!keycloakConfig(), password: passwordSignIn() });

/** Why a single sign-on did not finish, passed to the sign-in page */
export type SsoProblem = 'failed' | 'expired' | 'not_set_up' | 'off';

export const SSO_COOKIE = 'moa_sso';
export const SSO_COOKIE_PATH = '/api/auth/sso';
const PENDING_MS = 10 * 60_000;
const TICKET_MS = 60_000;

interface Pending { state: string; nonce: string; verifier: string }

/**
 * A ticket is what the browser brings back from Keycloak to the app: used once, within a minute, and swapped for
 * the session there. The session token itself never goes in an address, where it could end up in history or logs.
 */
const tickets = new Map<string, { result: AuthResponse & { logoutUrl: string | null }; until: number }>();

function sweep() {
  const now = Date.now();
  for (const [k, v] of tickets) if (v.until <= now) tickets.delete(k);
}

/** The employee a Keycloak account signs in as: the same payroll ID, or the same (verified) email */
async function findEmployee(claims: IdClaims) {
  const username = claims.preferred_username?.trim();
  const email = claims.email_verified === true ? claims.email?.trim() : undefined;
  const or: any[] = [];
  if (username) or.push({ payrollId: { equals: username, mode: 'insensitive' } }, { email: { equals: username, mode: 'insensitive' } });
  if (email) or.push({ email: { equals: email, mode: 'insensitive' } });
  if (!or.length) return null;
  const found = await prisma.employee.findMany({ where: { OR: or }, take: 2 });
  // More than one match (one person's payroll ID is another's email) is refused rather than guessed
  return found.length === 1 ? found[0] : null;
}

export const ssoService = {
  /** Where the browser goes to sign in, and the signed cookie that remembers this attempt */
  start(): { redirect: string; cookie?: string } {
    const cfg = keycloakConfig();
    if (!cfg) return { redirect: '/?sso_error=off' };
    const pending: Pending = { state: randomToken(), nonce: randomToken(), verifier: randomToken(48) };
    return { redirect: authorizeUrl(cfg, pending), cookie: signValue('sso-pending', pending, PENDING_MS) };
  },

  /** Keycloak sends the browser back here; the answer is always a redirect to the app */
  async callback(query: Record<string, unknown>, cookie: string | undefined): Promise<string> {
    const cfg = keycloakConfig();
    if (!cfg) return '/?sso_error=off';
    const back = (problem: SsoProblem) => `${cfg.appUrl}/?sso_error=${problem}`;
    const pending = readSignedValue<Pending>('sso-pending', cookie);
    const state = typeof query.state === 'string' ? query.state : '';
    const code = typeof query.code === 'string' ? query.code : '';
    if (!pending || !state || state !== pending.state) return back('expired');
    if (!code) return back('failed'); // cancelled, or refused by Keycloak

    let claims: IdClaims;
    let idToken: string;
    try {
      idToken = await exchangeCode(cfg, code, pending.verifier);
      claims = await verifyIdToken(cfg, idToken, pending.nonce);
    } catch (err: any) {
      console.warn(`[sso] Sign-in through Keycloak failed: ${err?.message ?? err}`);
      return back('failed');
    }

    const employee = await findEmployee(claims);
    if (!employee || employee.isActive === false || !employee.role) {
      console.warn(`[sso] Refused Keycloak account "${claims.preferred_username ?? claims.sub}": no active employee with system access matches it.`);
      return back('not_set_up');
    }

    const user = AuthService.getInstance().toAuthUser(employee);
    // Signed with the stored password, as a password sign-in is, so changing or resetting it still ends the session
    const token = createSessionToken(employee.id, employee.password);
    sweep();
    const ticket = randomToken();
    tickets.set(ticket, { result: { user, token, logoutUrl: logoutUrl(cfg, idToken) }, until: Date.now() + TICKET_MS });
    console.info(`[sso] ${employee.fullNameEn} (${employee.payrollId}) signed in through Keycloak.`);
    return `${cfg.appUrl}/?sso=${ticket}`;
  },

  /** Swaps a ticket for the session, once */
  exchange(ticket: unknown) {
    sweep();
    const entry = typeof ticket === 'string' ? tickets.get(ticket) : undefined;
    if (!entry) throw new UnauthorizedError('This sign-in link has expired. Please sign in again.');
    tickets.delete(ticket as string);
    return entry.result;
  },
};
