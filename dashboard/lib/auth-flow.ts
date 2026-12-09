import { NextResponse } from "next/server";
import { createHash, randomBytes } from "crypto";
import { GOOGLE_SCOPES, appOrigin, isAllowedEmail } from "./config";
import { LOGIN_HINT_COOKIE, LOGIN_HINT_MAX_AGE, createSession, secureCookie, sessionCookieOptions, stageExpiry } from "./session";
import type { SessionStage } from "./types";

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
 * Google sign-in finishes the dashboard session. A new browser does not get a second code from this site.
 * Google Workspace 2-step verification is the second factor.
 */
export function stageAfterGoogleSignIn(): "full" {
  return "full";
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

