import { redirect } from "next/navigation";
import { UserFacingError } from "../errors";
import { loadCrm } from "./db";
import { readCrmSession, type CrmSession } from "./session";
import type { CrmDb } from "./types";
import { dateKey } from "../time";

export async function requireCrmPage(): Promise<{ session: CrmSession; db: CrmDb; today: string }> {
  const session = await readCrmSession();
  if (!session) redirect("/crm/login");
  const db = await loadCrm();
  return { session, db, today: dateKey(new Date()) };
}

export async function requireCrmApi(admin = false): Promise<{ session: CrmSession; db: CrmDb; today: string }> {
  const session = await readCrmSession();
  if (!session) throw new UserFacingError("Sign in required.", 401);
  if (admin && session.role !== "ADMIN") throw new UserFacingError("Admin access is required for settings.", 403);
  const db = await loadCrm();
  return { session, db, today: dateKey(new Date()) };
}
