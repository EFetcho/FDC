import { redirect } from "next/navigation";
import { currentSession } from "../cookies";
import { UserFacingError } from "../errors";
import { accountGrant, grantAllows, homePath } from "../permissions";
import { markPresence } from "./audit";
import { loadCrm, saveCrm } from "./db";
import { isWarehouseOnly } from "../warehouse/access";
import { readCrmSession, type CrmSession } from "./session";
import type { CrmDb } from "./types";
import { dateKey } from "../time";

async function blockLimitedCrm(mode: "page" | "api"): Promise<void> {
  const ops = await currentSession();
  const email = ops?.email ?? "";
  if (!email || !accountGrant(email) || grantAllows(email, "crm")) return;
  if (mode === "api") throw new UserFacingError("This account can't open the CRM.", 403);
  if (ops?.stage === "full") redirect(homePath(email));
  if (ops?.stage === "verify") redirect("/verify");
  if (ops?.stage === "pending" || ops?.stage === "codes") redirect("/enroll");
  redirect("/login");
}

async function withActivity(session: CrmSession): Promise<{ session: CrmSession; db: CrmDb; today: string }> {
  const db = await loadCrm();
  if (markPresence(db, session, "active")) await saveCrm(db);
  return { session, db, today: dateKey(new Date()) };
}

export async function requireCrmPage(): Promise<{ session: CrmSession; db: CrmDb; today: string }> {
  await blockLimitedCrm("page");
  const session = await readCrmSession();
  if (!session) redirect("/crm/login");
  if (accountGrant(session.email) && !grantAllows(session.email, "crm")) redirect("/login");
  if (isWarehouseOnly(session)) redirect("/warehouse");
  return withActivity(session);
}

export async function requireCrmApi(admin = false): Promise<{ session: CrmSession; db: CrmDb; today: string }> {
  await blockLimitedCrm("api");
  const session = await readCrmSession();
  if (!session) throw new UserFacingError("Sign in required.", 401);
  if (accountGrant(session.email) && !grantAllows(session.email, "crm")) {
    throw new UserFacingError("This account can't open the CRM.", 403);
  }
  if (isWarehouseOnly(session)) throw new UserFacingError("The warehouse role can't open the CRM.", 403);
  if (admin && session.role !== "ADMIN") throw new UserFacingError("Admin access is required for settings.", 403);
  return withActivity(session);
}
