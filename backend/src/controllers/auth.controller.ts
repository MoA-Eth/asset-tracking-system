import { CookieOptions, Request, Response } from 'express';
import { AuthService } from '../services/auth.service';
import { asyncHandler } from '../middleware/async-handler';
import { sendSuccess } from '../utils/api-response';
import { LoginRequest } from '../types/asset-management';
import { BadRequestError } from '../errors/app-error';
import { changeOwnPassword, publicChangeOrResetPassword } from '../services/access.service';
import { acceptInvitationAndSetPassword, verifyInvitationToken } from '../services/invitation.service';
import { signInOptions, SSO_COOKIE, SSO_COOKIE_PATH, ssoService } from '../services/sso.service';
import { keycloakConfig } from '../security/keycloak';

/** The sign-in attempt cookie: only sent back to the sign-on routes, never readable by the page */
function ssoCookieOptions(req: Request, maxAge?: number): CookieOptions {
  const secure = req.secure || (keycloakConfig()?.appUrl ?? '').startsWith('https://');
  return { httpOnly: true, sameSite: 'lax', secure, path: SSO_COOKIE_PATH, ...(maxAge ? { maxAge } : {}) };
}

function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) {
      try { return decodeURIComponent(part.slice(at + 1).trim()); } catch { return undefined; }
    }
  }
  return undefined;
}

export class AuthController {
  private authService = AuthService.getInstance();

  /**
   * POST /api/auth/login
   * Authenticate with email or employee ID, and password.
   */
  public login = asyncHandler(async (req: Request, res: Response) => {
    const payload: LoginRequest = req.body;

    if (!payload?.usernameOrEmail) {
      throw new BadRequestError('Enter your email or employee ID.');
    }

    const authResult = await this.authService.login(payload, req.ip || 'unknown');
    return sendSuccess(res, authResult, 'Authenticated successfully');
  });

  /**
   * GET /api/auth/options
   * Which ways of signing in the sign-in page offers: through Keycloak, with a password, or both.
   */
  public options = asyncHandler(async (_req: Request, res: Response) => {
    return sendSuccess(res, signInOptions(), 'Sign-in options');
  });

  /**
   * GET /api/auth/sso/start
   * Sends the browser to Keycloak's sign-in page.
   */
  public ssoStart = (req: Request, res: Response) => {
    const { redirect, cookie } = ssoService.start();
    if (cookie) res.cookie(SSO_COOKIE, cookie, ssoCookieOptions(req, 10 * 60_000));
    res.redirect(302, redirect);
  };

  /**
   * GET /api/auth/sso/callback?code=...&state=...
   * Keycloak sends the browser back here; it goes on to the app with a one-time ticket, or with why it failed.
   */
  public ssoCallback = asyncHandler(async (req: Request, res: Response) => {
    const redirect = await ssoService.callback(req.query as Record<string, unknown>, readCookie(req, SSO_COOKIE));
    res.clearCookie(SSO_COOKIE, ssoCookieOptions(req));
    res.redirect(302, redirect);
  });

  /**
   * POST /api/auth/sso/exchange  { ticket }
   * Swaps the one-time ticket for a session, as a password sign-in gives.
   */
  public ssoExchange = asyncHandler(async (req: Request, res: Response) => {
    return sendSuccess(res, ssoService.exchange(req.body?.ticket), 'Authenticated successfully');
  });

  /**
   * GET /api/auth/me
   * Return currently authenticated user profile from token.
   */
  public getMe = asyncHandler(async (req: Request, res: Response) => {
    return sendSuccess(res, req.user, 'Current user profile retrieved');
  });

  /**
   * POST /api/auth/change-password  { currentPassword, newPassword }
   * A signed-in person replaces their own password (required after a temporary one).
   */
  /**
   * POST /api/auth/reset-password
   * Public password change or reset from login screen.
   */
  public resetOrChangePassword = asyncHandler(async (req: Request, res: Response) => {
    const result = await publicChangeOrResetPassword(req.body);
    return sendSuccess(res, result, 'Password successfully updated');
  });

  public changePassword = asyncHandler(async (req: Request, res: Response) => {
    // A new session for this machine: the password signs every session, so the old ones end
    const token = await changeOwnPassword(req.user!.id, req.body?.currentPassword, req.body?.newPassword);
    return sendSuccess(res, { token }, 'Password changed');
  });

  /**
   * GET /api/auth/verify-invitation?token=...
   * Check if invitation token is valid before showing password form.
   */
  public verifyInvitation = asyncHandler(async (req: Request, res: Response) => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    const result = await verifyInvitationToken(token);
    return sendSuccess(res, result, 'Invitation verified');
  });

  /**
   * POST /api/auth/create-password  { token, password }
   * Public password creation from invitation link.
   */
  public createPassword = asyncHandler(async (req: Request, res: Response) => {
    const { token, password } = req.body ?? {};
    const result = await acceptInvitationAndSetPassword(token, password);
    return sendSuccess(res, result, result.message);
  });
}
