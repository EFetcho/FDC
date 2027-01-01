import { NextResponse } from "next/server";
import { appOrigin } from "../../../../../lib/config";
import { assertSameOrigin, errorResponse } from "../../../../../lib/guard";
import { clearDashboardSessions } from "../../../../../lib/sign-out";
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
  const response = NextResponse.redirect(new URL(signedOutPath(next), appOrigin(request)), 303);
  return clearDashboardSessions(response);
}
