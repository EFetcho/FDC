import { redirect } from "next/navigation";
import { currentSession } from "../cookies";
import { resolveRole } from "../crm/access";
import { loadTeam } from "../crm/db";
import { readCrmSession } from "../crm/session";
import type { Role } from "../crm/types";
import { UserFacingError } from "../errors";
import { accountGrant, homePath, isOwnerEmail } from "../permissions";
import { inspectKioskAccess } from "../warehouse/kiosk-server";
import { canOpenCables } from "./access";

export type CableViewer = {
  email: string;
  name: string;
  role: Role;
  demo: boolean;
  source: "crm" | "ops";
}

async function roleFor(email: string, fallback: Role): Promise<Role> {
  try {
    return resolveRole(email, await loadTeam());
  } catch {
    return fallback;
  }
}

export async function readCableViewer(): Promise<CableViewer | null> {
  const kiosk = await inspectKioskAccess();
  if (kiosk === "ok" || kiosk === "ip-denied") return null;
  const ops = await currentSession();
  if (ops?.stage === "full") {
    const grant = accountGrant(ops.email);
    const role = await roleFor(ops.email, grant ? "WAREHOUSE" : isOwnerEmail(ops.email) ? "ADMIN" : "SALES");
    return { email: ops.email, name: ops.name || grant?.name || ops.email, role, demo: ops.demo, source: "ops" };
  }
  const crm = await readCrmSession();
  if (!crm) return null;
  return { email: crm.email, name: crm.name, role: crm.role, demo: crm.demo, source: "crm" };
}

export async function requireCablesPage(): Promise<CableViewer> {
  const viewer = await readCableViewer();
  if (!viewer) redirect("/login");
  if (!canOpenCables(viewer)) redirect(viewer.source === "crm" ? "/crm" : homePath(viewer.email));
  return viewer;
}

export async function requireCablesApi(): Promise<CableViewer> {
  const kiosk = await inspectKioskAccess();
  if (kiosk === "ok" || kiosk === "ip-denied") {
    throw new UserFacingError("The warehouse kiosk cannot open cable packages.", 403);
  }
  const viewer = await readCableViewer();
  if (!viewer) throw new UserFacingError("Sign in required.", 401);
  if (!canOpenCables(viewer)) throw new UserFacingError("This account can't open cable packages.", 403);
  return viewer;
}
