import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { appOrigin, demoMode } from "../../../../../lib/config";
import { exchangeCode, fetchGoogleProfile } from "../../../../../lib/google";
import { crmEmailAllowed, resolveRole } from "../../../../../lib/crm/access";
import { accountGrant } from "../../../../../lib/permissions";
import { LOGIN_HINT_COOKIE, sessionCookieOptions } from "../../../../../lib/session";
import { landingPath } from "../../../../../lib/warehouse/access";
import { ensureMember, loadCrm, recordSignIn } from "../../../../../lib/crm/db";
import { CRM_COOKIE, createCrmToken, crmCookieOptions } from "../../../../../lib/crm/session";
import { signedOutPath } from "../../../../../lib/tasks/schema";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const jar = await cookies();
  const next = jar.get("fdc_crm_next")?.value;
  if (url.searchParams.get("error")) return fail(request, "oauth", next);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expected = jar.get("fdc_crm_state")?.value;
  const verifier = jar.get("fdc_crm_verifier")?.value;
  if (!code || !state || !expected || !verifier || state !== expected) return fail(request, "expired", next);

  try {
    const tokens = await exchangeCode({
      code,
      redirectUri: `${appOrigin(request)}/api/crm/auth/callback`,
      codeVerifier: verifier,
    });
    const profile = await fetchGoogleProfile(tokens.accessToken);
    if (!profile.emailVerified) return fail(request, "unverified", next);
    if (!crmEmailAllowed(profile.email)) return fail(request, "denied", next);
    const grant = accountGrant(profile.email);
    if (grant && !grant.sections.includes("crm")) return sendToAuthenticator(request, profile.email);
    const db = await loadCrm();
    await ensureMember(db, { email: profile.email, name: profile.name });
    await recordSignIn({ email: profile.email, name: profile.name });
    const { token, exp } = await createCrmToken({ email: profile.email, name: profile.name, demo: demoMode() });
    const role = resolveRole(profile.email, db.team);
    const dest = landingPath({ email: profile.email, role }, next);
    const response = NextResponse.redirect(new URL(dest, appOrigin(request)));
    response.cookies.set(CRM_COOKIE, token, crmCookieOptions(Math.max(60, Math.floor((exp - Date.now()) / 1000))));
    response.cookies.set("fdc_crm_state", "", crmCookieOptions(0));
    response.cookies.set("fdc_crm_verifier", "", crmCookieOptions(0));
    response.cookies.set("fdc_crm_next", "", crmCookieOptions(0));
    return response;
  } catch (error) {
    console.error("CRM sign-in failed", error instanceof Error ? error.message : error);
    return fail(request, "oauth", next);
  }
}

function sendToAuthenticator(request: Request, email: string) {
  const response = NextResponse.redirect(
    new URL(`/api/auth/google?access=identity&login_hint=${encodeURIComponent(email)}`, appOrigin(request)),
  );
  response.cookies.set("fdc_crm_state", "", crmCookieOptions(0));
  response.cookies.set("fdc_crm_verifier", "", crmCookieOptions(0));
  response.cookies.set("fdc_crm_next", "", crmCookieOptions(0));
  response.cookies.set(LOGIN_HINT_COOKIE, email, sessionCookieOptions(Date.now() + 90 * 24 * 60 * 60 * 1000));
  return response;
}

function fail(request: Request, code: string, next?: string | null) {
  const response = NextResponse.redirect(new URL(`${signedOutPath(next)}?error=${code}`, appOrigin(request)));
  response.cookies.set("fdc_crm_state", "", crmCookieOptions(0));
  response.cookies.set("fdc_crm_verifier", "", crmCookieOptions(0));
  response.cookies.set("fdc_crm_next", "", crmCookieOptions(0));
  return response;
}
