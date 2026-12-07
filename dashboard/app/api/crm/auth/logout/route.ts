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
  let next = "/crm/login";
  try {
    const form = await request.formData();
    if (form.get("next") === "/warehouse/login") next = "/warehouse/login";
  } catch {
    // A sign-out without a form still returns to the CRM login.
  }
  const response = NextResponse.redirect(new URL(next, appOrigin(request)), 303);
  response.cookies.set(CRM_COOKIE, "", crmCookieOptions(0));
  return response;
}
