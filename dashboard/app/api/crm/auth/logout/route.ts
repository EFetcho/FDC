import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { clearAuthCookies } from "../../../../../lib/auth-flow";
import { appOrigin } from "../../../../../lib/config";
import { assertSameOrigin, errorResponse } from "../../../../../lib/guard";
import { CRM_COOKIE, crmCookieOptions, readCrmToken } from "../../../../../lib/crm/session";
import { accountGrant } from "../../../../../lib/permissions";
import { readSession } from "../../../../../lib/session";
import { signedOutPath } from "../../../../../lib/tasks/schema";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch (error) {
    return errorResponse(error);
  }
  let next: string | null = null;
  try {
    const value = (await request.formData()).get("next");
    next = typeof value === "string" ? value : null;
  } catch {
    next = null;
  }
  const jar = await cookies();
  const ops = await readSession(jar.get("fdc_session")?.value);
  const crm = await readCrmToken(jar.get(CRM_COOKIE)?.value);
  const response = NextResponse.redirect(new URL(signedOutPath(next), appOrigin(request)), 303);
  response.cookies.set(CRM_COOKIE, "", crmCookieOptions(0));
  if ((ops && accountGrant(ops.email)) || (crm && accountGrant(crm.email))) {
    clearAuthCookies(response);
    response.cookies.set(CRM_COOKIE, "", crmCookieOptions(0));
  }
  return response;
}
