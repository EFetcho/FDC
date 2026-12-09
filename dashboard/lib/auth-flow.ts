import { NextResponse } from "next/server";
import { createHash, randomBytes } from "crypto";
import QRCode from "qrcode";
import { GOOGLE_SCOPES, appOrigin, isAllowedEmail } from "./config";
import { backupCodeMatches, encryptString, decryptString, generateBackupCodes, hashBackupCode } from "./crypto";
import { LOGIN_HINT_COOKIE, LOGIN_HINT_MAX_AGE, createSession, secureCookie, sessionCookieOptions, stageExpiry } from "./session";
import { createTotpSecret, formatSecret, totpUri, verifyTotp } from "./totp";
import type { SessionStage } from "./types";
import {
  assertAuthNotLocked,
  clearAuthFailures,
  getUser,
  readSecret,
  registerAuthFailure,
  saveUser,
  writeSecret,
  type UserRecord,
} from "./user";
import { UserFacingError } from "./errors";

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function codeChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export type GoogleSignInPrompt = "none" | "select_account" | "consent";

const SILENT_OAUTH_ERRORS = new Set(["login_required", "interaction_required", "account_selection_required"]);

export function googlePromptParam(prompt: GoogleSignInPrompt): string {
  if (prompt === "none") return "none";
  if (prompt === "consent") return "select_account consent";
  return "select_account";
}

/** Prompt to try next after Google refuses a silent sign-in. Null means show the login error. */
export function oauthRetryPrompt(error: string, attempt: string | undefined): GoogleSignInPrompt | null {
  if (error === "consent_required" && attempt !== "consent") return "consent";
  if (attempt === "none" && SILENT_OAUTH_ERRORS.has(error)) return "select_account";
  return null;
}

export function chooseGooglePrompt(input: {
  forced?: string | null;
  loginHint?: string;
  hasRefreshToken: boolean;
}): GoogleSignInPrompt {
  // `login` is ignored on purpose. It would make Google ask for the password every time.
  if (input.forced === "consent" || input.forced === "select_account" || input.forced === "none") return input.forced;
  if (input.loginHint && input.hasRefreshToken) return "none";
  return "select_account";
}

/**
 * A finished dashboard session stays finished when the same person reconnects Google.
 * A new browser still has to enter the authenticator.
 */
export function stageAfterGoogleSignIn(input: {
  existing: { email?: string; stage?: string; demo?: boolean } | null;
  email: string;
  authenticatorEnrolled: boolean;
}): "full" | "verify" | "pending" {
  const email = input.email.trim().toLowerCase();
  const current = input.existing?.email?.trim().toLowerCase();
  if (input.existing && !input.existing.demo && input.existing.stage === "full" && current === email) {
    return "full";
  }
  return input.authenticatorEnrolled ? "verify" : "pending";
}

export function loginHintFrom(
  session: { email?: string; demo?: boolean } | null,
  cookieHint: string | undefined,
): string | undefined {
  const fromSession = session?.demo ? undefined : session?.email?.trim().toLowerCase();
  if (fromSession && isAllowedEmail(fromSession)) return fromSession;
  const hint = cookieHint?.trim().toLowerCase();
  if (hint && isAllowedEmail(hint)) return hint;
  return undefined;
}

export function googleAuthUrl(
  origin: string,
  state: string,
  verifier: string,
  options?: { loginHint?: string; prompt?: GoogleSignInPrompt; scopes?: string[] },
): string {
  const prompt = options?.prompt ?? "select_account";
  const scopes = options?.scopes && options.scopes.length > 0 ? options.scopes : GOOGLE_SCOPES;
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: `${origin}/api/auth/callback`,
    response_type: "code",
    scope: scopes.join(" "),
    access_type: "offline",
    prompt: googlePromptParam(prompt),
    include_granted_scopes: "true",
    state,
    code_challenge: codeChallenge(verifier),
    code_challenge_method: "S256",
  });
  const hint = options?.loginHint?.trim().toLowerCase();
  if (hint) params.set("login_hint", hint);
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

export function redirectTo(request: Request, path: string): NextResponse {
  return NextResponse.redirect(new URL(path, appOrigin(request)));
}

export const OAUTH_PROMPT_COOKIE = "fdc_oauth_prompt";
export const OAUTH_ACCESS_COOKIE = "fdc_oauth_access";

