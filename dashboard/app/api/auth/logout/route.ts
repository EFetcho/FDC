import { cookies } from "next/headers";
import { clearAuthCookies, redirectTo } from "../../../../lib/auth-flow";
import { CRM_COOKIE, crmCookieOptions, readCrmToken } from "../../../../lib/crm/session";
import { accountGrant } from "../../../../lib/permissions";
import { readSession } from "../../../../lib/session";

export const dynamic = "force-dynamic";

async function logout(request: Request) {
  const jar = await cookies();
  const ops = await readSession(jar.get("fdc_session")?.value);
  const crm = await readCrmToken(jar.get(CRM_COOKIE)?.value);
  const response = clearAuthCookies(redirectTo(request, "/login"));
  if ((ops && accountGrant(ops.email)) || (crm && accountGrant(crm.email))) {
    response.cookies.set(CRM_COOKIE, "", crmCookieOptions(0));
  }
  return response;
}

export async function GET(request: Request) {
  return logout(request);
}

export async function POST(request: Request) {
  return logout(request);
}
