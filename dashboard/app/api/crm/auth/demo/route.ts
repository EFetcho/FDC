import { NextResponse } from "next/server";
import { appOrigin, demoMode } from "../../../../../lib/config";
import { errorResponse, json } from "../../../../../lib/guard";
import { assertSameOrigin } from "../../../../../lib/guard";
import { ensureMember, loadCrm, recordSignIn } from "../../../../../lib/crm/db";
import { CRM_COOKIE, createCrmToken, crmCookieOptions } from "../../../../../lib/crm/session";
import { signedInPath } from "../../../../../lib/tasks/schema";

export const dynamic = "force-dynamic";

const PEOPLE = {
  admin: { email: "fetcho@fdcav.com", name: "Eric Fetcho" },
  sales: { email: "jordan.hale@fdcav.com", name: "Jordan Hale" },
} as const;

export async function POST(request: Request) {
  if (!demoMode()) return json({ error: "Demo mode is turned off." }, 404);
  try {
    assertSameOrigin(request);
    const form = await request.formData();
    const as = form.get("as") === "sales" ? "sales" : "admin";
    const next = form.get("next");
    const person = PEOPLE[as];
    const db = await loadCrm();
    await ensureMember(db, person);
    await recordSignIn(person);
    const { token, exp } = await createCrmToken({ ...person, demo: true });
    const response = NextResponse.redirect(new URL(signedInPath(typeof next === "string" ? next : null), appOrigin(request)), 303);
    response.cookies.set(CRM_COOKIE, token, crmCookieOptions(Math.max(60, Math.floor((exp - Date.now()) / 1000))));
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
