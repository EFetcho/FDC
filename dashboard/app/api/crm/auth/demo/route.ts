import { NextResponse } from "next/server";
import { appOrigin, demoMode } from "../../../../../lib/config";
import { errorResponse, json } from "../../../../../lib/guard";
import { assertSameOrigin } from "../../../../../lib/guard";
import { resolveRole } from "../../../../../lib/crm/access";
import { ensureMember, loadCrm, recordSignIn, saveCrm } from "../../../../../lib/crm/db";
import { CRM_COOKIE, createCrmToken } from "../../../../../lib/crm/session";
import { sessionCookieOptions } from "../../../../../lib/session";
import { landingPath } from "../../../../../lib/warehouse/access";

export const dynamic = "force-dynamic";

const PEOPLE = {
  admin: { email: "fetcho@firstduecom.com", name: "Eric Fetcho" },
  sales: { email: "jordan.hale@fdcav.com", name: "Jordan Hale" },
  warehouse: { email: "alex.ruiz@fdcav.com", name: "Alex Ruiz" },
} as const;

export async function POST(request: Request) {
  if (!demoMode()) return json({ error: "Demo mode is turned off." }, 404);
  try {
    assertSameOrigin(request);
    const form = await request.formData();
    const choice = form.get("as");
    const as = choice === "sales" ? "sales" : choice === "warehouse" ? "warehouse" : "admin";
    const person = PEOPLE[as];
    const db = await loadCrm();
    await ensureMember(db, person);
    if (as === "warehouse") {
      const member = db.team.find((item) => item.email === person.email);
      if (member && member.role !== "WAREHOUSE") {
        member.role = "WAREHOUSE";
        await saveCrm(db);
      }
    }
    await recordSignIn(person);
    const role = resolveRole(person.email, db.team);
    const requested = form.get("next");
    const next = requested === "/warehouse" || requested === "/tasks" ? requested : null;
    const dest = landingPath({ email: person.email, role }, next);
    const { token, exp } = await createCrmToken({ ...person, demo: true });
    const response = NextResponse.redirect(new URL(dest, appOrigin(request)), 303);
    response.cookies.set(CRM_COOKIE, token, sessionCookieOptions(exp));
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
