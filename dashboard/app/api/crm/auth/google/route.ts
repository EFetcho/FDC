import { NextResponse } from "next/server";
import { appOrigin } from "../../../../../lib/config";
import { crmGoogleUrl, randomToken } from "../../../../../lib/crm/oauth";
import { crmCookieOptions } from "../../../../../lib/crm/session";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return NextResponse.redirect(new URL("/crm/login?error=google", appOrigin(request)));
  }
  const state = randomToken(24);
  const verifier = randomToken(32);
  const requested = new URL(request.url).searchParams.get("next");
  const response = NextResponse.redirect(crmGoogleUrl(appOrigin(request), state, verifier));
  response.cookies.set("fdc_crm_state", state, crmCookieOptions(600));
  response.cookies.set("fdc_crm_verifier", verifier, crmCookieOptions(600));
  response.cookies.set("fdc_crm_next", requested === "/warehouse" ? "/warehouse" : "", crmCookieOptions(requested === "/warehouse" ? 600 : 0));
  return response;
}
