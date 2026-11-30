import { redirect } from "next/navigation";
import { UserFacingError } from "../errors";
import { markPresence } from "./audit";
import { loadCrm, saveCrm } from "./db";
import { readCrmSession, type CrmSession } from "./session";
import type { CrmDb } from "./types";
import { dateKey } from "../time";

async function withActivity(session: CrmSession): Promise<{ session: CrmSession; db: CrmDb; today: string }> {
  const db = await loadCrm();
  if (markPresence(db, session, "active")) await saveCrm(db);
  return { session, db, today: dateKey(new Date()) };
}

export async function requireCrmPage(): Promise<{ session: CrmSession; db: CrmDb; today: string }> {
  const session = await readCrmSession();
  if (!session) redirect("/crm/login");
  return withActivity(session);
}

export async function requireCrmApi(admin = false): Promise<{ session: CrmSession; db: CrmDb; today: string }> {
  const session = await readCrmSession();
  if (!session) throw new UserFacingError("Sign in required.", 401);
  if (admin && session.role !== "ADMIN") throw new UserFacingError("Admin access is required for settings.", 403);
  return withActivity(session);
}
