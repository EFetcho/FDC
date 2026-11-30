import { NextResponse } from "next/server";
import { appOrigin } from "../../../../../lib/config";
import { assertSameOrigin, errorResponse } from "../../../../../lib/guard";
import { CRM_COOKIE, crmCookieOptions } from "../../../../../lib/crm/session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch (error) {
    return errorResponse(error);
  }
  const response = NextResponse.redirect(new URL("/crm/login", appOrigin(request)), 303);
  response.cookies.set(CRM_COOKIE, "", crmCookieOptions(0));
  return response;
}
