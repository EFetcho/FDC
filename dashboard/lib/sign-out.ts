import type { NextResponse } from "next/server";
import { clearAuthCookies, cookieBase, OAUTH_ACCESS_COOKIE, OAUTH_PROMPT_COOKIE } from "./auth-flow";
import { CRM_COOKIE, crmCookieOptions } from "./crm/session";
import { LOGIN_HINT_COOKIE } from "./session";

/** Browser cookies that keep a person signed in, or that belong to a sign-in attempt. */
export const DASHBOARD_SESSION_COOKIES = [
  "fdc_session",
  LOGIN_HINT_COOKIE,
  "fdc_oauth_state",
  "fdc_oauth_verifier",
  OAUTH_PROMPT_COOKIE,
  OAUTH_ACCESS_COOKIE,
  CRM_COOKIE,
  "fdc_crm_state",
  "fdc_crm_verifier",
  "fdc_crm_next",
] as const;

const CRM_SIGN_IN_COOKIES = [CRM_COOKIE, "fdc_crm_state", "fdc_crm_verifier", "fdc_crm_next"] as const;

/**
 * One sign-out ends every dashboard session in this browser.
 * The operations cookie and the CRM cookie are separate today, so both have to go.
 * The warehouse kiosk cookie stays: that is the shop MacBook, not a personal sign-in.
 * Theme is a display choice, not a session.
 */
export function clearDashboardSessions(response: NextResponse): NextResponse {
  clearAuthCookies(response);
  response.cookies.set(LOGIN_HINT_COOKIE, "", { ...cookieBase(), maxAge: 0 });
  for (const name of CRM_SIGN_IN_COOKIES) {
    response.cookies.set(name, "", crmCookieOptions(0));
  }
  return response;
}