export function cookieBase() {
  return { httpOnly: true, sameSite: "lax" as const, path: "/", secure: secureCookie() };
}

export async function attachSession(
  response: NextResponse,
  input: { email: string; name: string; stage: SessionStage; demo?: boolean },
): Promise<NextResponse> {
  const session = {
    email: input.email.toLowerCase(),
    name: input.name.slice(0, 80),
    stage: input.stage,
    demo: Boolean(input.demo),
    exp: stageExpiry(input.stage),
  };
  response.cookies.set("fdc_session", await createSession(session), sessionCookieOptions(session.exp));
  if (!session.demo) {
    response.cookies.set(LOGIN_HINT_COOKIE, session.email, sessionCookieOptions(Date.now() + LOGIN_HINT_MAX_AGE * 1000));
  }
  return response;
}

export function clearAuthCookies(response: NextResponse): NextResponse {
  for (const name of ["fdc_session", "fdc_oauth_state", "fdc_oauth_verifier", OAUTH_PROMPT_COOKIE, OAUTH_ACCESS_COOKIE]) {
    response.cookies.set(name, "", { ...cookieBase(), maxAge: 0 });
  }
  return response;
}

export async function qrDataUrl(secret: string, email: string): Promise<string> {
  return QRCode.toDataURL(totpUri(secret, email), {
    margin: 1,
    width: 240,
    errorCorrectionLevel: "M",
    color: { dark: "#0e2a5e", light: "#ffffff" },
  });
}

export function rememberBackupCodes(user: UserRecord, codes: string[]): void {
  user.backupCodes = codes.map((code) => ({ hash: hashBackupCode(code), used: false }));
  user.backupPreviewEnc = encryptString(JSON.stringify(codes));
  user.backupPreviewExp = Date.now() + 20 * 60 * 1000;
}

export function previewBackupCodes(user: UserRecord): string[] | null {
  if (!user.backupPreviewEnc || !user.backupPreviewExp || user.backupPreviewExp < Date.now()) return null;
  try {
    const parsed = JSON.parse(decryptString(user.backupPreviewEnc)) as unknown;
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((code): code is string => typeof code === "string");
  } catch {
    return null;
  }
}

export function clearBackupPreview(user: UserRecord): void {
  delete user.backupPreviewEnc;
  delete user.backupPreviewExp;
}

export async function checkSecondFactor(user: UserRecord, code: string): Promise<"totp" | "backup"> {
  await assertAuthNotLocked(user.email);
  const digits = code.replace(/\s/g, "");
  if (/^\d{6}$/.test(digits)) {
    const secret = user.totpSecretEnc ? readSecret(user.totpSecretEnc) : null;
    if (!secret) throw new UserFacingError("The authenticator is not set up yet.");
    const step = verifyTotp(secret, digits, user.email, user.totpLastStep);
    if (step === null) {
      await registerAuthFailure(user.email);
      throw new UserFacingError("That code is not right. Wait for a new code and try again.");
    }
    user.totpLastStep = step;
    await clearAuthFailures(user.email);
    await saveUser(user);
    return "totp";
  }
  const codes = user.backupCodes ?? [];
  let match = -1;
  for (let i = 0; i < codes.length; i++) {
    const ok = backupCodeMatches(code, codes[i].hash);
    if (ok && !codes[i].used && match === -1) match = i;
  }
  if (match < 0) {
    await registerAuthFailure(user.email);
    throw new UserFacingError("That backup code is not right, or it was already used.");
  }
  codes[match].used = true;
  user.backupCodes = codes;
  await clearAuthFailures(user.email);
  await saveUser(user);
  return "backup";
}

export async function ensurePendingSecret(email: string): Promise<{ user: UserRecord; secret: string }> {
  const user = await getUser(email);
  let secret: string | null = null;
  if (user.totpPendingEnc) {
    try {
      secret = readSecret(user.totpPendingEnc);
    } catch {
      secret = null;
    }
  }
  if (!secret) {
    secret = createTotpSecret();
    user.totpPendingEnc = writeSecret(secret);
    await saveUser(user);
  }
  return { user, secret };
}

export function assertAllowed(email: string, verified: boolean): void {
  if (!verified) throw new UserFacingError("That Google account’s email is not verified.");
  if (!isAllowedEmail(email)) {
    throw new UserFacingError("That Google account is not on the allow list.");
  }
}

export { formatSecret, generateBackupCodes, readSecret, writeSecret };
