import { cookies } from "next/headers";
import { OAUTH_ACCESS_COOKIE, OAUTH_PROMPT_COOKIE, attachSession, clearAuthCookies, oauthRetryPrompt, redirectTo, stageAfterGoogleSignIn } from "../../../../lib/auth-flow";
import { appOrigin, isAllowedEmail } from "../../../../lib/config";
import { exchangeCode, fetchGoogleProfile } from "../../../../lib/google";
import { accountGrant, homePath } from "../../../../lib/permissions";
import { readSession } from "../../../../lib/session";
import { getUser, readSecret, saveUser, writeSecret } from "../../../../lib/user";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const jar = await cookies();
  const attempt = jar.get(OAUTH_PROMPT_COOKIE)?.value;
  const oauthError = url.searchParams.get("error");
  if (oauthError) {
    const retry = oauthRetryPrompt(oauthError, attempt);
    if (retry) return redirectTo(request, `/api/auth/google?prompt=${retry}`);
    return redirectTo(request, "/login?error=oauth");
  }
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expected = jar.get("fdc_oauth_state")?.value;
  const verifier = jar.get("fdc_oauth_verifier")?.value;
  if (!code || !state || !expected || !verifier || state !== expected) {
    return redirectTo(request, "/login?error=expired");
  }

  try {
    const tokens = await exchangeCode({
      code,
      redirectUri: `${appOrigin(request)}/api/auth/callback`,
      codeVerifier: verifier,
    });
    const profile = await fetchGoogleProfile(tokens.accessToken);
    if (profile.emailVerified === false) return fail(request, "unverified");
    if (!isAllowedEmail(profile.email)) return fail(request, "denied");

    const user = await getUser(profile.email);
    user.name = profile.name;
    user.googleSub = profile.sub;
    const limited = Boolean(accountGrant(profile.email));
    if (!limited && jar.get(OAUTH_ACCESS_COOKIE)?.value === "identity") {
      return redirectTo(request, `/api/auth/google?prompt=consent&login_hint=${encodeURIComponent(profile.email)}`);
    }
    if (limited) {
      // Warehouse and Tasks do not call Google. Do not keep a refresh token that could read Gmail or Calendar.
      if (user.refreshTokenEnc) delete user.refreshTokenEnc;
    } else if (tokens.refreshToken) {
      user.refreshTokenEnc = writeSecret(tokens.refreshToken);
    } else if (!storedRefreshToken(user.refreshTokenEnc)) {
      if (attempt !== "consent") return redirectTo(request, "/api/auth/google?prompt=consent");
      return fail(request, "refresh");
    }
    await saveUser(user);

    const existing = await readSession(jar.get("fdc_session")?.value);
    const stage = stageAfterGoogleSignIn({
      existing,
      email: profile.email,
      authenticatorEnrolled: Boolean(user.totpSecretEnc),
    });
    const next = stage === "full" ? homePath(profile.email) : stage === "verify" ? "/verify" : "/enroll";
    const response = await attachSession(redirectTo(request, next), {
      email: profile.email,
      name: profile.name,
      stage,
    });
    response.cookies.set("fdc_oauth_state", "", { path: "/", maxAge: 0 });
    response.cookies.set("fdc_oauth_verifier", "", { path: "/", maxAge: 0 });
    response.cookies.set(OAUTH_ACCESS_COOKIE, "", { path: "/", maxAge: 0 });
    return response;
  } catch (error) {
    console.error("OAuth callback failed", error instanceof Error ? error.message : error);
    return fail(request, "oauth");
  }
}

function storedRefreshToken(enc: string | undefined): boolean {
  if (!enc) return false;
  try {
    return Boolean(readSecret(enc));
  } catch {
    return false;
  }
}

function fail(request: Request, code: string) {
  return clearAuthCookies(redirectTo(request, `/login?error=${code}`));
}
