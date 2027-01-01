import { redirect } from "next/navigation";
import { currentSession } from "../cookies";
import { UserFacingError } from "../errors";
import { accountGrant, grantAllows, homePath } from "../permissions";
import { markPresence } from "./audit";
import { ensureMember, loadCrm, mutateCrm } from "./db";
import { isWarehouseOnly } from "../warehouse/access";
import { crmSessionFromOperations, operationsSessionMayEnterCrm } from "./ops-access";
import { readCrmSession, type CrmSession } from "./session";
import type { CrmDb } from "./types";
import { dateKey } from "../time";

async function blockLimitedCrm(mode: "page" | "api"): Promise<void> {
  const ops = await currentSession();
  const email = ops?.email ?? "";
  if (!email || !accountGrant(email) || grantAllows(email, "crm")) return;
  if (mode === "api") throw new UserFacingError("This account can't open the CRM.", 403);
  if (ops?.stage === "full") redirect(homePath(email));
  redirect("/login");
}

async function withActivity(session: CrmSession): Promise<{ session: CrmSession; db: CrmDb; today: string }> {
  const db = await loadCrm();
  if (!markPresence(db, session, "active")) return { session, db, today: dateKey(new Date()) };
  const saved = await mutateCrm((fresh) => {
    markPresence(fresh, session, "active");
    return fresh;
  });
  return { session, db: saved.db, today: dateKey(new Date()) };
}

/**
 * CRM cookie first, then a finished operations Google session for the same
 * @firstduecom.com account. Standalone /crm/login is unchanged.
 */
async function readCrmAccessSession(): Promise<CrmSession | null> {
  const crm = await readCrmSession();
  if (crm) return crm;
  const ops = await currentSession();
  if (!ops || !operationsSessionMayEnterCrm(ops)) return null;
  const db = await ensureMember(await loadCrm(), { email: ops.email.toLowerCase(), name: ops.name });
  return crmSessionFromOperations(ops, db.team);
}

export async function requireCrmPage(): Promise<{ session: CrmSession; db: CrmDb; today: string }> {
  await blockLimitedCrm("page");
  const session = await readCrmAccessSession();
  if (!session) redirect("/crm/login");
  if (accountGrant(session.email) && !grantAllows(session.email, "crm")) redirect("/login");
  if (isWarehouseOnly(session)) redirect("/warehouse");
  return withActivity(session);
}

export async function requireCrmApi(admin = false): Promise<{ session: CrmSession; db: CrmDb; today: string }> {
  await blockLimitedCrm("api");
  const session = await readCrmAccessSession();
  if (!session) throw new UserFacingError("Sign in required.", 401);
  if (accountGrant(session.email) && !grantAllows(session.email, "crm")) {
    throw new UserFacingError("This account can't open the CRM.", 403);
  }
  if (isWarehouseOnly(session)) throw new UserFacingError("The warehouse role can't open the CRM.", 403);
  if (admin && session.role !== "ADMIN") throw new UserFacingError("Admin access is required for settings.", 403);
  return withActivity(session);
}
