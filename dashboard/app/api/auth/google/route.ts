import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { OAUTH_PROMPT_COOKIE, chooseGooglePrompt, cookieBase, googleAuthUrl, loginHintFrom, randomToken } from "../../../../lib/auth-flow";
import { appOrigin } from "../../../../lib/config";
import { LOGIN_HINT_COOKIE, readSession } from "../../../../lib/session";
import { getUser, readSecret } from "../../../../lib/user";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return NextResponse.redirect(new URL("/login?error=google", appOrigin(request)));
  }
  const url = new URL(request.url);
  const jar = await cookies();
  const session = await readSession(jar.get("fdc_session")?.value, { allowExpired: true });
  const loginHint = loginHintFrom(session, jar.get(LOGIN_HINT_COOKIE)?.value);
  let hasRefreshToken = false;
  let lookupFailed = false;
  if (loginHint) {
    try {
      const user = await getUser(loginHint);
      try {
        hasRefreshToken = Boolean(user.refreshTokenEnc && readSecret(user.refreshTokenEnc));
      } catch {
        hasRefreshToken = false;
      }
    } catch {
      lookupFailed = true;
    }
  }
  const prompt = chooseGooglePrompt({
    forced: url.searchParams.get("prompt"),
    loginHint: lookupFailed ? undefined : loginHint,
    hasRefreshToken: lookupFailed ? false : hasRefreshToken,
  });
  const state = randomToken(24);
  const verifier = randomToken(32);
  const response = NextResponse.redirect(
    googleAuthUrl(appOrigin(request), state, verifier, { loginHint, prompt }),
  );
  response.cookies.set("fdc_oauth_state", state, { ...cookieBase(), maxAge: 600 });
  response.cookies.set("fdc_oauth_verifier", verifier, { ...cookieBase(), maxAge: 600 });
  response.cookies.set(OAUTH_PROMPT_COOKIE, prompt, { ...cookieBase(), maxAge: 600 });
  return response;
}
